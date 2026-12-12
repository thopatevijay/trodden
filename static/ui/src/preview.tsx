/**
 * Dev-only design-review harness (`vite` dev server → /preview.html?state=…&theme=…). Renders each
 * page state from fixed answers so screenshots and axe can cover them (/start Phase 6b). Not part of
 * the production build (vite.config.ts builds index.html only) and never deployed.
 *
 * Home states: loading, settingUp, error, notFound, empty, emptyReadOnly, list, running, failed.
 * Draft review (`state=draft-…`): draft-refund, draft-partial, draft-trodjr, draft-sample, draft-fallback,
 * draft-readonly, draft-running, draft-mining, draft-failed, draft-signal, draft-empty, draft-nopath,
 * draft-loading, draft-error, draft-evidence-error.
 */
import '@atlaskit/css-reset';
import 'virtual:trodden-tokens.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AdminApi, AdminHealth as Health, Api, HealthReady, ListWorkTypes, RunStatus } from './api';
import { AdminHealth } from './pages/AdminHealth';
import { DraftReview } from './pages/draft-review';
import refund from './pages/draft-review/fixtures/draft-get-refund.json';
import trodjr from './pages/draft-review/fixtures/draft-get-trodjr.json';
import type { DraftGet, Evidence } from './pages/draft-review/types';
import { ProjectPage } from './pages/ProjectPage';

const params = new URLSearchParams(location.search);
const state = params.get('state') ?? 'list';
const html = document.documentElement;
html.setAttribute('data-theme', 'light:light dark:dark spacing:spacing typography:typography shape:shape');
html.setAttribute('data-color-mode', params.get('theme') === 'dark' ? 'dark' : 'light');

const never = <T,>() => new Promise<T>(() => undefined);
const types = (run: 'none' | 'queued' | 'drafted' | 'failed') => [
  { id: '10005', name: 'Bug', run: null },
  { id: '10000', name: 'Epic', run: null },
  { id: '10022', name: 'Story', run: null },
  { id: '10002', name: 'Task', run: run === 'none' ? null : { runId: 'run-1', state: run } },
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

function draftApi(): Api {
  const d = drafts[state];
  const st = statuses[state];
  return {
    listWorkTypes: never,
    startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-1', existing: false }),
    status: () => (state === 'draft-loading' ? never() : state === 'draft-error' ? Promise.reject(new Error('preview')) : Promise.resolve(st ?? { state: d?.state ?? 'drafted', step: null, casesN: d?.casesN ?? null, errorCode: d?.errorCode ?? null })),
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
  };
}

const homeApi: Api = {
  listWorkTypes: lists[state] ?? lists.list ?? never,
  startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-1', existing: false }),
  status: () => Promise.resolve({ state: 'drafted', step: null, casesN: 50, errorCode: null }),
  draft: () => Promise.resolve(REFUND),
  evidence: (_r, _t, page) => Promise.resolve(evidence(9, 9, page)),
  openIssue: () => undefined,
};

// Admin page (?page=admin&state=ready|empty|loading|error|settingUp|notFound): the health panel (M1-04).
const at = (h: number, m: number) => Date.UTC(2026, 11, 12, h, m);
const healthReady: HealthReady = {
  state: 'ready',
  runs: [
    { runId: 'r4', projectId: '10214', workType: { id: '10022', name: 'Refund over policy limit' }, state: 'drafted', createdAt: at(16, 30), collectMs: 1_310, mineMs: 5, labelMs: 1_240, casesN: 50, tokens: 51_605, errorCode: null },
    { runId: 'r3', projectId: '10214', workType: { id: '10002', name: 'Task' }, state: 'drafted', createdAt: at(16, 4), collectMs: 820, mineMs: 3, labelMs: null, casesN: 60, tokens: 0, errorCode: null },
    { runId: 'r2', projectId: '10214', workType: { id: '10005', name: 'Bug' }, state: 'failed', createdAt: at(15, 40), collectMs: null, mineMs: null, labelMs: null, casesN: null, tokens: 0, errorCode: 'NOT_ENOUGH_SIGNAL' },
    { runId: 'r1', projectId: '10215', workType: { id: '10002', name: null }, state: 'failed', createdAt: at(14, 2), collectMs: null, mineMs: null, labelMs: null, casesN: null, tokens: 0, errorCode: 'JIRA_RATE_LIMITED' },
  ],
  failures: { since: at(14, 0) - 86_400_000, total: 2, byCode: [{ code: 'NOT_ENOUGH_SIGNAL', count: 1 }, { code: 'JIRA_RATE_LIMITED', count: 1 }] },
  spend: { day: '2026-12-12', tokensIn: 51_400, tokensOut: 205, calls: 1, costUsd: 0.0262 },
  pending: 1,
  consoleUrl: 'https://developer.atlassian.com/console/myapps/',
};
const healths: Record<string, () => Promise<Health>> = {
  loading: never,
  settingUp: () => Promise.resolve({ state: 'setting_up' }),
  error: () => Promise.reject(new Error('preview')),
  notFound: () => Promise.resolve({ ok: false, error: 'not_found' }),
  empty: () => Promise.resolve({ ...healthReady, runs: [], failures: { since: 0, total: 0, byCode: [] }, spend: null, pending: 0 }),
  ready: () => Promise.resolve(healthReady),
};
const adminApi: AdminApi = { adminHealth: healths[state] ?? healths.ready ?? never, open: () => undefined };
const admin = params.get('page') === 'admin';

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');
createRoot(container).render(
  <StrictMode>
    {admin ? (
      <AdminHealth api={adminApi} timeZone="UTC" />
    ) : state.startsWith('draft-') ? (
      <DraftReview api={draftApi()} runId="run-1" workType={state === 'draft-trodjr' || state === 'draft-fallback' ? 'Task' : 'Refund over policy limit'} issueTypeId="10002" canStart={state !== 'draft-readonly'} onBack={() => undefined} onRestart={() => undefined} />
    ) : (
      <ProjectPage api={homeApi} />
    )}
  </StrictMode>,
);
