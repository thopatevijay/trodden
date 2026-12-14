import { EMPTY_FIELD_META, fieldMeta, fieldNames, optionName } from '../../adapters/jira/fields';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { issueRefs, optionNames, type IssueRef } from '../../adapters/jira/issues';
import { consoleSink, logLine } from '../../adapters/log';
import { statusNames } from '../../adapters/jira/issueTypes';
import { readRunLabels, sqlRunStore, type ResolvedRange, type RunStore } from '../../adapters/sql/runs';
import type { Draft } from '../../domain/draft';
import { parseStatusId, type FieldId, type IssueId, type ProjectId } from '../../domain/ids';
import { isCompound, toPlain, type Condition } from '../../domain/rules/condition';
import type { BranchRule } from '../../domain/rules/decision-rules';
import type { RunState } from '../../domain/run';
import type { MiningAggregates, RunResultV2 } from '../consumers/pipeline';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, type NotFound } from '../guard';
import { field } from './projectPage';
import { isSampleProject } from '../../adapters/sql/sample';

/**
 * Draft review resolvers (M2-07): `draft.get` and `draft.evidence`. The run is read from storage;
 * every name (status, field, option, issue key and summary) is resolved now, as the viewer (ADR-0024,
 * ADR-0011). IDs come from the context; the payload carries only a run ID and a target in that run.
 * Steps, branches and counts are the stored ones: wording never changes them (ADR-0008).
 */

export const EVIDENCE_PAGE = 20;
export const COUNTER_MAX = 20;

export interface DraftDeps {
  readonly store: RunStore;
  /** Jira as the calling user: names, and which evidence issues the viewer may see. */
  readonly userJira: JiraTransport;
  /** Jira as the app: only to tell a hidden evidence issue from a deleted one. */
  readonly appJira: JiraTransport;
  /** Sample data (ADR-0021): durations and the date range are hidden. */
  readonly isSample: (projectId: ProjectId) => Promise<boolean>;
  readonly log?: (line: string) => void;
  /** The run's LLM wording (`run_label`, M2-06), or null. */
  readonly labels?: (runId: string) => Promise<string | null>;
}

export function forgeDraftDeps(): DraftDeps {
  // A live sample project (M2-04) hides durations and the date range (seed-time timestamps).
  return { store: sqlRunStore(), userJira: forgeTransport('user'), appJira: forgeTransport('app'), isSample: (projectId) => isSampleProject(projectId), labels: (runId) => readRunLabels(runId) };
}

export type LabelFallback = 'unavailable' | 'cap' | 'paused';
export interface LabelInfo {
  readonly source: 'llm' | 'deterministic';
  /** Why wording fell back to Jira names; null when the LLM wrote it or was not asked. */
  readonly fallback: LabelFallback | null;
}

export interface StepRow {
  readonly key: string;
  readonly activityId: string;
  /** The deterministic label: the Jira status name, resolved now; the ID when it no longer resolves. */
  readonly name: string;
  /** Suggested wording (ADR-0012), shown beside `name`, never instead of it. */
  readonly llm: string | null;
  readonly team: string | null;
  readonly n: number;
  readonly N: number;
  /** Cases that were sent back to this step and redid it. */
  readonly rework: number;
  /** A branch step (off the spine), rendered under its branch. */
  readonly branch: boolean;
}

export interface ConditionRow {
  readonly fieldId: string;
  readonly field: string;
  readonly op: Condition['op'];
  /** Numbers stay numbers; categorical values are option names when resolvable, else the stored value. */
  readonly value: number | string | readonly string[];
  readonly currency: string | null;
}

interface BranchBase {
  readonly id: string;
  readonly step: string;
  readonly stepName: string;
  /** The steps the path splits from (M2-02 decision points): the block is drawn after them. */
  readonly from: readonly string[];
  /** The other arm: cases at the decision point outside this arm, and how many kept to the main path. */
  readonly otherwise: { readonly id: string; readonly n: number; readonly N: number };
}
export type BranchRow =
  | (BranchBase & { readonly kind: 'rule'; readonly conditions: readonly ConditionRow[]; readonly plain: string; readonly n: number; readonly N: number; readonly counterExamples: number })
  | (BranchBase & { readonly kind: 'owner-decides'; readonly taken: number; readonly of: number });

