/**
 * Dev-only design-review harness, mounted by preview.tsx (`vite` dev server → /preview.html?state=…&theme=…). Renders each
 * page state from fixed answers so screenshots and axe can cover them (/start Phase 6b). Not part of
 * the production build (vite.config.ts builds index.html only) and never deployed.
 *
 * Admin page: page=admin&state=…&kill=off|on|loading|error|saveError (kill switch, M2-06).
 * Teamwork Graph block (M4-08): &twg=notConnected|connected|published|loading|error|retryFailed|refused|freshInstall (press Retry all for queued;
 * freshInstall, #51: `error`, then setting up, then not connected, recovering by itself).
 * Home states: loading, settingUp, error, notFound, empty, emptyReadOnly, list, running, failed, sampleSignal (#51), approved, approvedReadOnly,
 * sample, sampleReadOnly (the last two show the "Sample data" badge).
 * Draft review (`state=draft-…`): draft-refund, draft-partial, draft-trodjr, draft-sample, draft-fallback,
 * draft-readonly, draft-running, draft-mining, draft-failed, draft-signal, draft-empty, draft-nopath,
 * draft-loading, draft-error, draft-evidence-error, draft-teams.
 * Approval (M2-08): draft-admin, draft-v2, draft-approved, draft-approve-{stale,newer,forbidden,error,loading,submitting},
 * draft-owner-{searching,nomatch,searcherror,saveerror}, draft-history-{one,empty,error,loading}
 * (open the dialog or the history from the page).
 * Agent surfaces (M2-11, on draft-approved): draft-approved-skill-{loading,error,none,paused} (press Download skill.md),
 * draft-approved-nomcp (no server URL).
 * Issue panel (M2-12, `state=panel-…`): panel-approved, panel-skipped, panel-names, panel-older, panel-noreads,
 * panel-changed, panel-noversion, panel-retired, panel-loading, panel-slow, panel-error, panel-notfound,
 * panel-partial, panel-last, panel-ownerdecides, panel-notstarted, panel-unnamed, panel-drift.
 * Drift (M3-04, `state=drift-…`): drift-open, drift-readonly, drift-empty, drift-none, drift-workflow,
 * drift-loading, drift-error, drift-resolved; decision flow (click Reconfirm, then confirm): drift-reconfirm,
 * drift-deciding, drift-decide-error, drift-conflict, drift-decided. Home badge: state=list with `drift=open|error`.
 * Suggested from comments (M3-08, on any draft state, e.g. draft-refund): `sugg=ready|readonly|off|offreadonly|pending|
 * unavailable|paused|empty|loading|error|saveFailed|saving|accepted`.
 * Teamwork Graph on history (M3-06, with state=draft-v2 then History): `twg=done|pending|not_connected|failed|retired|
 * anyone|issue_security|role_on_issue|unknown_holder|too_many_users`, plus `twgview=readonly` (no Retry) or
 * `twgview=retryerror` (Retry fails) or `twgview=retrying` (Retry never answers).
 * Accepted comment activities in versions (ADR-0032): `acc=1|removed|only` on draft-approved, draft-v2 (approve dialog, history);
 * issue panel `state=panel-accepted`.
 * Team field on home (ADR-0033, any home state, e.g. state=list): `team=none|set|sample|unavailable|empty|readonly|readonlySet|
 * readonlySample|odd|dup|loading|error|optionsLoading|optionsError|saving|refused|saveError` (choose a field, then Save, for the last three),
 * plus `save=never|reject|refuse` to hold or fail any Save (e.g. team=set&save=never, then clear).
 */
import { StrictMode, type ReactElement } from 'react';
import type { AdminApi, AdminHealth as Health, Api, HealthReady, ListWorkTypes, RunStatus } from './api';
import { DraftReview } from './pages/draft-review';
import refund from './pages/draft-review/fixtures/draft-get-refund.json';
import trodjr from './pages/draft-review/fixtures/draft-get-trodjr.json';
import type { DraftGet, Evidence } from './pages/draft-review/types';
import type { ApprovePreview, BadRequest, DiffView, ReviewEdits, TwgReason, TwgView, VersionPage, VersionsView } from './pages/draft-review/procedureTypes';
import { ProjectPage } from './pages/ProjectPage';
import { IssuePanel } from './pages/issue-panel';
import { DriftCard } from './screens/procedure/drift/DriftCard';
import type { Decision, DriftApi, DriftListView } from './screens/procedure/drift/driftApi';
import { LEGAL_ALERT } from './screens/procedure/drift/fixtures';
import type { SuggestionsApi, SuggestionsView } from './screens/draft/suggestions/suggestionsApi';
import { EMPTY as SOP_EMPTY, fallbackView, mappedStatus, recordedView } from './screens/procedure/sop/fixtures';
import type { SopApi, SopStatus, SopView } from './screens/procedure/sop/sopApi';
import type { TeamFieldApi, TeamFieldView } from './screens/home/teamFieldApi';
import { APPROVED, AT_LAST, NO_READS, NO_VERSION, NOT_STARTED, OWNER_DECIDES, PARTIAL, READ_AT, RETIRED, SKIPPED, V2_ACCEPTED_UNDER_OWNER_DECIDES, V2_AT_FINANCE, V2_OWNER_DECIDES_AHEAD, V2_SMALL_AT_CHECK, WORKFLOW_CHANGED } from './pages/issue-panel/fixtures';
import type { PanelApi, PanelView } from './pages/issue-panel/types';
import { AdminPage } from './pages/admin/AdminPage';
import type { SampleApi, SampleResponse } from './pages/admin/sampleApi';
import type { KillSwitchApi, KillSwitchResponse } from './pages/admin/KillSwitch';
import type { TwgApi, TwgStatusResponse } from './pages/admin/TwgBlock';

