import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { readPanelIssue, type PanelIssue } from '../../adapters/jira/panelIssue';
import { lookupNames } from '../../adapters/jira/users';
import { getKillSwitch } from '../../adapters/kvs/settings';
import { forgeKvs, getProcedureSettings } from '../../adapters/kvs/store';
import type { ClientOptions } from '../../adapters/sql/client';
import { latestAgentRead, panelProcedure, type AgentReadRow, type PanelProcedure, type ReadSurface } from '../../adapters/sql/panel';
import type { StepKey } from '../../domain/draft';
import { buildCase } from '../../domain/history';
import { compareIds, parseFieldId, type FieldId, type IssueId, type ProcedureId } from '../../domain/ids';
import type { LabelSource, VersionSteps } from '../../domain/procedure/version';
import { displayActor, type DisplaySettings } from '../../domain/privacy/display';
import { orderSteps, type OrderedStep } from '../../domain/render/procedure';
import { orderedSteps as orderedStepKeys, position, splitOptions, type Position, type Split } from '../../domain/replay/position';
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
  /** The admin kill switch (M2-06); absent → off. */
  readonly killSwitch?: () => Promise<boolean>;
}

export function forgePanelDeps(): PanelDeps {
  return { client: {}, userJira: forgeTransport('user'), settings: (id) => getProcedureSettings(id, forgeKvs), names: (ids) => lookupNames(ids), killSwitch: () => getKillSwitch() };
}

export interface PanelStep {
  readonly key: StepKey;
  /** The status this step is keyed by, for the "Status <id>" fallback when no name is known. */
  readonly statusId: string | null;
  /** The step's 1-based number in the served procedure (`orderSteps`: MCP, `skill.md`, check-case). */
  readonly number: number;
  /** Owner wording, else LLM wording, else the status's live name from the panel's one Jira read; else null. */
  readonly label: string | null;
  readonly labelSource: LabelSource;
  /**
   * "n of N cases", as every served surface counts it (`orderSteps`, render/procedure.ts): a spine
   * step's run support; a rule step's cases that took it of the cases its condition holds for; an
   * owner-decides step's cases that took it of the cases that reached its decision.
   */
  readonly support: { readonly n: number; readonly N: number };
  /** Why a rule step applies to this item (the rule holds), one part per condition; null otherwise. */
  readonly because: readonly Because[] | null;
  /** The step is a split with no rule: the owner decides (no "because" line). */
  readonly ownerDecides: boolean;
  /** Owner-accepted comment activities after this step (ADR-0032); absent when none. No quote. */
  readonly alsoDone?: readonly { readonly label: string; readonly cases: number }[];
  /**
   * A rule step whose rule doesn't hold for this item (and that it never went through): the item's own
   * value for each failing condition ("Doesn't apply (Amount is 50)"). A muted row, so the served count
   * stays visibly accounted for. Absent otherwise.
   */
  readonly notApplicable?: readonly Because[];
  /**
   * An undecided owner-decides step further ahead: the split it will be, counted at its decision point
   * as if the item were there (`splitOptions`, the version graph's edges). Absent otherwise.
   */
  readonly ahead?: PanelSplit;
}

/** An owner-decides split: each option "taken of reached", and where the remaining cases went (edges). */
export interface PanelSplit {
  /** The decision point: the step the options are counted from. */
  readonly at: PanelStep | null;
  readonly reached: number;
  readonly options: readonly { readonly step: PanelStep; readonly taken: number | null }[];
  readonly others: readonly { readonly step: PanelStep; readonly taken: number }[];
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
  /**
   * The item's steps in the served order (`orderSteps`), with display labels: the applicable steps
   * (`position.applicable`), the rule steps that don't apply to it (`notApplicable`), and the
   * owner-decides steps still ahead of it (undecided, with `ahead`), except those offered in `split`,
   * which show there. "Step x of y" uses `number` and `stepCount`, not these rows.
   */
  readonly steps: readonly PanelStep[];
  /** The item's current status, named now as the viewer. */
  readonly status: { readonly id: string; readonly name: string | null };
  readonly lastAgentRead: AgentRead | null;
  /**
   * When the next move is an owner-decides split the item hasn't taken yet: every option (the split's
   * steps, then the step it would otherwise go to), each counted "taken of reached" from the event log
   * (`splitOptions`, M2-12). `taken` is null for a version approved without edges. Else null.
   */
  readonly split: PanelSplit | null;
  /** The agent-read statement failed: the procedure still shows, the Agents section shows an error. */
  readonly readsError: boolean;
  /** Open drift alerts on the current version (M3-04): the panel's "Drift open on vN" line. */
  readonly driftOpen: number;
  /**
   * The served procedure's step count (`orderSteps`), the "y" of "Now: step x of y" (x is the current
   * step's `number`). Owner decision on #118: always the count MCP, `skill.md` and the agent serve, so a
   * pending owner choice or a rule that doesn't hold for this item never lowers it. 0 with no version.
   */
  readonly stepCount: number;
  /** The admin kill switch (M2-06) for the panel's paused notice (M4-07): one KVS read, no Jira call. */
  readonly killSwitch: boolean;
}