export interface ReworkRow {
  readonly id: string;
  readonly from: string;
  readonly fromName: string;
  readonly to: string;
  readonly toName: string;
  readonly cases: number;
  readonly N: number;
}

export interface OutlierRow {
  readonly id: string;
  readonly steps: readonly string[];
  readonly cases: number;
  readonly N: number;
}

export type DraftResult =
  | { readonly kind: 'draft'; readonly N: number; readonly steps: readonly StepRow[]; readonly branches: readonly BranchRow[]; readonly rework: readonly ReworkRow[]; readonly outliers: readonly OutlierRow[] }
  | { readonly kind: 'not-enough-signal'; readonly cases: number; readonly activities: number; readonly needCases: number; readonly needActivities: number }
  | { readonly kind: 'no-dominant-path'; readonly N: number; readonly variants: number; readonly outliers: number };

export interface DraftGet {
  readonly runId: string;
  readonly state: RunState;
  readonly casesN: number | null;
  readonly errorCode: string | null;
  readonly isSample: boolean;
  /** Earliest and latest resolution time (epoch ms); null for sample data or when unknown. */
  readonly range: ResolvedRange | null;
  /** Null until the label step has run. */
  readonly label: LabelInfo | null;
  readonly result: DraftResult | null;
}

type StoredResult = RunResultV2 | { version: 1; draft: Draft };

/** Harness fallback reasons (M2-06) the screen names: the daily cap and the kill switch; the rest are "unavailable". */
const FALLBACK_SHOWN: Readonly<Record<string, LabelFallback>> = { cap: 'cap', cap_reached: 'cap', paused: 'paused', kill_switch: 'paused' };

/** Parses the label step's recorded outcome (M2-06 writes `llm`, `deterministic` or `fallback:<harness reason>`). */
export function labelInfo(outcome: string | null): LabelInfo | null {
  if (outcome === null) return null;
  if (outcome === 'llm') return { source: 'llm', fallback: null };
  if (outcome === 'deterministic') return { source: 'deterministic', fallback: null };
  if (outcome.startsWith('fallback:')) {
    return { source: 'deterministic', fallback: FALLBACK_SHOWN[outcome.slice('fallback:'.length)] ?? 'unavailable' };
  }
  return null;
}

/** Accepted LLM labels by step key from `run_label`; empty when there are none or the row is unreadable. */
export function storedLabels(json: string | null): ReadonlyMap<string, string> {
  if (json === null) return new Map();
  try {
    const v = JSON.parse(json) as { labels?: unknown };
    const labels = typeof v.labels === 'object' && v.labels !== null ? (v.labels as Record<string, unknown>) : {};
    return new Map(Object.entries(labels).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return new Map();
  }
}

/** Reads a run of the context project, or null (another project, missing, or a malformed ID). */
async function contextRun(req: ResolverRequest, ctx: ContextIds, deps: DraftDeps) {
  const runId = field(req.payload, 'runId');
  if (ctx.projectId === undefined || typeof runId !== 'string' || runId.length === 0 || runId.length > 64) return null;
  const run = await deps.store.getRun(runId);
  return run === null || run.projectId !== ctx.projectId ? null : { run, projectId: ctx.projectId };
}

async function storedResult(store: RunStore, runId: string): Promise<StoredResult | null> {
  const json = await store.getResult(runId);
  return json === null ? null : (JSON.parse(json) as StoredResult);
}

function warn(deps: DraftDeps, event: string, err: unknown): void {
  (deps.log ?? consoleSink)(logLine('warn', event, { code: err instanceof JiraError ? err.code : 'unknown' }));
}

export async function getDraft(req: ResolverRequest, ctx: ContextIds, deps: DraftDeps): Promise<DraftGet | NotFound> {
  const found = await contextRun(req, ctx, deps);
  if (found === null) return notFound();
  const { run, projectId } = found;
  const [isSample, stored, outcome, range] = await Promise.all([
    deps.isSample(projectId),
    storedResult(deps.store, run.id),
    deps.store.stepOutcome(run.id, 'label'),
    deps.store.getRange(run.id),
  ]);
  const base = { runId: run.id, state: run.state, casesN: run.casesN, errorCode: run.errorCode, isSample, range: isSample ? null : range, label: labelInfo(outcome) };
  if (stored === null) return { ...base, result: null };
  if (stored.version === 1) return { ...base, result: await draftResult(stored.draft, null, projectId, run.issueTypeId, deps) };
  if (stored.kind === 'not-enough-signal') {
    const r = stored.refusal;
    return { ...base, result: { kind: 'not-enough-signal', cases: r.cases, activities: r.activities, needCases: r.needCases, needActivities: r.needActivities } };
  }
  if (stored.kind === 'no-dominant-path') {
    return { ...base, result: { kind: 'no-dominant-path', N: stored.refusal.N, variants: stored.refusal.variants.length, outliers: stored.refusal.outliers.length } };
  }
  // A draft is shown only once labelled: before that the run is still in progress.
  if (run.state !== 'drafted') return { ...base, result: null };
  const llm = outcome === 'llm' && deps.labels !== undefined ? storedLabels(await deps.labels(run.id)) : new Map<string, string>();
  return { ...base, result: await draftResult(stored.draft, stored.mining, projectId, run.issueTypeId, deps, llm) };
}

interface Names {
  readonly status: (activityId: string) => string;
  readonly fields: ReadonlyMap<FieldId, string>;
  readonly options: ReadonlyMap<FieldId, ReadonlyMap<string, string>>;
  /** A team option ID's name (ADR-0031), or the ID when it is not known. */
  readonly team: (optionId: string | null) => string | null;
}

const conditionsOf = (b: BranchRule): readonly Condition[] => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all : [b.rule]);

