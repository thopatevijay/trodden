/**
 * The draft-review view model (M2-07): pure functions from the `draft.get` payload to rows and copy, so
 * every rendering rule is tested without a DOM. Jira and LLM text is passed through as data and is only
 * ever rendered as React text (ADR-0012). Durations and dates are dropped for sample data (ADR-0021).
 */
import type { RunState } from '../../api';
import { formatAmount } from '../../i18n/format';
import { t, type MessageKey } from '../../i18n/t';
import type { BranchRow, ConditionRow, DraftGet, DraftResult, EvidenceTarget, StepRow } from './types';

export const POLL_MS = 2_000;

/** States after which the poller stops: the draft is read once, or the failure is shown. */
export const isTerminal = (state: RunState): boolean => state === 'drafted' || state === 'failed';

export interface Badge {
  readonly n: number;
  readonly N: number;
  readonly text: string;
  /** "9 of 9 cases": the 375 px form (docs/design/screens/draft-review.md). */
  readonly long: string;
  readonly aria: string;
  /** The popover heading. */
  readonly title: string;
  readonly target: EvidenceTarget;
}

export interface StepVM {
  readonly key: string;
  readonly number: number;
  /** The deterministic label (Jira name). */
  readonly name: string;
  /** Suggested wording, shown beside `name` with the LLM chip; null when there is none. */
  readonly llm: string | null;
  /** The owner's approved wording (an approved version, M4-09); absent or null in a draft. */
  readonly owner?: string | null;
  readonly team: string;
  readonly rework: string | null;
  /** Path stroke weight in px (tokens.md `trodden.path.stroke`): 2 + 6 × n / N, rounded. */
  readonly weight: number;
  readonly badge: Badge;
  readonly splits: readonly BranchVM[];
}

export interface BranchVM {
  readonly id: string;
  readonly kind: 'rule' | 'owner-decides';
  /** "When Amount > 500", or "Owner decides". */
  readonly heading: string;
  /** "Amount > 500 → Finance approval · 9 of 9", or "In Progress · 30 of 60". */
  readonly summary: string;
  readonly body: string | null;
  /** The branch step's key (for review edits). */
  readonly stepKey: string;
  readonly stepName: string;
  readonly stepLlm: string | null;
  /** The owner's approved wording for the branch step (M4-09); absent or null in a draft. */
  readonly stepOwner?: string | null;
  /** The branch step's team line, as on spine steps ("Team: Finance approvals"; ADR-0031). */
  readonly stepTeam: string;
  readonly counter: string | null;
  /** "Rule from the Amount field, found in the event log"; null for owner decides. */
  readonly source: string | null;
  readonly badge: Badge;
  /** The other arm: every case at the split is in one arm or the other. Null on an approved version (its count needs the run's draft). */
  readonly otherwise: { readonly heading: string; readonly badge: Badge } | null;
}

export interface ExceptionVM {
  readonly id: string;
  readonly text: string;
  readonly badge: Badge;
}

export interface DraftVM {
  /** Cases in the run. */
  readonly N: number;
  readonly found: string;
  readonly range: string | null;
  readonly labelSource: string;
  readonly fallback: { readonly title: string; readonly body: string; readonly counts: string } | null;
  readonly sample: boolean;
  readonly rows: readonly StepVM[];
  readonly rework: readonly ExceptionVM[];
  readonly outliers: readonly ExceptionVM[];
  readonly stepCount: number;
}

type DraftOnly = Extract<DraftResult, { kind: 'draft' }>;

export function badge(n: number, N: number, target: EvidenceTarget, titleKey: MessageKey): Badge {
  return { n, N, text: t('evidence.badge', { n, total: N }), long: t('evidence.badgeLong', { n, total: N }), aria: t('evidence.badgeAria', { n, total: N }), title: t(titleKey, { n, total: N }), target };
}

/** A condition value in the viewer's locale; a currency only when the rule carries one. */
function valueText(c: ConditionRow, locale: string): string {
  if (typeof c.value === 'number') return formatAmount(c.value, c.currency, { locale });
  return typeof c.value === 'string' ? c.value : new Intl.ListFormat(locale, { type: 'disjunction' }).format(c.value);
}

