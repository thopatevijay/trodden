/** Test-only: sample deps over the fake site and a real SQL engine (SQLite). Not imported by product code. */
import { sqliteDb, type SqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { SampleDeps, SampleJob } from './deps';
import { fakeSite, type FakeSite } from './jira.testkit';

export interface Harness {
  readonly deps: SampleDeps;
  readonly site: FakeSite;
  readonly db: SqliteDb;
  readonly pushes: { body: SampleJob; delay?: number }[];
  /** Issue IDs queued for a conformance check, in order. */
  readonly checks: string[];
  readonly logs: string[];
  clock: number;
}

export function harness(): Harness {
  const site = fakeSite();
  const db = sqliteDb();
  const h = { site, db, pushes: [] as Harness['pushes'], checks: [] as string[], logs: [] as string[], clock: 1_800_000_000_000 } as Harness;
  const deps: SampleDeps = {
    user: site.transport,
    app: site.transport,
    sql: { driver: db.driver },
    push: (body, delay) => {
      h.pushes.push(delay === undefined ? { body } : { body, delay });
      return Promise.resolve();
    },
    check: (issueId) => Promise.resolve(void h.checks.push(issueId)),
    migrate: () => Promise.resolve({ state: 'ready', applied: [] }),
    // Every read of the clock moves it 1 ms, so ordering is stable and deadlines can be forced.
    now: () => h.clock++,
    log: (line) => void h.logs.push(line),
  };
  Object.assign(h, { deps });
  return h;
}
