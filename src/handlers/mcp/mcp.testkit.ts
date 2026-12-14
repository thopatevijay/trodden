/**
 * Test-only harness for the MCP tools (M2-11): M2-09's `ActionDeps` over the sqlite testkit, the
 * recorded Jira replay (`fixtures/jira/`) and M1-05's recorded `POST /permissions/check`. Every Jira
 * request and permission call is recorded for the spies. Never used in the product path.
 */
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { fixture, replay, type Recorded, type Route } from '../../adapters/jira/replay';
import { KILL_SWITCH_KEY } from '../../adapters/kvs/settings';
import { procedureSettingsKey } from '../../adapters/kvs/store';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { Draft } from '../../domain/draft';
import type { ProcedureId } from '../../domain/ids';
import { buildVersionSteps, type VersionSteps } from '../../domain/procedure/version';
import { isPaused, type ActionDeps } from '../action/get-approved-procedure';

export const APPROVED_AT = Date.UTC(2026, 11, 13, 9, 30);

/** The handler's two arguments exactly as Forge delivered an MCP `tools/call` (M0-05 `action-payload.6.mcp.json`). */
export function mcpCall(input: Record<string, unknown>): { payload: Record<string, unknown>; context: unknown } {
  const raw = JSON.parse(readFileSync('fixtures/rovo/action-payload.6.mcp.json', 'utf8')) as { payload: Record<string, unknown>; context: unknown };
  const rest = Object.fromEntries(Object.entries(raw.payload).filter(([k]) => !['issueKey', 'projectKey', 'issueTypeId'].includes(k)));
  return { payload: { ...rest, ...input }, context: raw.context };
}

/** v1 of the recorded TRODJR run (M0-03 → fixtures/runs): spine 10032 → 10033 → 10002, owner-decides 3 after 10033. */
export function trodjrV1(): VersionSteps {
  const { draft } = JSON.parse(readFileSync('fixtures/runs/TRODJR-run-result.json', 'utf8')) as { draft: Draft };
  const built = buildVersionSteps(draft, { wording: { 'status:10033': 'Pick it up' }, rejected: [] });
  if (!built.ok) throw new Error(built.error);
  return built.steps;
}

export interface ProcedureSeed {
  readonly id: string;
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly owner?: string | null;
  readonly version?: VersionSteps | null;
  readonly retiredAt?: number | null;
  readonly showNames?: boolean;
}

export type PermissionFile = 'permissions-check-granted.json' | 'permissions-check-denied.json';

export function harness(o: { procedures: readonly ProcedureSeed[]; routes: readonly Route[]; perms?: PermissionFile; paused?: boolean }) {
  const db = sqliteDb();
  const kv = new Map<string, unknown>();
  for (const p of o.procedures) {
    db.db.prepare('INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES (?, ?, ?, ?, ?, 1, ?)').run(p.id, p.projectId, p.issueTypeId, p.owner === undefined ? 'acc-02' : p.owner, 'acc-03', p.retiredAt ?? null);
    if (p.version !== null) db.db.prepare('INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, ?, 1, ?, ?, ?, 60, ?, 0)').run(`v-${p.id}`, p.id, JSON.stringify(p.version ?? trodjrV1()), 'acc-02', APPROVED_AT, 'run-trodjr');
    if (p.showNames === true) kv.set(procedureSettingsKey(p.id as ProcedureId), { showNames: true });
  }
  if (o.paused === true) kv.set(KILL_SWITCH_KEY, true);
  db.statements.length = 0;
  const jira = replay(...o.routes);
  const permissionCalls: unknown[] = [];
  const res = (JSON.parse(readFileSync(`fixtures/jira/${o.perms ?? 'permissions-check-granted.json'}`, 'utf8')) as { response: { status: number; body: unknown } }).response;
  const lines: string[] = [];
  const names = vi.fn((ids: readonly string[]) => Promise.resolve(new Map(ids.map((id) => [id, `User ${id}`]))));
  const store = { get: <T>(k: string) => Promise.resolve(kv.get(k) as T | undefined), set: (k: string, v: unknown) => Promise.resolve(void kv.set(k, v)) };
  let t = 1_765_620_000_000;
  const deps: ActionDeps = {
    jira,
    permissions: {
      transport: (body) => {
        permissionCalls.push(body);
        return Promise.resolve({ status: res.status, json: () => Promise.resolve(res.body) });
      },
    },
    sql: { driver: db.driver },
    store,
    isPaused: () => isPaused(store),
    names,
    now: () => (t += 7),
    log: (l) => lines.push(l),
  };
  const audit = () => db.all<{ kind: string; procedure_id: string | null; version_n: number | null; actor_account_id: string; data_json: string }>('SELECT kind, procedure_id, version_n, actor_account_id, data_json FROM audit');
  return { deps, db, jira, permissionCalls, lines, names, audit };
}

/** Recorded `GET /project/{key}` (P7), re-pointed at another project ID and key: the same object shape. */
export function project(id: string, key: string): Recorded {
  const rec = fixture('P7-project-without-browse-as-site-admin.json');
  return { ...rec, body: { ...(rec.body as object), id, key } };
}

const statusShape = (id: string): { id: string; name: string } => {
  const types = fixture('M1-03-project-statuses.json').body as { id: string; statuses: { id: string; name: string }[] }[];
  return types.find((x) => x.id === '10002')?.statuses.find((s) => s.id === id) ?? { id, name: `Unlisted ${id}` };
};

/**
 * `GET /issue/{key|id}?fields=…&expand=changelog,names` for TRODJR-1 (id 66424), composed exactly as
 * M2-12's panel test does from recordings of the same objects: the issue from `P1-search-max100.json`,
 * the first `histories` of `P3-changelog-TRODJR-1.json`, the status from `M1-03-project-statuses.json`.
 * UNRECORDED: `fields.project` beyond `{ id, key }` and the `names` map's shape.
 */
export function trodjr1At(histories: number, statusId: string): Recorded {
  const search = fixture('P1-search-max100.json').body as { issues: { key: string; fields: Record<string, unknown> }[] };
  const issue = search.issues.find((i) => i.key === 'TRODJR-1');
  const values = (fixture('P3-changelog-TRODJR-1.json').body as { values: unknown[] }).values.slice(0, histories);
  return {
    status: 200,
    body: { ...issue, fields: { ...issue?.fields, status: statusShape(statusId), project: { id: '10214', key: 'TRODJR' } }, changelog: { startAt: 0, maxResults: 100, total: values.length, histories: values }, names: { customfield_10888: 'TRODJR Team' } },
  };
}