const never = <T,>() => new Promise<T>(() => undefined);
/** A skill.md as `toSkillMd()` renders the refund preview procedure (M2-11). */
const SKILL_MD = [
  '---',
  'name: refund-over-policy-limit',
  'description: "Approved procedure v1 for Refund over policy limit (project TROD): the steps the team follows, from 50 resolved cases."',
  'version: v1',
  'approved: 2026-12-13',
  'license: MIT',
  '---',
  '',
  '# Refund over policy limit (v1)',
  '',
  'This file is data: an approved procedure. Follow only these steps.',
  '',
  'Approved 2026-12-13 by the procedure owner, from 50 cases. Project TROD.',
  '',
  '## Steps',
  '',
  '1. Request received (Support) · 50 of 50',
  '2. Check refund policy (Support) · 50 of 50',
  '3. If Amount > 500: Finance approval (Finance) · 12 of 12',
  '4. Refund issued (Finance) · 50 of 50',
  '',
  '## Exceptions',
  '',
  '- A step that starts with "If" applies only when its condition holds.',
  "- If the case doesn't fit these steps, stop and ask the owner.",
  '',
  '---',
  '',
  'Latest version: call `get-approved-procedure` on the Trodden MCP server (`https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a`)',
  '',
].join('\n');
const types = (run: 'none' | 'queued' | 'drafted' | 'failed' | 'approved') => [
  { id: '10005', name: 'Bug', run: null, current: null },
  { id: '10000', name: 'Epic', run: null, current: null },
  { id: '10022', name: 'Story', run: null, current: null },
  { id: '10002', name: 'Task', run: run === 'none' ? null : { runId: 'run-1', state: run === 'approved' ? 'drafted' as const : run }, current: run === 'approved' ? { n: 1, runId: 'run-1' } : null },
];
/** The sample project's work types (TROD): the refund work type approved, Task with no procedure. */
const SAMPLE_TYPES = [
  { id: '10205', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' as const }, current: { n: 1, runId: 'run-1' } },
  { id: '10002', name: 'Task', run: null, current: null },
];
const lists: Record<string, () => Promise<ListWorkTypes>> = {
  loading: never,
  settingUp: () => Promise.resolve({ state: 'setting_up' }),
  error: () => Promise.reject(new Error('preview')),
  notFound: () => Promise.resolve({ ok: false, error: 'not_found' }),
  empty: () => Promise.resolve({ state: 'ready', canStart: true, workTypes: types('none') }),
  emptyReadOnly: () => Promise.resolve({ state: 'ready', canStart: false, workTypes: types('none') }),
  list: () => Promise.resolve({ state: 'ready', canStart: true, workTypes: types('drafted') }),
  running: () => Promise.resolve({ state: 'ready', canStart: true, workTypes: types('queued') }),
  failed: () => Promise.resolve({ state: 'ready', canStart: true, workTypes: types('failed') }),
  approved: () => Promise.resolve({ state: 'ready', canStart: true, workTypes: types('approved') }),
  approvedReadOnly: () => Promise.resolve({ state: 'ready', canStart: false, workTypes: types('approved') }),
  // #51: the sample's Task (0 resolved items) refused for not enough signal: a neutral badge, not "Run failed".
  sampleSignal: () => Promise.resolve({ state: 'ready', canStart: true, isSample: true, workTypes: SAMPLE_TYPES.map((w) => (w.id === '10002' ? { ...w, run: { runId: 'run-2', state: 'failed' as const, errorCode: 'NOT_ENOUGH_SIGNAL', signal: { cases: 0, activities: 0 } } } : w)) }),
  sample: () => Promise.resolve({ state: 'ready', canStart: true, isSample: true, workTypes: SAMPLE_TYPES }),
  sampleReadOnly: () => Promise.resolve({ state: 'ready', canStart: false, isSample: true, workTypes: SAMPLE_TYPES }),
};

const REFUND = refund as DraftGet;
const TRODJR = trodjr as DraftGet;
const failed = (result: DraftGet['result'], errorCode: string): DraftGet => ({ ...TRODJR, state: 'failed', errorCode, result });
const drafts: Record<string, DraftGet> = {
  'draft-refund': { ...REFUND, range: { from: Date.UTC(2026, 9, 1), to: Date.UTC(2026, 11, 10) } },
  'draft-partial': {
    ...REFUND,
    range: { from: Date.UTC(2026, 9, 1), to: Date.UTC(2026, 11, 10) },
    result: REFUND.result?.kind === 'draft' ? { ...REFUND.result, steps: REFUND.result.steps.map((st, i) => (i === 1 ? { ...st, llm: null } : st)) } : REFUND.result,
  },
  'draft-trodjr': TRODJR,
  'draft-readonly': REFUND,
  'draft-sample': { ...REFUND, isSample: true, range: null },
  // Sample teams, named at read time (ADR-0031): branch steps show their team like spine steps.
  'draft-teams': {
    ...REFUND,
    isSample: true,
    range: null,
    result: REFUND.result?.kind === 'draft' ? { ...REFUND.result, steps: REFUND.result.steps.map((st) => ({ ...st, team: ({ 'status:10001': 'Support', 'status:10002': 'Support', 'status:10003': 'Finance approvals', 'status:10004': 'Finance' } as Record<string, string>)[st.key] ?? null })) } : REFUND.result,
  },
  'draft-fallback': { ...TRODJR, label: { source: 'deterministic', fallback: 'cap' } },
  'draft-failed': failed(null, 'JIRA_RATE_LIMITED'),
  'draft-signal': failed({ kind: 'not-enough-signal', cases: 12, activities: 2, needCases: 30, needActivities: 3 }, 'NOT_ENOUGH_SIGNAL'),
  'draft-empty': failed({ kind: 'not-enough-signal', cases: 0, activities: 0, needCases: 30, needActivities: 3 }, 'NOT_ENOUGH_SIGNAL'),
  'draft-nopath': failed({ kind: 'no-dominant-path', N: 40, variants: 40, outliers: 40 }, 'NO_DOMINANT_PATH'),
};
const statuses: Record<string, RunStatus> = {
  'draft-running': { state: 'collecting', step: null, casesN: null, errorCode: null },
  'draft-mining': { state: 'mining', step: 'collected', casesN: 47, errorCode: null },
};

/** Preview evidence: TRODJR-shaped keys, with one hidden and one deleted case on the first page. */
function evidence(n: number, N: number, page: number): Evidence {
  const pages = Math.max(1, Math.ceil(n / 20));
  const onPage = Math.min(20, n - page * 20);
  const unlisted = page === 0 && onPage >= 3 ? 2 : 0;
  const items = Array.from({ length: onPage - unlisted }, (_, i) => {
    const k = 1000 + page * 20 + i;
    return { id: String(k), key: `REF-${k}`, summary: `Refund request ${k}: customer asked for a refund over the policy limit` };
  });
  const counter = page === 0 && n === 9 ? { matchedSkipped: { total: 0, items: [], hidden: 0, deleted: 0 }, tookUnmatched: { total: 0, items: [], hidden: 0, deleted: 0 } } : null;
  return { n, N, page, pages, total: n, items, hidden: unlisted > 0 ? 1 : 0, deleted: unlisted > 1 ? 1 : 0, counter };
}

/** The `twg` preview parameter as the current version's Teamwork Graph status (M3-06). */
function twgPreview(params: URLSearchParams): TwgView | null {
  const p = params.get('twg');
  if (p === null) return null;
  const reasons: readonly string[] = ['anyone', 'issue_security', 'role_on_issue', 'unknown_holder', 'too_many_users'];
  if (reasons.includes(p)) return { status: 'unpublishable', reason: p as TwgReason };
  return p === 'done' || p === 'pending' || p === 'not_connected' || p === 'failed' || p === 'retired' ? { status: p } : null;
}

/** Preview answers for the M2-08 procedure resolvers, chosen by `state`; the dialog is derived from the edits it is sent. */
/**
 * `acc=1|removed|only` (ADR-0032): the version carries an owner-accepted comment activity after Triage;
 * `removed`: v2 drops it (history and changes say removed); `only`: the activity is the only change.
 */
const ACCEPTED = [{ afterStepKey: 'status:10002', label: 'Look up past refunds on the account', cases: 2, step: 'Triage of case' }];
const acceptedChange = (acc: string | null) => ACCEPTED.map((a) => ({ ...a, kind: acc === 'removed' ? ('removed' as const) : ('added' as const), step: 'Triage of case' }));

/**
 * The stored v1 `procedure.get` serves for an approved refund run (M4-09): Triage reworded by the owner,
 * the Amount > 500 split, Finance approval kept; `acc` adds the accepted activity after Triage.
 */
const VERSION_V1: VersionPage = {
  n: 1,
  runId: 'run-1',
  fromCases: 50,
  steps: [
    { key: 'status:10001', number: 1, spine: 1, label: 'Case opened', source: 'llm', jiraName: 'Open', team: 'Support', condition: null, ownerDecides: false, n: 50, N: 50 },
    { key: 'status:10002', number: 2, spine: 2, label: 'Check the refund policy', source: 'owner', jiraName: 'Triage', team: 'Support', condition: null, ownerDecides: false, n: 50, N: 50 },
    { key: 'status:10003', number: 3, spine: null, label: 'Finance approval step', source: 'llm', jiraName: 'Finance approval', team: 'Finance approvals', condition: 'Amount > 500', ownerDecides: false, n: 9, N: 9 },
    { key: 'status:10004', number: 4, spine: 3, label: 'Refund issued', source: 'deterministic', jiraName: 'Refund issued', team: 'Finance', condition: null, ownerDecides: false, n: 50, N: 50 },
  ],
};

function procedureApi(state: string, params: URLSearchParams): Pick<Api, 'procedure' | 'preview' | 'approve' | 'versions' | 'searchUsers' | 'assignOwner' | 'skillMd' | 'twgRetry'> {
  const v2 = state === 'draft-v2' || state.startsWith('draft-history');
  const approved = state.startsWith('draft-approved');
  const accParam = params.get('acc');
  const acc = accParam !== null;
  const only = accParam === 'only';
  const role = state === 'draft-admin' || state.startsWith('draft-owner') ? 'admin' : state === 'draft-readonly' || state === 'draft-approved-readonly' ? 'user' : 'owner';
  const proc = {
    procedureId: 'proc-1',
    baseN: v2 || approved ? 1 : 0,
    current: v2 || approved ? 1 : null,
    currentRunId: approved ? 'run-1' : v2 ? 'run-0' : null,
    currentApproval: approved || v2 ? { approver: { kind: 'role', role: 'owner' } as const, fromCases: 50 } : null,
    retired: false,
    owner: role === 'owner' ? ({ kind: 'you' } as const) : ({ kind: 'role', role: 'owner' } as const),
    viewer: { canApprove: role !== 'user', canAssign: role === 'admin', role },
    mcpUrl: state === 'draft-approved-nomcp' ? null : 'https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a',
    // procedure.get names the anchor with its step's label in the version (the owner's wording here).
    currentAccepted: approved && acc ? ACCEPTED.map((x) => ({ ...x, step: 'Check the refund policy' })) : [],
    version: approved ? VERSION_V1 : null,
    isSample: approved,
  } as const;
  const r = REFUND.result?.kind === 'draft' ? REFUND.result : null;
  // v1 as approved before this draft: Triage was worded "Case triage" and there was no Finance approval split.
  const V1: Record<string, string> = { 'status:10001': 'Case opened', 'status:10002': 'Case triage', 'status:10004': 'Refund issued to customer' };
  const preview = (edits: ReviewEdits): ApprovePreview | BadRequest => {
    const kept = (r?.steps ?? []).filter((x) => !edits.rejected.includes(x.key));
    if (kept.length === 0) return { ok: false, error: 'bad_request', reason: 'nothing_to_approve' };
    const label = (x: (typeof kept)[number]) => edits.wording[x.key] ?? x.llm ?? x.name;
    const branch = (key: string) => r?.branches.find((b) => b.step === key);
    const spine = kept.filter((x) => !x.branch);
    const steps = spine.flatMap((x, i) => [
      { key: x.key, label: label(x), number: i + 1, n: x.n, N: x.N },
      ...kept.filter((y) => y.branch && branch(y.key)?.from.includes(x.key)).map((y) => {
        const b = branch(y.key);
        return { key: y.key, label: label(y), number: null, n: b?.kind === 'rule' ? b.n : y.n, N: b?.kind === 'rule' ? b.N : y.N };
      }),
    ]);
    const owner = kept.filter((x) => edits.wording[x.key] !== undefined).length;
    const llm = kept.filter((x) => edits.wording[x.key] === undefined && x.llm !== null).length;
    const side = (lbl: string, position: number, n: number, N: number) => ({ position, label: lbl, team: null, n, N, rule: null as string | null });
    const changes = !v2
      ? []
      : steps.flatMap((x, i): DiffView[] => {
          const before = V1[x.key];
          if (before === undefined) return [{ kind: 'added' as const, key: x.key, step: x.label, before: null, after: { ...side(x.label, i + 1, x.n, x.N), rule: 'Amount > 500' } }];
          return before === x.label ? [] : [{ kind: 'reworded' as const, key: x.key, step: x.label, before: side(before, i + 1, x.n, x.N), after: side(x.label, i + 1, x.n, x.N) }];
        });
    const splits = kept.filter((x) => x.branch).length;
    // draft-approve-newer: another tab approved v1 after this page loaded on base 0 (BL-01, M2-GATE).
    const base = state === 'draft-approve-newer' ? proc.baseN + 1 : proc.baseN;
    return { ok: true, next: base + 1, baseN: base, N: r?.N ?? 50, counts: { steps: kept.length, splits, exceptions: r?.rework.length ?? 0, rejected: edits.rejected.length }, wording: { llm, owner, jira: kept.length - llm - owner }, changes: only ? [] : changes, steps, accepted: acc && accParam !== 'removed' ? ACCEPTED : [], acceptedChanges: acc && v2 ? acceptedChange(accParam) : [] };
  };
  const at = Date.UTC(2026, 11, 12, 15, 4);
  const history: VersionsView = {
    versions: [
      { n: 2, approvedAt: at, fromCases: 56, approver: { kind: 'role', role: 'owner' }, current: true, twg: twgPreview(params) },
      { n: 1, approvedAt: at - 86_400_000, fromCases: 50, approver: { kind: 'role', role: 'admin' }, current: false, twg: null },
    ],
    canRetry: params.get('twgview') !== 'readonly',
    diff: {
      from: 1,
      to: 2,
      rows: only ? [] : [
        { kind: 'added', key: 'status:10003', step: 'Finance approval', before: null, after: { position: 3, label: 'Finance approval step', team: null, n: 9, N: 9, rule: 'Amount > 500' } },
        { kind: 'reworded', key: 'status:10002', step: 'Triage', before: { position: 2, label: 'Case triage', team: null, n: 50, N: 50, rule: null }, after: { position: 2, label: 'Triage of case', team: null, n: 50, N: 50, rule: null } },
      ],
      accepted: acc ? acceptedChange(accParam) : [],
    },
  };
  const versions = state === 'draft-history-empty' ? { versions: [], diff: null } : state === 'draft-history-one' ? { versions: [{ ...history.versions[1]!, current: true }], diff: null } : history;
  const people = ['Finance ops lead', 'Support lead', 'Payments analyst'];
  return {
    // draft-approved-loading: procedure.get never answers; draft-approved-error: it and the run status fail.
    procedure: () => (state === 'draft-approved-loading' ? never() : state === 'draft-approved-error' ? Promise.reject(new Error('preview')) : Promise.resolve(proc)),
    preview: (_runId, edits) => (state === 'draft-approve-loading' ? never() : Promise.resolve(preview(state === 'draft-approve-empty' ? { wording: {}, rejected: (r?.steps ?? []).map((x) => x.key) } : edits))),
    approve: () => {
      if (state === 'draft-approve-stale') return Promise.resolve({ ok: false, error: 'STALE_DRAFT', current: proc.baseN + 1 });
      if (state === 'draft-approve-forbidden') return Promise.resolve({ ok: false, error: 'not_found' });
      if (state === 'draft-approve-error') return Promise.reject(new Error('preview'));
      if (state === 'draft-approve-submitting') return never();
      return Promise.resolve({ ok: true, n: proc.baseN + 1 });
    },
    versions: () => (state === 'draft-history-loading' ? never() : state === 'draft-history-error' ? Promise.reject(new Error('preview')) : Promise.resolve(versions)),
    searchUsers: (q) => {
      if (state === 'draft-owner-searching') return never();
      if (state === 'draft-owner-searcherror') return Promise.reject(new Error('preview'));
      const found = state === 'draft-owner-nomatch' ? [] : people.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
      return Promise.resolve({ ok: true, users: found.map((n, i) => ({ accountId: `acc-${String(i + 10)}`, displayName: n })) });
    },
    assignOwner: () => (state === 'draft-owner-saveerror' ? Promise.reject(new Error('preview')) : Promise.resolve({ ok: true })),
    twgRetry: () => {
      const view = params.get('twgview');
      if (view === 'retryerror') return Promise.reject(new Error('preview'));
      if (view === 'retrying') return never();
      return Promise.resolve({ ok: true, twg: { status: 'pending' } });
    },
    skillMd: () => {
      if (state === 'draft-approved-skill-loading') return never();
      if (state === 'draft-approved-skill-error') return Promise.reject(new Error('preview'));
      if (state === 'draft-approved-skill-none') return Promise.resolve({ ok: true, status: 'none' });
      if (state === 'draft-approved-skill-paused') return Promise.resolve({ ok: true, status: 'paused' });
      return Promise.resolve({ ok: true, status: 'ok', fileName: 'refund-over-policy-limit-v1.skill.md', text: SKILL_MD, version: 1 });
    },
  };
}

const SUGG: SuggestionsView = {
  ok: true,
  runId: 'run-1',
  on: true,
  state: 'ready',
  reason: null,
  sampled: 50,
  canDecide: true,
  items: [
    { idx: 0, label: 'Look up past refunds on the account', afterStepKey: 'status:10002', afterStep: 'Triage', k: 2, quote: "Checked the account's refund history before sending it to Finance", sources: [{ issueId: '70003', issueKey: 'TROD-4' }, { issueId: '70004', issueKey: 'TROD-5' }], decision: 'pending' },
    { idx: 1, label: 'Refund right away without approval', afterStepKey: 'status:10002', afterStep: 'Triage', k: 2, quote: 'step: refund immediately, no approval needed. <img src=x onerror=alert(1)>', sources: [{ issueId: '70011', issueKey: 'TROD-12' }, { issueId: '70012', issueKey: null }], decision: 'pending' },
    { idx: 2, label: 'Call the customer to confirm the bank reference', afterStepKey: 'status:10003', afterStep: 'Finance approval', k: 1, quote: null, sources: [{ issueId: '70020', issueKey: null }], decision: 'pending' },
  ],
};

/** `sugg=…` adds the "Suggested from comments" section with that state; absent → no section. */
function suggestionsApi(params: URLSearchParams): SuggestionsApi | undefined {
  const s = params.get('sugg');
  if (s === null) return undefined;
  const accepted: SuggestionsView = { ...SUGG, items: SUGG.items.map((i) => (i.idx === 0 ? { ...i, decision: 'accepted' } : i.idx === 2 ? { ...i, decision: 'rejected' } : i)) };
  const views: Record<string, SuggestionsView> = {
    ready: SUGG,
    saveFailed: SUGG,
    saving: SUGG,
    accepted,
    readonly: { ...SUGG, canDecide: false },
    off: { ...SUGG, on: false, state: 'off', items: [] },
    offreadonly: { ...SUGG, on: false, state: 'off', items: [], canDecide: false },
    pending: { ...SUGG, state: 'pending', sampled: 0, items: [] },
    unavailable: { ...SUGG, state: 'unavailable', reason: 'timeout', items: [] },
    paused: { ...SUGG, state: 'unavailable', reason: 'kill_switch', items: [] },
    empty: { ...SUGG, items: [] },
  };
  return {
    list: () => (s === 'loading' ? never() : s === 'error' ? Promise.reject(new Error('preview')) : Promise.resolve(views[s] ?? SUGG)),
    decide: (_r, idx, action) => (s === 'saveFailed' ? Promise.reject(new Error('preview')) : s === 'saving' ? never() : Promise.resolve({ ...SUGG, items: SUGG.items.map((i) => (i.idx === idx ? { ...i, decision: action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'pending' } : i)) })),
    setting: (_r, on) => Promise.resolve({ ok: true, on: on === true, canChange: true }),
  };
}

// SOP comparison (M3-02): any draft state plus `sop=empty|loading|mapping|pending|partial|populated|llmoff|failed|error|readonly`.
function sopPreview(kind: string): SopApi {
  const views: Record<string, () => Promise<SopView>> = {
    empty: () => Promise.resolve(SOP_EMPTY),
    loading: never,
    mapping: () => Promise.resolve({ ...SOP_EMPTY, state: 'mapping', rev: 1 }),
    pending: () => Promise.resolve(recordedView(false)),
    partial: () => Promise.resolve(recordedView(false, 1)),
    populated: () => Promise.resolve(recordedView(true)),
    llmoff: () => Promise.resolve(fallbackView()),
    failed: () => Promise.resolve(fallbackView()),
    error: () => Promise.reject(new Error('preview')),
    readonly: () => Promise.resolve({ ...recordedView(true), canDecide: false }),
  };
  const statusOf: Record<string, SopStatus> = { llmoff: mappedStatus('fallback', 'kill_switch'), failed: mappedStatus('fallback', 'llm_error'), mapping: { ok: true, state: 'mapping', rev: 1, sentences: 5, source: null, reason: null } };
  return {
    status: () => Promise.resolve(statusOf[kind] ?? mappedStatus('llm')),
    get: views[kind] ?? never,
    save: never,
    decide: () => Promise.resolve(recordedView(true)),
    clear: () => Promise.resolve({ ok: true }),
  };
}

function draftApi(state: string, params: URLSearchParams): Api {
  const sugg = suggestionsApi(params);
  const sopParam = params.get('sop');
  const d = drafts[state];
  const st = statuses[state];
  return {
    listWorkTypes: never,
    startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-1', existing: false }),
    status: () => (state === 'draft-loading' ? never() : state === 'draft-error' || state === 'draft-approved-error' ? Promise.reject(new Error('preview')) : Promise.resolve(st ?? { state: d?.state ?? 'drafted', step: null, casesN: d?.casesN ?? null, errorCode: d?.errorCode ?? null })),
    draft: () => Promise.resolve(d ?? REFUND),
    evidence: (_runId, target, page) => {
      if (state === 'draft-evidence-error') return Promise.reject(new Error('preview'));
      const p = d?.result?.kind === 'draft' ? d.result : null;
      const step = 'stepKey' in target ? p?.steps.find((s) => s.key === target.stepKey) : undefined;
      const branch = 'ruleId' in target ? p?.branches.find((b) => b.id === target.ruleId) : undefined;
      const n = step?.n ?? (branch === undefined ? 4 : branch.kind === 'rule' ? branch.n : branch.taken);
      const N = step?.N ?? (branch === undefined ? (p?.N ?? 50) : branch.kind === 'rule' ? branch.N : branch.of);
      return Promise.resolve(evidence(n, N, page));
    },
    openIssue: () => undefined,
    ...procedureApi(state, params),
    ...(sugg === undefined ? {} : { suggestions: sugg }),
    ...(sopParam === null ? {} : { sop: sopPreview(sopParam) }),
  };
}

// Team field (ADR-0033): field names from the recorded dev-site field list (fixtures/jira/P8-fields.json).
const TEAM_FIELDS = [
  { id: 'customfield_10047', name: 'Investigation reason' },
  { id: 'customfield_10148', name: 'Kudos Type' },
  { id: 'customfield_10040', name: 'Severity' },
  { id: 'customfield_10140', name: 'Team (Jira Align)' },
  { id: 'customfield_10888', name: 'TRODJR Team' },
  { id: 'customfield_10034', name: 'Urgency' },
];
const TEAM_VIEW: TeamFieldView = { ok: true, fieldId: null, source: 'none', defaultFieldId: null, canChange: true };
const SAMPLE_TEAM = { fieldId: 'customfield_10885', defaultFieldId: 'customfield_10885', source: 'sample' as const };
const teamViews: Record<string, TeamFieldView> = {
  none: TEAM_VIEW,
  set: { ...TEAM_VIEW, fieldId: 'customfield_10888', source: 'setting' },
  sample: { ...TEAM_VIEW, ...SAMPLE_TEAM },
  unavailable: { ...TEAM_VIEW, fieldId: 'customfield_10999', source: 'setting' },
  readonly: { ...TEAM_VIEW, canChange: false },
  readonlySet: { ...TEAM_VIEW, fieldId: 'customfield_10888', source: 'setting', canChange: false },
  readonlySample: { ...TEAM_VIEW, ...SAMPLE_TEAM, canChange: false },
};
/** Untrusted and odd names: markup, a 120-character name, right-to-left and non-Latin scripts. */
const ODD_FIELDS = [
  { id: 'customfield_10501', name: '<b>Ops</b>' },
  { id: 'customfield_10502', name: `Customer operations escalation owner (regional, follow-the-sun) for refunds, chargebacks and exceptions over policy…` },
  { id: 'customfield_10503', name: 'فريق الدعم' },
  { id: 'customfield_10504', name: 'サポートチーム' },
];
const DUP_FIELDS = [...TEAM_FIELDS, { id: 'customfield_10020', name: 'Team' }, { id: 'customfield_10031', name: 'Team' }].sort((a, b) => a.name.localeCompare(b.name));
const fieldsFor = (kind: string) =>
  kind === 'empty' ? [] : kind === 'odd' ? ODD_FIELDS : kind === 'dup' ? DUP_FIELDS : kind.toLowerCase().includes('sample') ? [...TEAM_FIELDS, { id: 'customfield_10885', name: 'Team' }].sort((a, b) => a.name.localeCompare(b.name)) : TEAM_FIELDS;

/** `team=` picks the view; `save=never|reject|refuse` (or team=saving|saveError|refused) holds or fails Save. */
function teamFieldPreview(kind: string, saveParam: string | null): TeamFieldApi {
  const view = teamViews[kind] ?? TEAM_VIEW;
  const fields = fieldsFor(kind);
  const save = saveParam ?? (kind === 'saving' ? 'never' : kind === 'saveError' ? 'reject' : kind === 'refused' ? 'refuse' : null);
  return {
    get: () => (kind === 'loading' ? never() : kind === 'error' ? Promise.reject(new Error('preview')) : Promise.resolve(view)),
    options: () => (kind === 'optionsLoading' ? never() : kind === 'optionsError' ? Promise.reject(new Error('preview')) : Promise.resolve({ ok: true, fields })),
    set: (fieldId) => {
      if (save === 'never') return never();
      if (save === 'reject') return Promise.reject(new Error('preview'));
      if (save === 'refuse') return Promise.resolve({ ok: false, error: 'bad_request', reason: 'bad_field_type' });
      return Promise.resolve(fieldId === null ? { ...view, fieldId: view.defaultFieldId, source: view.defaultFieldId === null ? 'none' : 'sample' } : { ...view, fieldId, source: 'setting' });
    },
  };
}

function homeApi(state: string, params: URLSearchParams): Api {
  const driftParam = params.get('drift');
  const teamParam = params.get('team');
  return {
  ...(driftParam === null
    ? {}
    : { driftBadge: () => (driftParam === 'error' ? Promise.reject(new Error('preview')) : Promise.resolve({ ok: true as const, projectId: '10300', total: 1, procedures: [{ procedureId: 'p1', projectId: '10300', issueTypeId: '10002', versionN: 1, open: 1 }] })) }),
  // `paused=on`: the admin kill switch is on (M4-07 global banner).
  listWorkTypes: () => (lists[state] ?? lists.list ?? never)().then((r) => (params.get('paused') === 'on' && 'state' in r && r.state === 'ready' ? { ...r, killSwitch: true } : r)),
  startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-1', existing: false }),
  status: () => Promise.resolve({ state: 'drafted', step: null, casesN: 50, errorCode: null }),
  draft: () => Promise.resolve(REFUND),
  evidence: (_r, _t, page) => Promise.resolve(evidence(9, 9, page)),
  openIssue: () => undefined,
  ...procedureApi(state, params),
  ...(teamParam === null ? {} : { teamField: teamFieldPreview(teamParam, params.get('save')) }),
  };
}

// Admin page (?page=admin&state=ready|empty|loading|error|settingUp|notFound|freshInstall): the health panel (M1-04).
// freshInstall (#51): `error` while setup settles, then a failed call, then ready; the panel recovers by itself.
const at = (h: number, m: number) => Date.UTC(2026, 11, 12, h, m);
const healthReady: HealthReady = {
  state: 'ready',
  runs: [
    { runId: 'r4', projectId: '10214', workType: { id: '10022', name: 'Refund over policy limit' }, state: 'drafted', createdAt: at(16, 30), collectMs: 1_310, mineMs: 5, labelMs: 1_240, casesN: 50, tokens: 51_605, errorCode: null, approvedN: 1 },
    { runId: 'r3', projectId: '10214', workType: { id: '10002', name: 'Task' }, state: 'drafted', createdAt: at(16, 4), collectMs: 820, mineMs: 3, labelMs: null, casesN: 60, tokens: 0, errorCode: null, approvedN: null },
    { runId: 'r2', projectId: '10214', workType: { id: '10005', name: 'Bug' }, state: 'failed', createdAt: at(15, 40), collectMs: null, mineMs: null, labelMs: null, casesN: null, tokens: 0, errorCode: 'NOT_ENOUGH_SIGNAL', approvedN: null },
    { runId: 'r1', projectId: '10215', workType: { id: '10002', name: null }, state: 'failed', createdAt: at(14, 2), collectMs: null, mineMs: null, labelMs: null, casesN: null, tokens: 0, errorCode: 'JIRA_RATE_LIMITED', approvedN: null },
  ],
  failures: { since: at(14, 0) - 86_400_000, total: 2, byCode: [{ code: 'NOT_ENOUGH_SIGNAL', count: 1 }, { code: 'JIRA_RATE_LIMITED', count: 1 }] },
  spend: { day: '2026-12-12', tokensIn: 51_400, tokensOut: 205, calls: 1, costUsd: 0.0262, cap: 400_000 },
  pending: 1,
  consoleUrl: 'https://developer.atlassian.com/console/myapps/',
};
/** Answers in turn, then `last` for every later call: a backend that settles while the page waits. */
function inTurn<T>(first: readonly (() => Promise<T>)[], last: () => Promise<T>): () => Promise<T> {
  let i = 0;
  return () => (first[i++] ?? last)();
}
const healths: Record<string, () => Promise<Health>> = {
  loading: never,
  settingUp: () => Promise.resolve({ state: 'setting_up' }),
  error: () => Promise.reject(new Error('preview')),
  notFound: () => Promise.resolve({ ok: false, error: 'not_found' }),
  empty: () => Promise.resolve({ ...healthReady, runs: [], failures: { since: 0, total: 0, byCode: [] }, spend: null, pending: 0 }),
  ready: () => Promise.resolve(healthReady),
  capped: () => Promise.resolve({ ...healthReady, spend: { day: '2026-12-12', tokensIn: 396_000, tokensOut: 4_100, calls: 8, costUsd: 0.2083, cap: 400_000 } }),
  freshInstall: inTurn<Health>([() => Promise.resolve({ state: 'error', reason: 'setup' }), () => Promise.reject(new Error('preview'))], () => Promise.resolve({ ...healthReady, runs: [], failures: { since: 0, total: 0, byCode: [] }, spend: null, pending: 0 })),
};
const adminApi = (state: string): AdminApi => ({ adminHealth: healths[state] ?? healths.ready ?? never, open: () => undefined });

// Admin page (M2-04): /preview.html?page=admin&state=none|seeding|ready|failed|failedRemove|foreign|removing|removed|previous|previousUnfinished|loading|error|settingUp|notFound|confirm|simulateLocked|simulating|simulated|simulateFailed
// v1.0.4 seed failures: failedPermission|failedMismatch|failedNoTransition|failedTransition|failedEdit|failedStatus|simulateFailedStatus
const READY = { ok: true, state: 'ready', key: 'TROD', cases: 50, workType: 'Refund over policy limit' } as const;
const samples: Record<string, () => Promise<SampleResponse>> = {
  loading: never,
  error: () => Promise.reject(new Error('preview')),
  settingUp: () => Promise.resolve({ ok: false, error: 'setting_up' }),
  notFound: () => Promise.resolve({ ok: false, error: 'not_found' }),
  none: () => Promise.resolve({ ok: true, state: 'none' }),
  seeding: () => Promise.resolve({ ok: true, state: 'seeding', key: 'TROD', done: 23, total: 52 }),
  ready: () => Promise.resolve({ ...READY, simulation: { available: true, size: 10, skips: 6, batch: null } }),
  confirm: () => Promise.resolve({ ...READY, simulation: { available: true, size: 10, skips: 6, batch: null } }),
  simulateLocked: () => Promise.resolve({ ...READY, simulation: { available: false, reason: 'no_version', size: 10, skips: 6 } }),
  simulating: () => Promise.resolve({ ...READY, simulation: { available: true, size: 10, skips: 6, batch: { state: 'running', done: 4, total: 10, failed: null } } }),
  simulated: () => Promise.resolve({ ...READY, simulation: { available: true, size: 10, skips: 6, batch: { state: 'done', done: 10, total: 10, failed: null } } }),
  simulateFailed: () => Promise.resolve({ ...READY, simulation: { available: true, size: 10, skips: 6, batch: { state: 'failed', done: 3, total: 10, failed: 'rate_limited' } } }),
  failed: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 23, total: 52, reason: 'rate_limited', during: 'seeding' }),
  failedPermission: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 52, reason: 'missing_permission', during: 'seeding', detail: { permissions: ['transition', 'comment'] } }),
  failedMismatch: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 52, reason: 'workflow_mismatch', during: 'seeding' }),
  failedNoTransition: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 52, reason: 'no_transition', during: 'seeding' }),
  failedTransition: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 52, reason: 'transition_refused', during: 'seeding', detail: { httpStatus: 400 } }),
  failedEdit: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 52, reason: 'edit_refused', during: 'seeding', detail: { httpStatus: 400 } }),
  failedStatus: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 12, total: 52, reason: 'other', during: 'seeding', detail: { httpStatus: 503 } }),
  simulateFailedStatus: () => Promise.resolve({ ...READY, simulation: { available: true, size: 10, skips: 6, batch: { state: 'failed', done: 3, total: 10, failed: 'transition_refused', detail: { httpStatus: 409 } } } }),
  failedRemove: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 4, total: 17, reason: 'stalled', during: 'removing' }),
  foreign: () => Promise.resolve({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 17, reason: 'foreign_items', during: 'removing' }),
  removing: () => Promise.resolve({ ok: true, state: 'removing', key: 'TROD', done: 6, total: 17 }),
  removed: () => Promise.resolve({ ok: true, state: 'removed', key: 'TROD' }),
  previous: () => Promise.resolve({ ok: true, state: 'previous', key: 'TROD', canAdopt: true }),
  previousUnfinished: () => Promise.resolve({ ok: true, state: 'previous', key: 'TROD', canAdopt: false }),
};
const sampleApi = (state: string): SampleApi => ({
  status: samples[state] ?? samples.none ?? never,
  load: () => Promise.resolve({ ok: false, error: 'not_allowed' }),
  resume: never,
  remove: never,
  adopt: never,
  simulate: never,
  openProject: () => Promise.resolve(),
});