const ruleFields = (rule: Rule): FieldId[] => (isCompound(rule) ? rule.all.map((c) => c.fieldId) : [rule.fieldId]);

/** The version's rule fields: the only attributes the panel asks Jira for. */
export function attributeFieldsOf(version: VersionSteps | undefined): FieldId[] {
  const ids = (version?.branches ?? []).flatMap((b) => (b.kind === 'rule' ? ruleFields(b.rule) : []));
  return [...new Set(ids)].filter((f) => parseFieldId(f) !== null).sort(compareIds);
}

function becauseOf(branch: BranchRule | null, issue: PanelIssue): Because[] | null {
  if (branch?.kind !== 'rule' || !evaluate(branch.rule, issue.attributes)) return null;
  const parts: readonly Condition[] = isCompound(branch.rule) ? branch.rule.all : [branch.rule];
  return parts.map((c) => {
    const shown = issue.display[c.fieldId];
    const raw = issue.attributes[c.fieldId];
    const threshold = typeof c.value === 'number' ? `${c.value}${'currency' in c && c.currency !== undefined ? ` ${c.currency}` : ''}` : null;
    return { field: shown?.field ?? c.fieldId, value: shown?.value ?? String(raw ?? ''), op: c.op, threshold };
  });
}

/** The item's value for each condition of a rule that doesn't hold for it; null when it holds or isn't a rule. */
function notApplicableOf(branch: BranchRule | null, issue: PanelIssue): Because[] | null {
  if (branch?.kind !== 'rule' || evaluate(branch.rule, issue.attributes)) return null;
  const parts: readonly Condition[] = isCompound(branch.rule) ? branch.rule.all : [branch.rule];
  return parts.filter((c) => !evaluate(c, issue.attributes)).map((c) => {
    const shown = issue.display[c.fieldId];
    const raw = issue.attributes[c.fieldId];
    return { field: shown?.field ?? c.fieldId, value: shown?.value ?? (raw === undefined ? '' : String(raw)), op: c.op, threshold: null };
  });
}

/** The rows for `keys`, named and counted as served; `applicable` marks which rule steps apply. */
function stepsOf(version: VersionSteps, keys: readonly StepKey[], issue: PanelIssue, applicable: ReadonlySet<string>): PanelStep[] {
  const byKey = new Map<string, OrderedStep & { number: number }>(orderSteps(version).map((o, i) => [o.step.key, { ...o, number: i + 1 }]));
  const also = alsoDoneOf(version);
  return keys.flatMap((key) => {
    const o = byKey.get(key);
    if (o === undefined) return [];
    const s = o.step;
    const statusId = s.activityId.startsWith('status:') ? s.activityId.slice('status:'.length) : null;
    const live = statusId === null ? null : (issue.statusNames[statusId] ?? null);
    const alsoDone = also.get(key);
    const notApplicable = applicable.has(key) ? null : notApplicableOf(o.branch, issue);
    const step: PanelStep = { key, statusId, number: o.number, label: s.label.owner ?? s.label.llm ?? live, labelSource: s.label.source, support: { n: o.n, N: o.N }, because: becauseOf(o.branch, issue), ownerDecides: o.branch?.kind === 'owner-decides' };
    return [{ ...step, ...(alsoDone === undefined ? {} : { alsoDone }), ...(notApplicable === null ? {} : { notApplicable }) }];
  });
}

/**
 * The panel's rows, in the served order: the applicable steps, the rule steps that don't apply to the
 * item, and every owner-decides step after the current one that the item hasn't taken (the owner
 * hasn't decided yet), unless the split offers it. An untaken owner-decides step before the current
 * one was decided against, so it is not a row.
 */
