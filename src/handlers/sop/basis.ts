import { fieldNames } from '../../adapters/jira/fields';
import type { JiraTransport } from '../../adapters/jira/http';
import { workTypeStatuses } from '../../adapters/jira/issueTypes';
import type { ClientOptions } from '../../adapters/sql/client';
import type { RunStore } from '../../adapters/sql/runs';
import { getCurrent, type ProcedureRow } from '../../adapters/sql/versions';
import type { Draft } from '../../domain/draft';
import { parseFieldId, parseProjectId, type FieldId } from '../../domain/ids';
import { isCompound } from '../../domain/rules/condition';
import type { BranchRule } from '../../domain/rules/decision-rules';
import type { AllowedSets, CaseFacts, StepSupport } from '../../domain/sop';
import type { RunResultV2 } from '../consumers/pipeline';

/**
 * What an SOP is compared against (M3-01): the procedure's current version, else its latest drafted
 * run. Steps and counts come from the run (ADR-0008); the allowed IDs are the version's step keys, the
 * activities observed in the run plus the work type's statuses, and the decision-rule fields. Jira
 * names are read now, for the model's data block and the manual-mapping lists (ADR-0024).
 */
export interface SopBasis {
  readonly runId: string;
  /** The approved version compared against, or null for a draft. */
  readonly versionN: number | null;
  readonly steps: readonly (StepSupport & { readonly label: string | null })[];
  /** Per-case facts; null for a run collected before M3-01 (activity counts unavailable). */
  readonly facts: readonly CaseFacts[] | null;
  readonly allowed: AllowedSets;
  readonly names: {
    readonly activities: readonly { readonly id: string; readonly name: string }[];
    readonly fields: readonly { readonly id: FieldId; readonly name: string }[];
  };
}

export interface BasisDeps {
  readonly client: ClientOptions;
  readonly store: RunStore;
  /** Jira as the viewer (resolvers) or the app (the consumer). */
  readonly jira: JiraTransport;
}

const ruleFields = (branches: readonly BranchRule[]): FieldId[] => [...new Set(branches.flatMap((b) => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all.map((c) => c.fieldId) : [b.rule.fieldId])))];

function parseResult(json: string | null): Extract<RunResultV2, { kind: 'draft' }> | null {
  if (json === null) return null;
  const r = JSON.parse(json) as RunResultV2 | { version: 1; draft: Draft };
  return r.version === 2 && r.kind === 'draft' ? r : null;
}

export async function sopBasis(p: ProcedureRow, deps: BasisDeps): Promise<SopBasis | null> {
  const projectId = parseProjectId(p.projectId);
  if (projectId === null) return null;
  const current = await getCurrent(p.id, deps.client);
  let runId: string | null = current?.runId ?? null;
  if (runId === null) runId = (await deps.store.latestRuns(projectId)).find((r) => r.issueTypeId === p.issueTypeId && r.state === 'drafted')?.runId ?? null;
  if (runId === null) return null;
  const result = parseResult(await deps.store.getResult(runId));
  if (result === null && current === null) return null;
  const statuses = await workTypeStatuses(deps.jira, projectId, p.issueTypeId);
  const statusName = (activityId: string): string | null => (activityId.startsWith('status:') ? (statuses.get(activityId.slice(7) as never) ?? null) : null);
  const source = current !== null ? current.steps.steps.map((s) => ({ key: s.key, activityId: s.activityId, support: s.support, label: s.label.owner ?? s.label.llm ?? statusName(s.activityId) })) : (result?.draft.steps ?? []).map((s) => ({ key: s.key, activityId: s.activityId, support: s.support, label: s.label.llm ?? statusName(s.activityId) }));
  const fields = ruleFields(current !== null ? current.steps.branches : (result?.draft.branches ?? [])).filter((f) => parseFieldId(f) !== null);
  const observed = (result?.mining.variants ?? []).flatMap((v) => v.trace);
  const activityIds = new Set<string>([...source.map((s) => s.activityId), ...observed, ...[...statuses.keys()].map((id) => `status:${id}`)]);
  const fNames = await fieldNames(deps.jira, fields);
  return {
    runId,
    versionN: current?.n ?? null,
    steps: source,
    facts: result?.mining.facts ?? null,
    allowed: { stepKeys: new Set(source.map((s) => s.key)), activityIds, fieldIds: new Set<string>(fields) },
    names: {
      activities: [...activityIds].sort().map((id) => ({ id, name: statusName(id) ?? id })),
      fields: fields.map((id) => ({ id, name: fNames.get(id) ?? id })),
    },
  };
}