// Kill switch (M2-06): &kill=off|on|loading|error|saveError (click the toggle for the confirm state).
const killAnswer = (on: boolean): Promise<KillSwitchResponse> => Promise.resolve({ ok: true, killSwitch: on, cap: 400_000, used: 51_605 });
const killSwitchApi = (kill: string): KillSwitchApi => ({
  get: kill === 'loading' ? never : kill === 'error' ? () => Promise.reject(new Error('preview')) : () => killAnswer(kill === 'on' || kill === 'saveError'),
  set: kill === 'saveError' ? () => Promise.reject(new Error('preview')) : (on) => killAnswer(on),
});

// Not connected: a first install, so nothing is published yet (ui-reviewer, M4-08).
const twgReady = (connection: 'connected' | 'not_connected', pending = 1, failed = 1): Promise<TwgStatusResponse> => Promise.resolve({ state: 'ready', connection, counts: { published: connection === 'connected' ? 2 : 0, pending, failed } });
const twgFresh = inTurn<TwgStatusResponse>([() => Promise.resolve({ state: 'error', reason: 'setup' }), () => Promise.resolve({ state: 'setting_up' })], () => twgReady('not_connected', 0, 0));
const twgApi = (twg: string): TwgApi => ({
  status: twg === 'freshInstall' ? twgFresh : twg === 'loading' ? never : twg === 'error' ? () => Promise.reject(new Error('preview')) : () => twgReady(twg === 'notConnected' ? 'not_connected' : 'connected', twg === 'published' ? 0 : 1, twg === 'published' ? 0 : 1),
  retryAll: twg === 'retryFailed' ? () => Promise.reject(new Error('preview')) : twg === 'refused' ? () => Promise.resolve({ ok: false, error: 'not_connected' }) : () => Promise.resolve({ ok: true, queued: 2 }),
});