const OP_KEY: Readonly<Record<ConditionRow['op'], MessageKey>> = { gt: 'cond.gt', gte: 'cond.gte', lt: 'cond.lt', lte: 'cond.lte', eq: 'cond.eq', in: 'cond.in' };

export function conditionText(c: ConditionRow, locale: string): string {
  const value = valueText(c, locale);
  return t(OP_KEY[c.op], { field: c.field, value, values: value });
}

export function ruleText(conditions: readonly ConditionRow[], locale: string): string {
  const [a, b] = conditions.map((c) => conditionText(c, locale));
  return b === undefined ? (a ?? '') : t('cond.and', { a: a ?? '', b });
}

export const teamText = (team: string | null): string => (team === null ? t('path.teamUnknown') : t('path.team', { team }));

function branchVM(b: BranchRow, steps: readonly StepRow[], locale: string): BranchVM {
  const step = steps.find((s) => s.key === b.step);
  const llm = step?.llm ?? null;
  const otherwise = { heading: t(b.kind === 'rule' ? 'path.branch.otherwise' : 'path.branch.otherCases'), badge: badge(b.otherwise.n, b.otherwise.N, { ruleId: b.otherwise.id }, 'evidence.title') };
  const base = { id: b.id, stepKey: b.step, stepName: b.stepName, stepLlm: llm, stepTeam: teamText(step?.team ?? null), otherwise };
  if (b.kind === 'owner-decides') {
    return {
      ...base,
      kind: 'owner-decides',
      heading: t('path.branch.ownerDecides'),
      summary: t('path.branch.ownerDecidesCount', { step: b.stepName, n: b.taken, total: b.of }),
      body: t('path.branch.ownerDecidesBody'),
      counter: null,
      source: null,
      badge: badge(b.taken, b.of, { ruleId: b.id }, 'evidence.title'),
    };
  }
  const condition = ruleText(b.conditions, locale);
  return {
    ...base,
    kind: 'rule',
    heading: t('path.branch.when', { condition }),
    summary: t('path.branch.summary', { condition, step: b.stepName, n: b.n, total: b.N }),
    body: null,
    counter: b.counterExamples > 0 ? t('path.branch.counter', { count: b.counterExamples }) : null,
    source: b.conditions[0] === undefined ? null : t('path.branch.ruleSource', { field: b.conditions[0].field }),
    badge: badge(b.n, b.N, { ruleId: b.id }, 'evidence.titleBranch'),
  };
}

/** `trodden.path.stroke`: min 2 px, max 8 px, scaled by support. */
export function pathWeight(n: number, N: number): number {
  return N <= 0 ? 2 : Math.round(2 + (6 * Math.min(n, N)) / N);
}

/** The spine step a branch block follows: its last decision point on the spine, else the last step. */
function anchorOf(b: BranchRow, spine: readonly StepRow[]): number {
  const at = spine.reduce((best, s, i) => (b.from.includes(s.key) ? i : best), -1);
  return at < 0 ? spine.length - 1 : at;
}

function stepRows(r: DraftOnly, locale: string): StepVM[] {
  const spine = r.steps.filter((s) => !s.branch);
  return spine.map((s, i) => ({
    key: s.key,
    number: i + 1,
    name: s.name,
    llm: s.llm,
    team: teamText(s.team),
    rework: s.rework > 0 ? t('path.rework', { count: s.rework }) : null,
    weight: pathWeight(s.n, s.N),
    badge: badge(s.n, s.N, { stepKey: s.key }, 'evidence.title'),
    splits: r.branches.filter((b) => anchorOf(b, spine) === i).map((b) => branchVM(b, r.steps, locale)),
  }));
}

function dateRange(p: DraftGet, locale: string): string | null {
  if (p.isSample || p.range === null) return null;
  const f = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const [from, to] = [f.format(p.range.from), f.format(p.range.to)];
  return from === to ? t('draft.meta.rangeOne', { date: from }) : t('draft.meta.range', { from, to });
}

const FALLBACK: Readonly<Record<'unavailable' | 'cap' | 'paused', MessageKey>> = { unavailable: 'draft.llm.reason.unavailable', cap: 'draft.llm.reason.cap', paused: 'draft.llm.reason.paused' };

