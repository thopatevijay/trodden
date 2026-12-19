import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// @forge/sql only exists inside the Forge runtime: replace its runner with a fake that behaves like
// the real one (dedupes enqueued names, skips names already recorded, returns the applied names).
const fake = vi.hoisted(() => {
  const state = { enqueued: [] as { name: string; sql: string }[], recorded: new Set<string>(), runs: 0, failRuns: 0 };
  const runner = {
    enqueue(name: string, sql: string) {
      if (!state.enqueued.some((m) => m.name === name)) state.enqueued.push({ name, sql });
      return runner;
    },
    run(): Promise<string[]> {
      state.runs += 1;
      if (state.failRuns > 0) {
        state.failRuns -= 1;
        return Promise.reject(new Error('MigrationExecutionError'));
      }
      const todo = state.enqueued.filter((m) => !state.recorded.has(m.name)).map((m) => m.name);
      todo.forEach((n) => state.recorded.add(n));
      return Promise.resolve(todo);
    },
  };
  return { state, runner };
});
vi.mock('@forge/sql', () => ({ migrationRunner: fake.runner, sql: {} }));

const { MIGRATIONS, runMigrations } = await import('./migrations');
const { DEFAULT_WAIT_MS, RETRY_WAIT_MAX_MS, RETRY_WAIT_MIN_MS, RUN_ATTEMPTS, RUN_BUDGET_MS, ensureMigrated, resetMigrateForTests, retryWaitMs } = await import('./migrate');
const { handler } = await import('../../handlers/lifecycle');

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const ALL = MIGRATIONS.map((m) => m.id);