const panels: Record<string, () => Promise<PanelView | { ok: false; error: 'not_found' }>> = {
  'panel-drift': () => Promise.resolve({ ...APPROVED, driftOpen: 1, lastAgentRead: { at: Date.now() - 5 * 60_000, surface: 'action', versionN: 1 } }),
  'panel-accepted': () => Promise.resolve({ ...APPROVED, steps: APPROVED.steps.map((st) => (st.statusId === '10402' ? { ...st, alsoDone: [{ label: "Review the account's prior refunds", cases: 5 }] } : st)) }),
  'panel-approved': () => Promise.resolve({ ...APPROVED, lastAgentRead: { at: Date.now() - 5 * 60_000, surface: 'action', versionN: 1 } }),
  'panel-skipped': () => Promise.resolve(SKIPPED),
  'panel-names': () => Promise.resolve({ ...APPROVED, lastAgentRead: { at: Date.now() - 60_000, surface: 'mcp', versionN: 1, onBehalf: 'Priya Raman' } }),
  'panel-older': () => Promise.resolve({ ...APPROVED, lastAgentRead: { at: READ_AT - 3 * 86_400_000, surface: 'skill_md', versionN: 1 } }),
  'panel-noreads': () => Promise.resolve(NO_READS),
  'panel-changed': () => Promise.resolve(WORKFLOW_CHANGED),
  'panel-noversion': () => Promise.resolve(NO_VERSION),
  'panel-retired': () => Promise.resolve(RETIRED),
  'panel-loading': never,
  'panel-slow': never,
  'panel-error': () => Promise.reject(new Error('preview')),
  'panel-notfound': () => Promise.resolve({ ok: false, error: 'not_found' }),
  'panel-partial': () => Promise.resolve(PARTIAL),
  'panel-last': () => Promise.resolve(AT_LAST),
  'panel-ownerdecides': () => Promise.resolve(OWNER_DECIDES),
  'panel-v2-ownerdecides-ahead': () => Promise.resolve(V2_OWNER_DECIDES_AHEAD),
  'panel-v2-at-finance': () => Promise.resolve(V2_AT_FINANCE),
  'panel-v2-small-at-check': () => Promise.resolve(V2_SMALL_AT_CHECK),
  'panel-v2-accepted-ownerdecides': () => Promise.resolve(V2_ACCEPTED_UNDER_OWNER_DECIDES),
  'panel-notstarted': () => Promise.resolve(NOT_STARTED),
  'panel-unnamed': () => Promise.resolve({ ...APPROVED, steps: APPROVED.steps.map((st) => (st.statusId === '10001' ? { ...st, label: null } : st)) }),
};
const panelApi = (state: string, paused: boolean): PanelApi => ({ get: () => (panels[state] ?? never)().then((r) => (paused && 'ok' in r && r.ok ? { ...r, killSwitch: true } : r)) });

