import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { readPanelIssue, type PanelIssue } from '../../adapters/jira/panelIssue';
import { lookupNames } from '../../adapters/jira/users';
import { forgeKvs, getProcedureSettings } from '../../adapters/kvs/store';
import type { ClientOptions } from '../../adapters/sql/client';
import { latestAgentRead, panelProcedure, type AgentReadRow, type PanelProcedure, type ReadSurface } from '../../adapters/sql/panel';
import type { StepKey } from '../../domain/draft';
import { buildCase } from '../../domain/history';
import { compareIds, parseFieldId, type FieldId, type IssueId, type ProcedureId } from '../../domain/ids';
import type { LabelSource, VersionSteps } from '../../domain/procedure/version';
import { displayActor, type DisplaySettings } from '../../domain/privacy/display';
import { position, splitOptions, type Position } from '../../domain/replay/position';
import { evaluate, isCompound, type Condition, type Rule } from '../../domain/rules/condition';
import type { BranchRule } from '../../domain/rules/decision-rules';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, type NotFound } from '../guard';

/**
 * `panel.get` (M2-12): the issue panel's one call. The issue ID comes only from
 * `req.context.extension.issue`; the payload is ignored. Budget for the p95 ≤ 2 s target: **one**
 * Jira call (the issue and its changelog, as the user, which is also the BROWSE check: ADR-0011
 * amendment) and **two** SQL statements (procedure + current version; the latest agent read). A
 * second Jira call happens only to name the reader when the procedure's "Show names" is on.
 */
export interface PanelDeps {
  readonly client: ClientOptions;
  readonly userJira: JiraTransport;
  readonly settings: (procedureId: ProcedureId) => Promise<DisplaySettings>;
  readonly names: (accountIds: readonly string[]) => Promise<Map<string, string>>;
}

export function forgePanelDeps(): PanelDeps {
  return { client: {}, userJira: forgeTransport('user'), settings: (id) => getProcedureSettings(id, forgeKvs), names: (ids) => lookupNames(ids) };
}

export interface PanelStep {
  readonly key: StepKey;
  /** The status this step is keyed by, for the "Status <id>" fallback when no name is known. */
  readonly statusId: string | null;
  /** Owner wording, else LLM wording, else the status's live name from the panel's one Jira read; else null. */
  readonly label: string | null;
  readonly labelSource: LabelSource;
  /** "n of N cases": the cases of the run that contain this step (copied from the version). */
  readonly support: { readonly n: number; readonly N: number };
  /** Why a rule step applies to this item (the rule holds), one part per condition; null otherwise. */
  readonly because: readonly Because[] | null;
  /** The step is a split with no rule: the owner decides (no "because" line). */
  readonly ownerDecides: boolean;
  /** Owner-accepted comment activities after this step (ADR-0032); absent when none. No quote. */
  readonly alsoDone?: readonly { readonly label: string; readonly cases: number }[];
}

/** One condition of a rule that holds, named as the viewer: "Because Amount is 720 (> 500)". */
export interface Because {
  readonly field: string;
  readonly value: string;
  readonly op: Condition['op'];
  /** The rule's threshold for a numeric condition (with its currency when the field has one); null for categorical. */
  readonly threshold: string | null;
}

export interface AgentRead {
  readonly at: number;
  readonly surface: ReadSurface;
  readonly versionN: number;
  /** The person the agent read for: present only with "Show names" on (ADR-0026). */
  readonly onBehalf?: string;
}

export interface PanelView {
  readonly ok: true;
  /** Null when the work type has no procedure (the display condition normally hides the panel then). */
  readonly procedureId: string | null;
  /** The current version, or null: none approved yet, or retired. */
  readonly versionN: number | null;
  readonly retired: boolean;
  readonly position: Position | null;
  /** The applicable steps, in process order (`position.applicable`), with display labels. */
  readonly steps: readonly PanelStep[];
  /** The item's current status, named now as the viewer. */
  readonly status: { readonly id: string; readonly name: string | null };
  readonly lastAgentRead: AgentRead | null;
  /**
   * When the next move is an owner-decides split the item hasn't taken yet: every option (the split's
   * steps, then the step it would otherwise go to), each counted "taken of reached" from the event log
   * (`splitOptions`, M2-12). `taken` is null for a version approved without edges. Else null.
   */
  readonly split: { readonly reached: number; readonly options: readonly { readonly step: PanelStep; readonly taken: number | null }[] } | null;
  /** The agent-read statement failed: the procedure still shows, the Agents section shows an error. */
  readonly readsError: boolean;
  /** Open drift alerts on the current version (M3-04): the panel's "Drift open on vN" line. */
  readonly driftOpen: number;
}

const ruleFields = (rule: Rule): FieldId[] => (isCompound(rule) ? rule.all.map((c) => c.fieldId) : [rule.fieldId]);

/** The version's rule fields: the only attributes the panel asks Jira for. */
export function attributeFieldsOf(version: VersionSteps | undefined): FieldId[] {
  const ids = (version?.branches ?? []).flatMap((b) => (b.kind === 'rule' ? ruleFields(b.rule) : []));
  return [...new Set(ids)].filter((f) => parseFieldId(f) !== null).sort(compareIds);
}