beforeEach(() => {
  fake.state.enqueued = [];
  fake.state.recorded = new Set();
  fake.state.runs = 0;
  fake.state.failRuns = 0;
  resetMigrateForTests();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------
// A small parser for the DDL conventions in migrations.ts: one CREATE TABLE per step, constraints inline.

interface Table {
  readonly name: string;
  readonly columns: string[];
  readonly primaryKey: string[];
  readonly unique: string[][];
  readonly indexes: string[][];
  /** Every identifier the statement declares: table, columns, constraint and index names. */
  readonly identifiers: string[];
}

/** Splits on commas that are not inside parentheses or quotes. */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (const ch of body) {
    if (ch === "'") quoted = !quoted;
    if (!quoted && ch === '(') depth++;
    if (!quoted && ch === ')') depth--;
    if (!quoted && depth === 0 && ch === ',') {
      parts.push(current.trim());
      current = '';
    } else current += ch;
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

const cols = (list: string): string[] => list.split(',').map((c) => c.trim());

function parse(sql: string): Table {
  const m = /^CREATE TABLE IF NOT EXISTS (\w+) \((.*)\)$/s.exec(sql);
  if (m === null) throw new Error(`not a guarded CREATE TABLE: ${sql.slice(0, 60)}`);
  const [, name, body] = m as unknown as [string, string, string];
  const t: Table = { name, columns: [], primaryKey: [], unique: [], indexes: [], identifiers: [name] };
  for (const part of splitTopLevel(body)) {
    const unique = /^CONSTRAINT (\w+) UNIQUE \(([^)]+)\)$/.exec(part);
    const index = /^INDEX (\w+) \(([^)]+)\)$/.exec(part);
    if (unique !== null) {
      t.unique.push(cols(unique[2] as string));
      t.identifiers.push(unique[1] as string);
    } else if (index !== null) {
      t.indexes.push(cols(index[2] as string));
      t.identifiers.push(index[1] as string);
    } else {
      const column = (/^(\w+) /.exec(part) as RegExpExecArray)[1] as string;
      t.columns.push(column);
      t.identifiers.push(column);
      if (/ PRIMARY KEY\b/.test(part)) t.primaryKey.push(column);
    }
  }
  return t;
}

const tables = MIGRATIONS.map((m) => parse(m.sql));
const table = (name: string): Table => {
  const t = tables.find((x) => x.name === name);
  if (t === undefined) throw new Error(`no table ${name}`);
  return t;
};

/** The schema the ticket specifies (M1-01 Scope), column for column. */
const EXPECTED: Readonly<Record<string, { columns: string[]; primaryKey: string; unique: string[][]; indexes: string[][] }>> = {
  app_meta: { columns: ['k', 'v'], primaryKey: 'k', unique: [], indexes: [] },
  work_procedure: {
    columns: ['id', 'project_id', 'issue_type_id', 'owner_account_id', 'created_by', 'created_at', 'retired_at'],
    primaryKey: 'id',
    unique: [['project_id', 'issue_type_id']],
    indexes: [],
  },
  run: {
    columns: ['id', 'procedure_id', 'state', 'step', 'created_at', 'updated_at', 'collect_ms', 'mine_ms', 'label_ms', 'cases_n', 'llm_calls', 'tokens_in', 'tokens_out', 'error_code', 'error_detail', 'started_by'],
    primaryKey: 'id',
    unique: [],
    indexes: [['procedure_id'], ['created_at']],
  },
  run_active: { columns: ['procedure_id', 'run_id', 'created_at'], primaryKey: 'procedure_id', unique: [], indexes: [] },
  run_result: { columns: ['run_id', 'result_json', 'created_at'], primaryKey: 'run_id', unique: [], indexes: [] },
  version: {
    columns: ['id', 'procedure_id', 'n', 'steps_json', 'approved_by', 'approved_at', 'from_cases', 'run_id', 'base_n', 'twg_status', 'twg_reason'],
    primaryKey: 'id',
    unique: [['procedure_id', 'n']],
    indexes: [['twg_status']],
  },
  conformance_check: {
    columns: ['id', 'issue_id', 'resolved_at', 'version_n', 'procedure_id', 'verdict', 'deviations_json', 'created_at'],
    primaryKey: 'id',
    unique: [['issue_id', 'resolved_at', 'version_n']],
    indexes: [['procedure_id', 'resolved_at']],
  },
  drift_alert: {
    columns: ['id', 'procedure_id', 'version_n', 'deviation_key', 'window_end', 'k', 'window_n', 'resolution', 'resolved_by', 'resolved_at', 'created_at'],
    primaryKey: 'id',
    unique: [['procedure_id', 'version_n', 'deviation_key', 'window_end']],
    indexes: [],
  },
  audit: {
    columns: ['id', 'idem_key', 'kind', 'procedure_id', 'version_n', 'actor_account_id', 'data_json', 'created_at'],
    primaryKey: 'id',
    unique: [['idem_key']],
    indexes: [['kind', 'created_at']],
  },
  run_step: {
    columns: ['id', 'run_id', 'step', 'attempts', 'started_at', 'finished_at', 'jira_calls', 'cases_n', 'outcome'],
    primaryKey: 'id',
    unique: [],
    indexes: [['run_id']],
  },
  run_range: { columns: ['run_id', 'resolved_from', 'resolved_to', 'created_at'], primaryKey: 'run_id', unique: [], indexes: [] },
  sample: {
    columns: ['project_id', 'project_key', 'state', 'seed_index', 'total', 'ground_truth', 'generation', 'schema_json', 'error_code', 'created_by', 'created_at', 'updated_at'],
    primaryKey: 'project_id',
    unique: [],
    indexes: [['state']],
  },
  sample_case: {
    columns: ['id', 'project_id', 'seed_index', 'issue_id', 'steps_done', 'claimed_gen', 'claimed_at', 'done_at'],
    primaryKey: 'id',
    unique: [],
    indexes: [['project_id']],
  },
  sample_object: {
    columns: ['id', 'project_id', 'kind', 'object_id', 'created_at', 'removed_at'],
    primaryKey: 'id',
    unique: [],
    indexes: [['project_id'], ['kind']],
  },  run_label: { columns: ['run_id', 'labels_json', 'created_at'], primaryKey: 'run_id', unique: [], indexes: [] },
  drift_alert_resolution: {
    columns: ['id', 'alert_id', 'procedure_id', 'version_n', 'deviation_key', 'resolution', 'role', 'resolved_by', 'note', 'run_id', 'created_at'],
    primaryKey: 'id',
    unique: [['alert_id']],
    indexes: [['procedure_id', 'version_n']],
  },
  sample_batch: {
    columns: ['id', 'project_id', 'batch_seed', 'size', 'state', 'done_n', 'error_code', 'created_by', 'created_at', 'updated_at'],
    primaryKey: 'id',
    unique: [],
    indexes: [['project_id']],
  },
  sop: {
    columns: ['id', 'procedure_id', 'rev', 'text_body', 'sentences_json', 'created_by', 'created_at'],
    primaryKey: 'id',
    unique: [['procedure_id', 'rev']],
    indexes: [],
  },
  sop_mapping: {
    columns: ['id', 'procedure_id', 'rev', 'sentence_idx', 'mapping_json', 'source', 'reason', 'created_at'],
    primaryKey: 'id',
    unique: [['procedure_id', 'rev', 'sentence_idx']],
    indexes: [],
  },
  sop_decision: {
    columns: ['id', 'idem_key', 'procedure_id', 'rev', 'sentence_idx', 'action', 'mapping_json', 'decided_by', 'role', 'created_at'],
    primaryKey: 'id',
    unique: [['idem_key']],
    indexes: [['procedure_id', 'rev']],
  },
  run_suggestion: {
    columns: ['run_id', 'suggestions_json', 'outcome', 'sampled', 'created_at'],
    primaryKey: 'run_id',
    unique: [],
    indexes: [],
  },
  suggestion_decision: {
    columns: ['id', 'idem_key', 'run_id', 'item_idx', 'action', 'quote', 'sources_json', 'decided_by', 'role', 'created_at'],
    primaryKey: 'id',
    unique: [['idem_key']],
    indexes: [['run_id']],
  },
};

const RESERVED = ['procedure', 'check', 'order', 'key', 'index', 'group'];

describe('schema', () => {
  it('every step is one IF NOT EXISTS-guarded CREATE TABLE', () => {
    for (const m of MIGRATIONS) {
      expect(m.sql.startsWith('CREATE TABLE IF NOT EXISTS ')).toBe(true);
      expect(m.sql.includes(';')).toBe(false);
    }
  });

  it('creates exactly the specified tables, columns, primary keys, UNIQUE keys and indexes', () => {
    expect(tables.map((t) => t.name)).toEqual(Object.keys(EXPECTED));
    for (const [name, want] of Object.entries(EXPECTED)) {
      const t = table(name);
      expect(t.columns, name).toEqual(want.columns);
      expect(t.primaryKey, name).toEqual([want.primaryKey]);
      expect(t.unique, name).toEqual(want.unique);
      expect(t.indexes, name).toEqual(want.indexes);
    }
  });

  it('every table has exactly one primary key', () => {
    for (const t of tables) expect(t.primaryKey, t.name).toHaveLength(1);
  });

  it('uses no MySQL reserved word as a table, column, constraint or index name', () => {
    for (const t of tables) for (const id of t.identifiers) expect(RESERVED, `${t.name}.${id}`).not.toContain(id.toLowerCase());
    expect(tables.map((t) => t.name)).toContain('work_procedure');
    expect(tables.map((t) => t.name)).toContain('conformance_check');
  });

  it('stores IDs, never emails or display names (ADR-0024, ADR-0026)', () => {
    for (const t of tables) for (const c of t.columns) expect(c, `${t.name}.${c}`).not.toMatch(/email|_name$|^name$/);
    expect(MIGRATIONS.map((m) => m.sql).join(' ')).toMatch(/project_id VARCHAR\(32\)/);
  });

  it('keeps run.state and version.twg_status to their specified values', () => {
    const sql = MIGRATIONS.map((m) => m.sql).join(' ');
    expect(sql).toContain("state ENUM('queued','collecting','mining','labelling','drafted','failed') NOT NULL");
    expect(sql).toContain("twg_status ENUM('pending','done','failed','not_published') NOT NULL DEFAULT 'pending'");
    expect(sql).toContain('error_detail VARCHAR(500) NULL');
  });
});

describe('migration list', () => {
  const snapshot = readFileSync(join(__dirname, '__snapshots__', 'migrations.snap'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '' && !l.startsWith('#'))
    .map((l) => {
      const [id, hash] = l.split(' ');
      return { id: id as string, sha256: hash as string };
    });

  it('has unique names in ascending vNNN order', () => {
    expect(new Set(ALL).size).toBe(ALL.length);
    ALL.forEach((id, i) => expect(id).toMatch(new RegExp(`^v${String(i).padStart(3, '0')}_[a-z0-9_]+$`)));
  });

  it('is append-only: the first N names, and their SQL, match the committed snapshot', () => {
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(snapshot.length);
    snapshot.forEach((s, i) => {
      expect(MIGRATIONS[i]?.id).toBe(s.id);
      expect(sha256(MIGRATIONS[i]?.sql ?? ''), s.id).toBe(s.sha256);
    });
  });

  it('pins every migration (a new step adds its snapshot line in the same commit)', () => {
    expect(snapshot.map((s) => s.id)).toEqual(ALL);
  });
});

describe('runMigrations', () => {
  it('enqueues the list in order and returns what the runner applied', async () => {
    expect(await runMigrations()).toEqual(ALL);
    expect(fake.state.enqueued.map((m) => m.name)).toEqual(ALL);
  });

  it('applies nothing the second time (idempotent upgrade)', async () => {
    await runMigrations();
    expect(await runMigrations()).toEqual([]);
  });
});

describe('ensureMigrated', () => {
  it('calls migrationRunner.run() at most once per invocation, however many callers ask', async () => {
    const results = await Promise.all([ensureMigrated(), ensureMigrated(), ensureMigrated()]);
    await ensureMigrated();
    expect(fake.state.runs).toBe(1);
    expect(results[0]).toEqual({ state: 'ready', applied: ALL });
    expect(await ensureMigrated()).toEqual({ state: 'ready', applied: ALL });
  });

  it('uses an injected runner', async () => {
    const run = vi.fn(() => Promise.resolve(['v000_app_meta']));
    const runner = { enqueue: vi.fn(), run };
    expect(await ensureMigrated({ runner })).toEqual({ state: 'ready', applied: ['v000_app_meta'] });
    await ensureMigrated({ runner });
    expect(run).toHaveBeenCalledTimes(1);
    expect(runner.enqueue).toHaveBeenCalledTimes(MIGRATIONS.length);
  });

  it('answers pending while the run is still going, then ready, without a second run', async () => {
    let finish: (ids: string[]) => void = () => undefined;
    const run = vi.fn(() => new Promise<string[]>((resolve) => (finish = resolve)));
    const runner = { enqueue: vi.fn(), run };
    expect(await ensureMigrated({ runner, waitMs: 5 })).toEqual({ state: 'pending' });
    finish(['v001_work_procedure']);
    expect(await ensureMigrated({ runner, waitMs: 5 })).toEqual({ state: 'ready', applied: ['v001_work_procedure'] });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retries a rejected run once inline and settles ready, without waiting for the 30 s window (M4-10)', async () => {
    fake.state.failRuns = 1;
    expect(await ensureMigrated({ retryWaitMs: 0 })).toEqual({ state: 'ready', applied: ALL });
    expect(fake.state.runs).toBe(2);
    expect(await ensureMigrated({ retryWaitMs: 0 })).toEqual({ state: 'ready', applied: ALL });
    expect(fake.state.runs).toBe(2);
  });

  it('keeps retrying with backoff until a run succeeds: three failures, then ready (M4-GATE #51)', async () => {
    fake.state.failRuns = 3;
    expect(await ensureMigrated({ retryWaitMs: 0 })).toEqual({ state: 'ready', applied: ALL });
    expect(fake.state.runs).toBe(4);
  });

  it('returns error without throwing when every attempt fails, keeps it for retryAfterMs, then retries', async () => {
    let clock = 1_000;
    const now = () => clock;
    fake.state.failRuns = RUN_ATTEMPTS;
    expect(await ensureMigrated({ now, retryWaitMs: 0 })).toEqual({ state: 'error', error: 'Error: MigrationExecutionError' });
    expect(fake.state.runs).toBe(RUN_ATTEMPTS);
    clock += 29_000;
    expect((await ensureMigrated({ now, retryWaitMs: 0 })).state).toBe('error');
    expect(fake.state.runs).toBe(RUN_ATTEMPTS);
    clock += 1_000;
    expect(await ensureMigrated({ now, retryWaitMs: 0 })).toEqual({ state: 'ready', applied: ALL });
    expect(fake.state.runs).toBe(RUN_ATTEMPTS + 1);
  });

  it('starts no attempt after the budget: a run failing past it settles error with the attempts it made', async () => {
    let clock = 0;
    const run = vi.fn(() => {
      clock += 6_000;
      return Promise.reject(new Error('race'));
    });
    const state = await ensureMigrated({ runner: { enqueue: vi.fn(), run }, now: () => clock, retryWaitMs: 0 });
    expect(state.state).toBe('error');
    // Attempts start at 0, 6 and 12 s; the third ends at 18 s, past the 15 s budget.
    expect(run).toHaveBeenCalledTimes(3);
    expect(RUN_BUDGET_MS).toBe(15_000);
  });
});

describe('the retry backoff is bounded (ADR-0023 amendments 2026-12-17 and 2026-12-19)', () => {
  /** A resolver's 25 s limit (ADR-0005), and the slowest full migration run measured live (3 to 7 s, M3-GATE). */
  const RESOLVER_BUDGET_MS = 25_000;
  const SLOWEST_RUN_MS = 7_000;

  it('the first retry jitters within [500 ms, 1.5 s] whatever the random source returns', () => {
    expect(RETRY_WAIT_MIN_MS).toBe(500);
    expect(retryWaitMs(() => 0)).toBe(500);
    expect(retryWaitMs(() => 1)).toBe(1_500);
    expect(retryWaitMs(() => 7)).toBe(1_500);
    expect(retryWaitMs(() => -1)).toBe(500);
    expect(retryWaitMs(() => Number.NaN)).toBe(1_500);
    for (let i = 0; i < 200; i++) {
      const w = retryWaitMs();
      expect(w).toBeGreaterThanOrEqual(500);
      expect(w).toBeLessThanOrEqual(1_500);
    }
  });

  it('later retries double the range, and no wait exceeds RETRY_WAIT_MAX_MS (4 s)', () => {
    expect(RETRY_WAIT_MAX_MS).toBe(4_000);
    expect([1, 2, 3, 4, 20].map((n) => [retryWaitMs(() => 0, n), retryWaitMs(() => 1, n)])).toEqual([
      [500, 1_500],
      [1_000, 3_000],
      [2_000, 4_000],
      [4_000, 4_000],
      [4_000, 4_000],
    ]);
  });

  it('the worst case (the last attempt starts at the budget and is the slowest run) fits a resolver budget', () => {
    expect(RUN_BUDGET_MS + SLOWEST_RUN_MS).toBeLessThan(RESOLVER_BUDGET_MS);
    expect(DEFAULT_WAIT_MS).toBeLessThan(RESOLVER_BUDGET_MS);
  });

  it('a caller answers pending while the run backs off, and a later call gets ready without a click', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      fake.state.failRuns = 3;
      const first = ensureMigrated({ installation: 'ari:install/backoff', waitMs: 1_500 });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(await first).toEqual({ state: 'pending' });
      // Waits of 1, 2 and 3 s at this jitter: the fourth attempt succeeds at about 6 s.
      await vi.advanceTimersByTimeAsync(6_000);
      expect(await ensureMigrated({ installation: 'ari:install/backoff', waitMs: 1_500 })).toEqual({ state: 'ready', applied: ALL });
      expect(fake.state.runs).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries after at most RETRY_WAIT_MAX_MS, and a caller never waits past its waitMs', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(Math, 'random').mockReturnValue(0.999_999);
      fake.state.failRuns = 1;
      const result = ensureMigrated({ installation: 'ari:install/bound' });
      await vi.advanceTimersByTimeAsync(RETRY_WAIT_MAX_MS);
      expect(await result).toEqual({ state: 'ready', applied: ALL });
      expect(fake.state.runs).toBe(2);

      // A retry that never settles: the caller still answers `pending` at its waitMs.
      const hang = { enqueue: vi.fn(), run: vi.fn().mockRejectedValueOnce(new Error('race')).mockReturnValueOnce(new Promise<string[]>(() => undefined)) };
      const pending = ensureMigrated({ installation: 'ari:install/hang', runner: hang, waitMs: DEFAULT_WAIT_MS });
      await vi.advanceTimersByTimeAsync(DEFAULT_WAIT_MS);
      expect(await pending).toEqual({ state: 'pending' });
      expect(hang.run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ensureMigrated across installations (BL-01, M2-04: a warm container outlived a reinstall)', () => {
  /** One database per installation: a runner whose recorded set is its own. */
  const dbRunner = () => {
    const recorded = new Set<string>();
    let enqueued: string[] = [];
    const run = vi.fn(() => {
      const todo = enqueued.filter((n) => !recorded.has(n));
      todo.forEach((n) => recorded.add(n));
      return Promise.resolve(todo);
    });
    return { run, enqueue: (n: string) => void (enqueued = enqueued.includes(n) ? enqueued : [...enqueued, n]) };
  };

  it('runs the runner again for a new installation in the same module instance', async () => {
    const before = dbRunner();
    expect(await ensureMigrated({ installation: 'ari:install/old', runner: before })).toEqual({ state: 'ready', applied: ALL });
    // Reinstall: a new installation with an empty database lands on the same warm container.
    const after = dbRunner();
    expect(await ensureMigrated({ installation: 'ari:install/new', runner: after })).toEqual({ state: 'ready', applied: ALL });
    expect(after.run).toHaveBeenCalledTimes(1);
    // Each installation keeps its own memo.
    await ensureMigrated({ installation: 'ari:install/old', runner: before });
    expect(before.run).toHaveBeenCalledTimes(1);
  });

  it('fresh (the lifecycle trigger) runs the runner again instead of answering from the memo', async () => {
    const r = dbRunner();
    await ensureMigrated({ installation: 'ari:install/a', runner: r });
    expect(await ensureMigrated({ installation: 'ari:install/a', runner: r, fresh: true })).toEqual({ state: 'ready', applied: [] });
    expect(r.run).toHaveBeenCalledTimes(2);
  });

  it('the lifecycle handler runs the runner even after a resolver already settled the memo', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await ensureMigrated();
    await handler({ eventType: 'avi:forge:installed:app' });
    expect(fake.state.runs).toBe(2);
  });
});

describe('ensureMigrated logging (BL-01, M1-GATE: the lazy path logged nothing)', () => {
  const lines = () => {
    const out: Record<string, unknown>[] = [];
    return { out, sink: (l: string) => out.push(JSON.parse(l) as Record<string, unknown>) };
  };

  it('logs one migrations_run line, from the caller that started the run, naming it', async () => {
    const { out, sink } = lines();
    await Promise.all([ensureMigrated({ source: 'projectPage', sink }), ensureMigrated({ source: 'adminHealth', sink })]);
    await ensureMigrated({ source: 'sample', sink });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ level: 'info', event: 'migrations_run', state: 'ready', applied: ALL, trigger: 'projectPage', component: 'migrationRunner' });
    expect(typeof out[0]?.['ms']).toBe('number');
  });

  it('a run that succeeds on the inline retry logs one warn line, state=retried, with the first code, and no error', async () => {
    const { out, sink } = lines();
    fake.state.failRuns = 1;
    expect(await ensureMigrated({ source: 'sample', sink, retryWaitMs: 0 })).toEqual({ state: 'ready', applied: ALL });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ level: 'warn', event: 'migrations_run', state: 'retried', code: 'Error', applied: ALL, trigger: 'sample', component: 'migrationRunner' });
    expect(out.some((l) => l['level'] === 'error')).toBe(false);
  });

  it('a run that needed three retries logs one warn line with attempt=4, and no error', async () => {
    const { out, sink } = lines();
    fake.state.failRuns = 3;
    expect(await ensureMigrated({ source: 'twg.status', sink, retryWaitMs: 0 })).toEqual({ state: 'ready', applied: ALL });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ level: 'warn', event: 'migrations_run', state: 'retried', code: 'Error', attempt: 4, trigger: 'twg.status' });
  });

  it('logs an exhausted loop once at error level with its source, and the next run after retryAfterMs logs again', async () => {
    const { out, sink } = lines();
    let clock = 0;
    fake.state.failRuns = RUN_ATTEMPTS;
    await ensureMigrated({ source: 'discovery-collect', sink, now: () => clock, retryWaitMs: 0 });
    await ensureMigrated({ source: 'discovery-collect', sink, now: () => clock, retryWaitMs: 0 });
    clock += 30_000;
    await ensureMigrated({ source: 'discovery-label', sink, now: () => clock, retryWaitMs: 0 });
    expect(out).toMatchObject([
      { level: 'error', event: 'migrations_run', state: 'error', code: 'Error', attempt: RUN_ATTEMPTS, trigger: 'discovery-collect', component: 'migrationRunner' },
      { level: 'info', event: 'migrations_run', state: 'ready', applied: ALL, trigger: 'discovery-label', component: 'migrationRunner' },
    ]);
  });
});