export function rowKeys(version: VersionSteps, pos: Position, split: Split | null): StepKey[] {
  const order = orderSteps(version);
  const applicable = new Set<string>(pos.applicable);
  const offered = new Set<string>((split?.options ?? []).map((o) => o.key));
  const at = pos.current === undefined ? -1 : order.findIndex((o) => o.step.key === pos.current);
  const undecided = (o: OrderedStep, i: number): boolean => o.branch?.kind === 'owner-decides' && i > at && !offered.has(o.step.key);
  return order.filter((o, i) => applicable.has(o.step.key) || o.branch?.kind === 'rule' || undecided(o, i)).map((o) => o.step.key);
}

/**
 * The split an undecided owner-decides step ahead will be: `splitOptions` as if the item stood at the
 * last applicable step before it. Null when that step isn't one of its decision points.
 */
function aheadOf(version: VersionSteps, pos: Position, key: StepKey): Split | null {
  const order = orderedStepKeys(version);
  const anchor = order.slice(0, order.indexOf(key)).filter((k) => pos.applicable.includes(k)).at(-1);
  if (anchor === undefined) return null;
  const split = splitOptions(version, { ...pos, current: anchor });
  return split?.options.some((o) => o.key === key) === true ? split : null;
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

/** The panel's view of one issue against the work type's current version (pure; no I/O). */
export function viewOf(procedure: PanelProcedure | null, issue: PanelIssue, issueId: IssueId): Omit<PanelView, 'lastAgentRead' | 'readsError' | 'killSwitch'> {
  const status = { id: issue.status.id, name: issue.status.name };
  const base = { ok: true as const, procedureId: procedure?.id ?? null, versionN: null, retired: procedure?.retired ?? false, position: null, steps: [], split: null, status, driftOpen: procedure?.driftOpen ?? 0, stepCount: 0 };
  const current = procedure?.current;
  if (current === undefined || current === null) return base;
  const kase = buildCase({ issueId, projectId: issue.projectId, issueTypeId: issue.issueTypeId, resolvedAt: 0, attributes: issue.attributes, changes: issue.changes, teamFieldId: null });
  const pos = position(current.steps, kase.events, issue.attributes);
  const split = splitOptions(current.steps, pos);
  const applicable = new Set<string>(pos.applicable);
  const rows = stepsOf(current.steps, rowKeys(current.steps, pos, split), issue, applicable).map((st) => {
    const ahead = st.ownerDecides && !applicable.has(st.key) ? splitOf(current.steps, aheadOf(current.steps, pos, st.key), issue, applicable) : null;
    return ahead === null ? st : { ...st, ahead };
  });
  return { ...base, versionN: current.n, stepCount: orderSteps(current.steps).length, position: pos, steps: rows, split: splitOf(current.steps, split, issue, applicable) };
}

function splitOf(version: VersionSteps, split: Split | null, issue: PanelIssue, applicable: ReadonlySet<string>): PanelSplit | null {
  if (split === null) return null;
  const steps = stepsOf(version, [split.at, ...split.options.map((o) => o.key), ...split.others.map((o) => o.key)], issue, applicable);
  const named = <T extends { key: StepKey }>(xs: readonly T[]) => xs.flatMap((o) => {
    const step = steps.find((st) => st.key === o.key);
    return step === undefined ? [] : [{ ...o, step }];
  });
  return { at: steps.find((st) => st.key === split.at) ?? null, reached: split.reached, options: named(split.options).map(({ step, taken }) => ({ step, taken })), others: named(split.others).map(({ step, taken }) => ({ step, taken })) };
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
  // Information only: an unreadable switch shows no notice rather than failing the panel.
  const killP = deps.killSwitch?.().catch(() => false) ?? Promise.resolve(false);
  const issue = await readPanelIssue(deps.userJira, issueId, attributeFieldsOf(procedure?.current?.steps));
  if (issue === null || issue.projectId !== projectId) return notFound();
  if (issue.issueTypeId !== issueTypeId) return { ...viewOf(null, issue, issueId), lastAgentRead: null, readsError: false, killSwitch: await killP };
  return { ...viewOf(procedure, issue, issueId), lastAgentRead: await readerOf(read, settingsP, ctx, deps), readsError, killSwitch: await killP };
}