/**
 * Every name the draft needs, as the viewer. A failed lookup leaves IDs showing (never a guess). Team
 * option IDs are named from the work type's create metadata, read only when a step has a team
 * (ADR-0031); it also names any option the evidence issues did not.
 */
async function resolveNames(draft: Draft, projectId: ProjectId, issueTypeId: string, deps: DraftDeps): Promise<Names> {
  const conditions = draft.branches.flatMap(conditionsOf);
  const fieldIds = [...new Set(conditions.map((c) => c.fieldId))];
  const categorical = [...new Set(conditions.filter((c) => c.op === 'eq' || c.op === 'in').map((c) => c.fieldId))];
  const sampleIds = [...new Set(draft.branches.filter((b) => b.kind === 'rule').flatMap((b) => b.evidenceKeys.slice(0, 20)))].slice(0, 100);
  const hasTeams = draft.steps.some((s) => s.team !== null);
  const [statuses, fields, options, meta] = await Promise.all([
    statusNames(deps.userJira, projectId).catch((err: unknown) => (warn(deps, 'status_names_failed', err), new Map<string, string>())),
    fieldNames(deps.userJira, fieldIds).catch((err: unknown) => (warn(deps, 'field_names_failed', err), new Map<FieldId, string>())),
    optionNames(deps.userJira, sampleIds, categorical).catch((err: unknown) => (warn(deps, 'option_names_failed', err), new Map<FieldId, Map<string, string>>())),
    hasTeams ? fieldMeta(deps.userJira, projectId, issueTypeId).catch((err: unknown) => (warn(deps, 'field_meta_failed', err), EMPTY_FIELD_META)) : EMPTY_FIELD_META,
  ]);
  const status = (activityId: string): string => {
    const id = parseStatusId(activityId.replace(/^status:/, ''));
    return (id === null ? undefined : statuses.get(id)) ?? activityId;
  };
  const merged = new Map<FieldId, ReadonlyMap<string, string>>(categorical.map((id) => [id, new Map([...(meta.options.get(id) ?? []), ...(options.get(id) ?? [])])]));
  const team = (optionId: string | null): string | null => (optionId === null ? null : (optionName(meta, optionId) ?? optionId));
  return { status, fields, options: merged, team };
}

function conditionRow(c: Condition, names: Names): ConditionRow {
  const field = names.fields.get(c.fieldId) ?? c.fieldId;
  if (c.op === 'eq' || c.op === 'in') {
    const opt = (v: string): string => names.options.get(c.fieldId)?.get(v) ?? v;
    return { fieldId: c.fieldId, field, op: c.op, value: c.op === 'eq' ? opt(c.value) : c.value.map(opt), currency: null };
  }
  return { fieldId: c.fieldId, field, op: c.op, value: c.value, currency: c.currency ?? null };
}

/**
 * The other arm of a split, from stored evidence only: the cases that reached the decision point,
 * minus this arm's population (rule: the matched cases; owner decides: the cases that took the step).
 * `ids` are the cases that kept to the main path; `of` is the arm's population (rule: the unmatched
 * cases; owner decides: every case at the split).
 */
