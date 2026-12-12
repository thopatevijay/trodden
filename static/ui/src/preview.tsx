/**
 * Dev-only design-review harness (`vite` dev server → /preview.html?state=…&theme=…). Renders each
 * page state from fixed answers so screenshots and axe can cover them (/start Phase 6b). Not part of
 * the production build (vite.config.ts builds index.html only) and never deployed.
 */
import '@atlaskit/css-reset';
import 'virtual:trodden-tokens.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AdminApi, AdminHealth as Health, Api, GetRun, HealthReady, ListWorkTypes } from './api';
import { AdminHealth } from './pages/AdminHealth';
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
const draft: GetRun = {
  state: 'drafted',
  casesN: 60,
  errorCode: null,
  draft: {
    N: 60,
    steps: [
      { key: 'status:10032', name: 'Backlog', n: 60, N: 60 },
      { key: 'status:10033', name: 'Selected for Development', n: 60, N: 60 },
      { key: 'status:3', name: 'In Progress', n: 60, N: 60 },
      { key: 'status:10002', name: 'Done', n: 60, N: 60 },
    ],
    edges: [
      { from: 'Done', to: 'In Progress', cases: 6 },
      { from: 'Backlog', to: 'Selected for Development', cases: 60 },
      { from: 'Selected for Development', to: 'Done', cases: 30 },
      { from: 'Selected for Development', to: 'In Progress', cases: 60 },
      { from: 'In Progress', to: 'Done', cases: 36 },
      { from: 'In Progress', to: 'Selected for Development', cases: 60 },
    ],
  },
};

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
  drafted: () => Promise.resolve({ state: 'ready', canStart: true, workTypes: types('drafted') }),
};
const runs: Record<string, () => Promise<GetRun>> = {
  running: () => Promise.resolve({ state: 'collecting', casesN: null, errorCode: null, draft: null }),
  failed: () => Promise.resolve({ state: 'failed', casesN: null, errorCode: 'NOT_ENOUGH_SIGNAL', draft: null }),
  drafted: () => Promise.resolve(draft),
};
const api: Api = {
  listWorkTypes: lists[state] ?? lists.list ?? never,
  startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-1', existing: false }),
  getRun: runs[state] ?? (() => Promise.resolve(draft)),
  status: (runId) => (runs[state] ?? (() => Promise.resolve(draft)))().then((r) => ('ok' in r ? r : { state: r.state, step: null, casesN: r.casesN, errorCode: r.errorCode, runId })),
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
    {admin ? <AdminHealth api={adminApi} timeZone="UTC" /> : <ProjectPage api={api} />}
  </StrictMode>,
);