describe('lifecycle handler', () => {
  it('logs one migrations JSON line with the state and applied IDs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await handler({ eventType: 'avi:forge:installed:app', app: { version: '2.0.0' } });
    // The run it started logs migrations_run first, then the trigger's own migrations line.
    expect(log).toHaveBeenCalledTimes(2);
    const [run, line] = log.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(run).toMatchObject({ event: 'migrations_run', state: 'ready', applied: ALL, trigger: 'avi:forge:installed:app', component: 'migrationRunner' });
    expect(line).toMatchObject({ event: 'migrations', state: 'ready', applied: ALL, trigger: 'avi:forge:installed:app', version: '2.0.0', component: 'migrationRunner' });
    // The gate's Validation Gate greps the raw lines (owner decision, #31): both must match.
    expect(log.mock.calls.every((c) => String(c[0]).includes('migrationRunner'))).toBe(true);
    expect(typeof line?.['ms']).toBe('number');
  });

  it('logs applied: [] when everything is already migrated', async () => {
    ALL.forEach((id) => fake.state.recorded.add(id));
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await handler({ eventType: 'avi:forge:upgraded:app' });
    expect(JSON.parse(String(log.mock.calls[1]?.[0]))).toMatchObject({ event: 'migrations', state: 'ready', applied: [] });
  });

  it('logs migrations_failed and rethrows when every attempt fails', async () => {
    fake.state.failRuns = RUN_ATTEMPTS;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    try {
      const done = expect(handler({})).rejects.toThrow('migrations failed');
      await vi.advanceTimersByTimeAsync(RUN_BUDGET_MS);
      await done;
    } finally {
      vi.useRealTimers();
    }
    expect(JSON.parse(String(err.mock.calls[0]?.[0]))).toMatchObject({ event: 'migrations_run', state: 'error', trigger: 'unknown' });
    expect(JSON.parse(String(err.mock.calls[1]?.[0]))).toMatchObject({ event: 'migrations_failed', trigger: 'unknown', component: 'migrationRunner' });
  });
});