export function otherwiseArm(draft: Draft, b: BranchRule): { ids: IssueId[]; of: number } {
  const reached = new Set(draft.steps.filter((s) => (b.decisionPoints as readonly string[]).includes(s.key)).flatMap((s) => s.evidenceKeys));
  const own = new Set<IssueId>(b.kind === 'rule' ? [...b.evidenceKeys, ...b.counterExamples.matchedSkipped] : b.evidenceKeys);
  const rest = [...reached].filter((id) => !own.has(id));
  const took = new Set<IssueId>(b.kind === 'rule' ? b.counterExamples.tookUnmatched : []);
  // Owner decides: both arms count against every case that reached the split (30 of 60, 30 of 60).
  return { ids: rest.filter((id) => !took.has(id)), of: b.kind === 'rule' ? rest.length : reached.size };
}

function branchRow(b: BranchRule, draft: Draft, names: Names): BranchRow {
  const other = otherwiseArm(draft, b);
  const id = `branch:${b.step}`;
  const base = { id, step: b.step, stepName: names.status(b.activityId), from: [...b.decisionPoints], otherwise: { id: `${id}:otherwise`, n: other.ids.length, N: other.of } };
  if (b.kind === 'owner-decides') return { ...base, kind: 'owner-decides', taken: b.taken, of: b.of };
  const plainNames = Object.fromEntries(names.fields);
  return {
    ...base,
    kind: 'rule',
    conditions: conditionsOf(b).map((c) => conditionRow(c, names)),
    plain: toPlain(b.rule, plainNames, Object.fromEntries([...names.options].map(([id, byId]) => [id, Object.fromEntries(byId)]))),
    n: b.support.n,
    N: b.support.N,
    counterExamples: b.counterExamples.matchedSkipped.length + b.counterExamples.tookUnmatched.length,
  };
}

async function draftResult(draft: Draft, mining: MiningAggregates | null, projectId: ProjectId, issueTypeId: string, deps: DraftDeps, llm: ReadonlyMap<string, string> = new Map()): Promise<DraftResult> {
  const names = await resolveNames(draft, projectId, issueTypeId, deps);
  const loops = mining?.reworkLoops ?? [];
  const branchSteps = new Set<string>(draft.branches.map((b) => b.step));
  const steps: StepRow[] = draft.steps.map((s) => ({
    key: s.key,
    activityId: s.activityId,
    name: names.status(s.activityId),
    llm: llm.get(s.key) ?? s.label.llm,
    team: names.team(s.team),
    n: s.support.n,
    N: s.support.N,
    rework: loops.filter((l) => l.to === s.activityId).reduce((sum, l) => sum + l.cases, 0),
    branch: branchSteps.has(s.key),
  }));
  const rework = loops.map((l) => ({ id: `rework:${l.from}>${l.to}`, from: l.from, fromName: names.status(l.from), to: l.to, toName: names.status(l.to), cases: l.cases, N: draft.N }));
  const outliers = (mining?.variants ?? []).flatMap((v, i) => (v.outlier ? [{ id: `variant:${i}`, steps: v.trace.map(names.status), cases: v.cases, N: draft.N }] : []));
  return { kind: 'draft', N: draft.N, steps, branches: draft.branches.map((b) => branchRow(b, draft, names)), rework, outliers };
}

// ---------------------------------------------------------------------------------------------------
// draft.evidence

export interface EvidencePage {
  readonly total: number;
  readonly items: readonly IssueRef[];
  /** On this page: issues that exist but the viewer cannot see. Counted, never listed. */
  readonly hidden: number;
  /** On this page: issues that no longer exist. Counted, never listed. */
  readonly deleted: number;
}

export interface Evidence extends EvidencePage {
  /** The support count, unchanged by what the viewer can see. */
  readonly n: number;
  readonly N: number;
  readonly page: number;
  readonly pages: number;
  /** For a rule branch, on page 0: cases that matched but skipped the step, and cases that took it unmatched. */
  readonly counter: { readonly matchedSkipped: EvidencePage; readonly tookUnmatched: EvidencePage } | null;
}

interface Target {
  readonly ids: readonly IssueId[];
  readonly n: number;
  readonly N: number;
  readonly counter: { readonly matchedSkipped: readonly IssueId[]; readonly tookUnmatched: readonly IssueId[] } | null;
}