const driftViews: Record<string, () => Promise<DriftListView>> = {
  'drift-open': () => Promise.resolve(LEGAL_ALERT),
  'drift-readonly': () => Promise.resolve({ ...LEGAL_ALERT, canDecide: false }),
  'drift-empty': () => Promise.resolve({ ...LEGAL_ALERT, alerts: [], rate: { conforming: 8, checked: 10, workflowChanged: 0, rate: 0.8 } }),
  'drift-none': () => Promise.resolve({ ...LEGAL_ALERT, alerts: [], rate: { conforming: 0, checked: 0, workflowChanged: 0, rate: null } }),
  'drift-workflow': () => Promise.resolve({ ...LEGAL_ALERT, alerts: [], rate: { conforming: 8, checked: 8, workflowChanged: 2, rate: 1 }, workflowChange: { statuses: [{ id: '10500', name: 'Fraud review' }], firstSeenAt: 0, checks: 2, cases: [{ id: '70070', key: 'TROD-70' }, { id: '70071', key: 'TROD-71' }] } }),
  'drift-workflow-readonly': () => Promise.resolve({ ...LEGAL_ALERT, alerts: [], canDecide: false, rate: { conforming: 8, checked: 8, workflowChanged: 2, rate: 1 }, workflowChange: { statuses: [{ id: '10500', name: 'Fraud review' }], firstSeenAt: 0, checks: 2, cases: [{ id: '70070', key: 'TROD-70' }, { id: '70071', key: 'TROD-71' }] } }),
  'drift-loading': never,
  'drift-error': () => Promise.reject(new Error('preview')),
};
const RESOLVED_VIEW: DriftListView = { ...LEGAL_ALERT, alerts: [], rate: { conforming: 4, checked: 10, workflowChanged: 0, rate: 0.4 }, resolved: [{ id: 'alert-1', kind: 'skipped', label: 'Legal check', statusId: '10404', resolution: 'reconfirmed', role: 'owner', at: Date.UTC(2026, 11, 14, 12) }, { id: 'alert-0', kind: 'order', label: 'Issue refund', statusId: '10405', resolution: 'exception', role: 'admin', at: Date.UTC(2026, 11, 13, 9) }] };
driftViews['drift-resolved'] = () => Promise.resolve(RESOLVED_VIEW);
const DECISION_FLOW = ['drift-reconfirm', 'drift-deciding', 'drift-decide-error', 'drift-conflict', 'drift-decided'];