/**
 * The run's wording source, true for a mixed run: when the LLM worded only some steps, the header
 * says how many, and each step's chip says its own source (spec state "Partial").
 */
function labelSourceText(p: DraftGet, r: DraftOnly): string {
  const worded = r.steps.filter((s) => s.llm !== null).length;
  if (p.label?.source !== 'llm' || worded === 0) return t('draft.meta.labelJira');
  return worded === r.steps.length ? t('draft.meta.labelLlm') : t('draft.meta.labelLlmSome', { n: worded, total: r.steps.length });
}

export function draftView(p: DraftGet, r: DraftOnly, locale: string): DraftVM {
  const fallback = p.label?.fallback ?? null;
  return {
    N: r.N,
    found: t('draft.meta.found', { count: r.N }),
    range: dateRange(p, locale),
    labelSource: labelSourceText(p, r),
    fallback: fallback === null ? null : { title: t('draft.llm.title'), body: t(FALLBACK[fallback]), counts: t('draft.llm.counts') },
    sample: p.isSample,
    rows: stepRows(r, locale),
    rework: r.rework.map((w) => ({ id: w.id, text: t('exceptions.rework', { status: w.toName }), badge: badge(w.cases, w.N, { ruleId: w.id }, 'evidence.title') })),
    outliers: r.outliers.map((o) => ({ id: o.id, text: pathText(o.steps), badge: badge(o.cases, o.N, { ruleId: o.id }, 'evidence.title') })),
    stepCount: r.steps.length,
  };
}

/** "Open then Triage then Legal check" (`outliers.item`, no arrow glyphs). */
export function pathText(steps: readonly string[]): string {
  const [first = '', ...rest] = steps;
  return rest.reduce((acc, s) => t('outliers.item', { from: acc, to: s }), first);
}

/** Run failure codes (M2-03 `ERROR`, and M1-03's lower-case ones) to copy. */
export function failureReason(code: string | null): string {
  if (code === 'JIRA_RATE_LIMITED' || code === 'JIRA_ERROR' || code === 'rate_limited' || code === 'jira_error') return t('draft.run.reason.jira');
  if (code === 'JIRA_TIMEOUT') return t('draft.run.reason.timeout');
  if (code === 'NOT_ENOUGH_SIGNAL' || code === 'NO_DOMINANT_PATH' || code === 'no_resolved_items') return t('draft.run.reason.signal');
  return t('draft.run.reason.unknown');
}

export type Screen =
  | { readonly kind: 'empty' }
  | { readonly kind: 'signal'; readonly items: string; readonly activities: string }
  | { readonly kind: 'no-path'; readonly body: string }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'draft'; readonly view: DraftVM };

/** The screen for a finished run's payload. */
export function screenOf(p: DraftGet, locale: string): Screen {
  const r = p.result;
  if (r?.kind === 'not-enough-signal') {
    if (r.cases === 0) return { kind: 'empty' };
    return {
      kind: 'signal',
      items: t('home.signal.items', { count: r.cases }),
      activities: t('home.signal.activities', { count: r.activities }),
    };
  }
  if (r?.kind === 'no-dominant-path') return { kind: 'no-path', body: t('draft.noPath.body', { variants: r.variants, count: r.N }) };
  if (r?.kind === 'draft' && p.state === 'drafted') return { kind: 'draft', view: draftView(p, r, locale) };
  return { kind: 'failed', reason: failureReason(p.errorCode) };
}

/** The progress lines for an active run: the stage, then what is known so far. */
export function stageLines(state: RunState, casesN: number | null): string[] {
  const known = casesN === null ? [] : [t('run.stage.collected', { count: casesN })];
  if (state === 'queued') return [t('run.stage.queued')];
  if (state === 'collecting') return [t('run.stage.collectingStart')];
  if (state === 'mining') return [t('run.stage.mining'), ...known];
  if (state === 'labelling') return [t('run.stage.labelling'), ...known];
  return [t('run.stage.done')];
}

/** Stage 1–3 of the three-stage progress (collect, find steps, word). */
export function stageNumber(state: RunState): 1 | 2 | 3 {
  return state === 'queued' || state === 'collecting' ? 1 : state === 'mining' ? 2 : 3;
}