/** The evidence a target names, looked up in the stored run only (never from the payload). */
export function evidenceTarget(draft: Draft, mining: MiningAggregates | null, stepKey: unknown, ruleId: unknown): Target | null {
  if (typeof stepKey === 'string') {
    const s = draft.steps.find((x) => x.key === stepKey);
    return s === undefined ? null : { ids: s.evidenceKeys, n: s.support.n, N: s.support.N, counter: null };
  }
  if (typeof ruleId !== 'string') return null;
  const other = draft.branches.find((x) => `branch:${x.step}:otherwise` === ruleId);
  if (other !== undefined) {
    const arm = otherwiseArm(draft, other);
    return { ids: arm.ids, n: arm.ids.length, N: arm.of, counter: null };
  }
  const b = draft.branches.find((x) => `branch:${x.step}` === ruleId);
  if (b !== undefined) {
    if (b.kind === 'owner-decides') return { ids: b.evidenceKeys, n: b.taken, N: b.of, counter: null };
    return { ids: b.evidenceKeys, n: b.support.n, N: b.support.N, counter: b.counterExamples };
  }
  const loop = mining?.reworkLoops.find((l) => `rework:${l.from}>${l.to}` === ruleId);
  if (loop !== undefined) return { ids: loop.evidenceKeys, n: loop.cases, N: draft.N, counter: null };
  const m = /^variant:(\d{1,4})$/.exec(ruleId);
  const v = m === null ? undefined : mining?.variants[Number(m[1])];
  return v === undefined || !v.outlier ? null : { ids: v.evidenceKeys, n: v.cases, N: draft.N, counter: null };
}

/** Splits IDs into visible refs, hidden (the app finds them) and deleted (nobody finds them). */
async function lookup(ids: readonly IssueId[], deps: DraftDeps): Promise<(ids: readonly IssueId[]) => EvidencePage> {
  const visible = await issueRefs(deps.userJira, ids);
  const missing = ids.filter((id) => !visible.has(id));
  const existing = missing.length === 0 ? new Map<IssueId, IssueRef>() : await issueRefs(deps.appJira, missing);
  return (subset) => ({
    total: subset.length,
    items: subset.flatMap((id) => visible.get(id) ?? []),
    hidden: subset.filter((id) => !visible.has(id) && existing.has(id)).length,
    deleted: subset.filter((id) => !visible.has(id) && !existing.has(id)).length,
  });
}

export async function getEvidence(req: ResolverRequest, ctx: ContextIds, deps: DraftDeps): Promise<Evidence | NotFound> {
  const found = await contextRun(req, ctx, deps);
  if (found === null) return notFound();
  const stored = await storedResult(deps.store, found.run.id);
  const draft = stored === null ? null : stored.version === 1 ? stored.draft : stored.kind === 'draft' ? stored.draft : null;
  if (draft === null) return notFound();
  const mining = stored !== null && stored.version === 2 && stored.kind === 'draft' ? stored.mining : null;
  const target = evidenceTarget(draft, mining, field(req.payload, 'stepKey'), field(req.payload, 'ruleId'));
  if (target === null) return notFound();
  const pages = Math.max(1, Math.ceil(target.ids.length / EVIDENCE_PAGE));
  const rawPage = field(req.payload, 'page');
  const page = typeof rawPage === 'number' && Number.isInteger(rawPage) && rawPage >= 0 && rawPage < pages ? rawPage : 0;
  const pageIds = target.ids.slice(page * EVIDENCE_PAGE, (page + 1) * EVIDENCE_PAGE);
  const counter = page === 0 && target.counter !== null ? { matchedSkipped: target.counter.matchedSkipped.slice(0, COUNTER_MAX), tookUnmatched: target.counter.tookUnmatched.slice(0, COUNTER_MAX) } : null;
  const all = [...new Set([...pageIds, ...(counter?.matchedSkipped ?? []), ...(counter?.tookUnmatched ?? [])])];
  const split = await lookup(all, deps);
  return {
    n: target.n,
    N: target.N,
    page,
    pages,
    ...split(pageIds),
    total: target.ids.length,
    counter: counter === null || target.counter === null ? null : { matchedSkipped: { ...split(counter.matchedSkipped), total: target.counter.matchedSkipped.length }, tookUnmatched: { ...split(counter.tookUnmatched), total: target.counter.tookUnmatched.length } },
  };
}