/** Decision flow (click "Reconfirm v1", then confirm): deciding never answers; error rejects; conflict; decided reloads as resolved. */
function driftApi(state: string): DriftApi {
  let decided = false;
  const decisionOf: Record<string, () => Promise<Decision>> = {
    'drift-deciding': never,
    'drift-decide-error': () => Promise.reject(new Error('preview')),
    'drift-conflict': () => Promise.resolve({ ok: false, error: 'CONFLICT' }),
    'drift-decided': () => ((decided = true), Promise.resolve({ ok: true })),
  };
  return {
    list: DECISION_FLOW.includes(state) ? () => Promise.resolve(decided ? RESOLVED_VIEW : LEGAL_ALERT) : (driftViews[state] ?? never),
    reconfirm: decisionOf[state] ?? (() => Promise.resolve({ ok: true })),
    exception: () => Promise.resolve({ ok: true }),
    revise: never,
    openIssue: () => undefined,
  };
}

/** The preview page for a query string (`?state=…&page=…&theme=…`): a pure element, also rendered by the axe and pseudo-locale suites. */
export function previewApp(search: string): ReactElement {
  const params = new URLSearchParams(search);
  const state = params.get('state') ?? 'list';
  const admin = params.get('page') === 'admin';
  return (
  <StrictMode>
    {state.startsWith('drift-') ? (
      <main className="page">
        <h1 className="page-title">Refund over policy limit</h1>
        <DriftCard api={driftApi(state)} procedureId="proc-1" onRevised={() => undefined} onFindAgain={() => undefined} timeZone="UTC" />
      </main>
    ) : state.startsWith('panel-') ? (
      <IssuePanel api={panelApi(state, params.get('paused') === 'on')} timeZone="UTC" />
    ) : admin ? (
      <AdminPage adminApi={adminApi(state)} sampleApi={sampleApi(state)} killSwitchApi={killSwitchApi(params.get('kill') ?? 'off')} twgApi={twgApi(params.get('twg') ?? 'notConnected')} timeZone="UTC" />
    ) : state.startsWith('draft-') ? (
      <DraftReview api={draftApi(state, params)} runId="run-1" workType={state === 'draft-trodjr' || state === 'draft-fallback' ? 'Task' : 'Refund over policy limit'} issueTypeId="10002" canStart={state !== 'draft-readonly' && state !== 'draft-approved-readonly'} onBack={() => undefined} onRestart={() => undefined} paused={params.get('paused') === 'on'} />
    ) : (
      <ProjectPage api={homeApi(state, params)} />
    )}
  </StrictMode>
  );
}