function becauseOf(branch: BranchRule | undefined, issue: PanelIssue): Because[] | null {
  if (branch?.kind !== 'rule' || !evaluate(branch.rule, issue.attributes)) return null;
  const parts: readonly Condition[] = isCompound(branch.rule) ? branch.rule.all : [branch.rule];
  return parts.map((c) => {
    const shown = issue.display[c.fieldId];
    const raw = issue.attributes[c.fieldId];
    const threshold = typeof c.value === 'number' ? `${c.value}${'currency' in c && c.currency !== undefined ? ` ${c.currency}` : ''}` : null;
    return { field: shown?.field ?? c.fieldId, value: shown?.value ?? String(raw ?? ''), op: c.op, threshold };
  });
}

function stepsOf(version: VersionSteps, applicable: readonly StepKey[], issue: PanelIssue): PanelStep[] {
  const byKey = new Map(version.steps.map((s) => [s.key, s]));
  const branchOf = new Map<string, BranchRule>(version.branches.map((b) => [b.step, b]));
  const also = alsoDoneOf(version);
  return applicable.flatMap((key) => {
    const s = byKey.get(key);
    if (s === undefined) return [];
    const statusId = s.activityId.startsWith('status:') ? s.activityId.slice('status:'.length) : null;
    const live = statusId === null ? null : (issue.statusNames[statusId] ?? null);
    const branch = branchOf.get(key);
    const alsoDone = also.get(key);
    return [{ key, statusId, label: s.label.owner ?? s.label.llm ?? live, labelSource: s.label.source, support: { n: s.support.n, N: s.support.N }, because: becauseOf(branch, issue), ownerDecides: branch?.kind === 'owner-decides', ...(alsoDone === undefined ? {} : { alsoDone }) }];
  });
}

/** The version's accepted activities by anchor step (ADR-0032), label and distinct cases only. */
function alsoDoneOf(version: VersionSteps): Map<string, { label: string; cases: number }[]> {
  const out = new Map<string, { label: string; cases: number }[]>();
  for (const a of version.accepted ?? []) out.set(a.afterStepKey, [...(out.get(a.afterStepKey) ?? []), { label: a.label, cases: a.cases }]);
  return out;
}

const NAMES_OFF: DisplaySettings = { showNames: false };

async function readerOf(row: AgentReadRow | null, settingsP: Promise<DisplaySettings>, ctx: ContextIds, deps: PanelDeps): Promise<AgentRead | null> {
  if (row === null) return null;
  const read: AgentRead = { at: row.at, surface: row.surface, versionN: row.versionN };
  const settings = await settingsP;
  if (!settings.showNames) return read;
  const name = (await deps.names([row.accountId]).catch(() => new Map<string, string>())).get(row.accountId) ?? null;
  const shown = displayActor({ accountId: row.accountId, role: 'user', name }, settings, ctx.accountId);
  return shown.kind === 'name' ? { ...read, onBehalf: shown.name } : read;
}

function viewOf(procedure: PanelProcedure | null, issue: PanelIssue, issueId: IssueId): Omit<PanelView, 'lastAgentRead' | 'readsError'> {
  const status = { id: issue.status.id, name: issue.status.name };
  const base = { ok: true as const, procedureId: procedure?.id ?? null, versionN: null, retired: procedure?.retired ?? false, position: null, steps: [], split: null, status, driftOpen: procedure?.driftOpen ?? 0 };
  const current = procedure?.current;
  if (current === undefined || current === null) return base;
  const kase = buildCase({ issueId, projectId: issue.projectId, issueTypeId: issue.issueTypeId, resolvedAt: 0, attributes: issue.attributes, changes: issue.changes, teamFieldId: null });
  const pos = position(current.steps, kase.events, issue.attributes);
  return { ...base, versionN: current.n, position: pos, steps: stepsOf(current.steps, pos.applicable, issue), split: splitOf(current.steps, pos, issue) };
}

function splitOf(version: VersionSteps, pos: Position, issue: PanelIssue): PanelView['split'] {
  const split = splitOptions(version, pos);
  if (split === null) return null;
  const steps = stepsOf(version, split.options.map((o) => o.key), issue);
  const options = split.options.flatMap((o) => {
    const step = steps.find((st) => st.key === o.key);
    return step === undefined ? [] : [{ step, taken: o.taken }];
  });
  return { reached: split.reached, options };
}

export async function getPanel(_req: ResolverRequest, ctx: ContextIds, deps: PanelDeps): Promise<PanelView | NotFound> {
  const { projectId, issueId, issueTypeId } = ctx;
  if (projectId === undefined || issueId === undefined || issueTypeId === undefined) return notFound();
  // A failed agent-read statement is the spec's "Partial" state, never a failed panel.
  let readsError = false;
  const [procedure, row] = await Promise.all([
    panelProcedure(projectId, issueTypeId, deps.client),
    latestAgentRead(issueId, deps.client).catch((): AgentReadRow | null => {
      readsError = true;
      return null;
    }),
  ]);
  // A read of another (older) procedure for this item is not shown; the KVS settings load beside Jira.
  const read = procedure !== null && row !== null && (row.procedureId === null || row.procedureId === procedure.id) ? row : null;
  const settingsP = read === null || procedure === null ? Promise.resolve(NAMES_OFF) : deps.settings(procedure.id).catch(() => NAMES_OFF);
  const issue = await readPanelIssue(deps.userJira, issueId, attributeFieldsOf(procedure?.current?.steps));
  if (issue === null || issue.projectId !== projectId) return notFound();
  if (issue.issueTypeId !== issueTypeId) return { ...viewOf(null, issue, issueId), lastAgentRead: null, readsError: false };
  return { ...viewOf(procedure, issue, issueId), lastAgentRead: await readerOf(read, settingsP, ctx, deps), readsError };
}
