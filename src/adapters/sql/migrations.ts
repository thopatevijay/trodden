import { migrationRunner } from '@forge/sql';

/**
 * Forge SQL schema migrations (ADR-0003, ADR-0023), applied in order by `migrationRunner`, which
 * records each applied ID in its own `__migrations` table and skips it next time.
 *
 * APPEND-ONLY: never edit, reorder, rename or remove an entry once it is on `main`. A schema change is
 * a new entry at the end. `__snapshots__/migrations.snap` pins every shipped ID and the SHA-256 of its
 * SQL; `migrations.test.ts` fails if a pinned entry changes. Add the new entry's line in the same commit.
 *
 * Conventions: one `CREATE TABLE IF NOT EXISTS` per step, with its indexes and UNIQUE keys inline.
 * Jira IDs are VARCHAR(32), app IDs VARCHAR(64), Atlassian account IDs VARCHAR(128) (ADR-0024: IDs,
 * never display names; ADR-0026: account IDs only). Times are epoch milliseconds (BIGINT).
 * Forge SQL runs one statement per call: correctness comes from the UNIQUE keys here and guarded
 * `INSERT … SELECT` writes (ADR-0004, ADR-0006). `procedure` and `check` are reserved words, hence
 * `work_procedure` and `conformance_check`.
 */
export interface Migration {
  readonly id: string;
  readonly sql: string;
}

const ddl = (lines: readonly string[]): string => lines.join(' ');

export const MIGRATIONS: readonly Migration[] = [
  {
    id: 'v000_app_meta',
    sql: 'CREATE TABLE IF NOT EXISTS app_meta (k VARCHAR(64) PRIMARY KEY, v VARCHAR(255))',
  },
  {
    // One procedure per project × issue type (ADR-0024).
    id: 'v001_work_procedure',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS work_procedure (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'project_id VARCHAR(32) NOT NULL,',
      'issue_type_id VARCHAR(32) NOT NULL,',
      'owner_account_id VARCHAR(128) NULL,',
      'created_by VARCHAR(128) NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'retired_at BIGINT NULL,',
      'CONSTRAINT uq_work_procedure_project_type UNIQUE (project_id, issue_type_id)',
      ')',
    ]),
  },
  {
    // Discovery runs: state, checkpoint step, timings and token use (ADR-0005, ADR-0015).
    id: 'v002_run',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'procedure_id VARCHAR(64) NOT NULL,',
      "state ENUM('queued','collecting','mining','labelling','drafted','failed') NOT NULL,",
      'step VARCHAR(32) NULL,',
      'created_at BIGINT NOT NULL,',
      'updated_at BIGINT NOT NULL,',
      'collect_ms INT NULL,',
      'mine_ms INT NULL,',
      'label_ms INT NULL,',
      'cases_n INT NULL,',
      'llm_calls INT NOT NULL DEFAULT 0,',
      'tokens_in INT NOT NULL DEFAULT 0,',
      'tokens_out INT NOT NULL DEFAULT 0,',
      'error_code VARCHAR(64) NULL,',
      'error_detail VARCHAR(500) NULL,',
      'started_by VARCHAR(128) NOT NULL,',
      'INDEX idx_run_procedure (procedure_id),',
      'INDEX idx_run_created_at (created_at)',
      ')',
    ]),
  },
  {
    // At most one active run per procedure: the primary key is the lock (ADR-0004).
    id: 'v003_run_active',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run_active (',
      'procedure_id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'run_id VARCHAR(64) NOT NULL,',
      'created_at BIGINT NOT NULL',
      ')',
    ]),
  },
  {
    // Aggregates only: graph, variants, draft steps with evidence keys. Raw events are never stored (ADR-0003).
    id: 'v004_run_result',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run_result (',
      'run_id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'result_json JSON NOT NULL,',
      'created_at BIGINT NOT NULL',
      ')',
    ]),
  },
  {
    // Approved versions, append-only; the row is the approval record. Current = max(n) (ADR-0004).
    id: 'v005_version',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS version (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'n INT NOT NULL,',
      'steps_json JSON NOT NULL,',
      'approved_by VARCHAR(128) NOT NULL,',
      'approved_at BIGINT NOT NULL,',
      'from_cases INT NOT NULL,',
      'run_id VARCHAR(64) NULL,',
      'base_n INT NOT NULL,',
      "twg_status ENUM('pending','done','failed','not_published') NOT NULL DEFAULT 'pending',",
      'twg_reason VARCHAR(500) NULL,',
      'CONSTRAINT uq_version_procedure_n UNIQUE (procedure_id, n),',
      'INDEX idx_version_twg_status (twg_status)',
      ')',
    ]),
  },
  {
    // One conformance check per resolution per version (ADR-0006).
    id: 'v006_conformance_check',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS conformance_check (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'issue_id VARCHAR(32) NOT NULL,',
      'resolved_at BIGINT NOT NULL,',
      'version_n INT NOT NULL,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'verdict VARCHAR(32) NOT NULL,',
      'deviations_json JSON NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_conformance_check_issue_resolution_version UNIQUE (issue_id, resolved_at, version_n),',
      'INDEX idx_conformance_check_procedure_resolved (procedure_id, resolved_at)',
      ')',
    ]),
  },
  {
    // Drift alerts; their state is derived from `resolution` (ADR-0006).
    id: 'v007_drift_alert',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS drift_alert (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'version_n INT NOT NULL,',
      'deviation_key VARCHAR(255) NOT NULL,',
      'window_end BIGINT NOT NULL,',
      'k INT NOT NULL,',
      'window_n INT NOT NULL,',
      'resolution VARCHAR(32) NULL,',
      'resolved_by VARCHAR(128) NULL,',
      'resolved_at BIGINT NULL,',
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_drift_alert_window UNIQUE (procedure_id, version_n, deviation_key, window_end)',
      ')',
    ]),
  },
  {
    // Audit rows keyed by an idempotency key; (kind, created_at) serves the 90-day expiry (ADR-0026).
    id: 'v008_audit',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS audit (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'idem_key VARCHAR(191) NOT NULL,',
      'kind VARCHAR(32) NOT NULL,',
      'procedure_id VARCHAR(64) NULL,',
      'version_n INT NULL,',
      'actor_account_id VARCHAR(128) NOT NULL,',
      'data_json JSON NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_audit_idem_key UNIQUE (idem_key),',
      'INDEX idx_audit_kind_created (kind, created_at)',
      ')',
    ]),
  },
  {
    // Discovery steps keyed by (run_id, step) (ADR-0006): attempts (429 requeues), timings, Jira calls, cases.
    id: 'v009_run_step',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run_step (',
      'id VARCHAR(96) NOT NULL PRIMARY KEY,',
      'run_id VARCHAR(64) NOT NULL,',
      'step VARCHAR(16) NOT NULL,',
      'attempts INT NOT NULL DEFAULT 0,',
      'started_at BIGINT NOT NULL,',
      'finished_at BIGINT NULL,',
      'jira_calls INT NULL,',
      'cases_n INT NULL,',
      'outcome VARCHAR(32) NULL,',
      'INDEX idx_run_step_run (run_id)',
      ')',
    ]),
  },
  {
    // The resolution-date range of a run's cases (M2-07 header). Kept out of run_result, which holds no
    // timestamps; written once per run (PK run_id). Hidden for sample data (ADR-0021).
    id: 'v010_run_range',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run_range (',
      'run_id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'resolved_from BIGINT NOT NULL,',
      'resolved_to BIGINT NOT NULL,',
      'created_at BIGINT NOT NULL',
      ')',
    ]),
  },
  {
    // The sample workspace (ADR-0021, M2-04): one row per sample project. State moves by guarded
    // single-statement UPDATEs (compare-and-set on state), like `run`.
    id: 'v011_sample',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sample (',
      'project_id VARCHAR(32) NOT NULL PRIMARY KEY,',
      'project_key VARCHAR(32) NOT NULL,',
      "state ENUM('schema','seeding','ready','failed','removing','removed') NOT NULL,",
      'seed_index INT NOT NULL DEFAULT 0,',
      'total INT NOT NULL,',
      'ground_truth VARCHAR(128) NOT NULL,',
      'generation INT NOT NULL DEFAULT 1,',
      'schema_json JSON NULL,',
      'error_code VARCHAR(64) NULL,',
      'created_by VARCHAR(128) NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'updated_at BIGINT NOT NULL,',
      'INDEX idx_sample_state (state)',
      ')',
    ]),
  },
  {
    // One claim per seed index: the primary key (`<projectId>:<index>`) is the lock, so an index is
    // never created twice; progress is the steps made, so a resumed run continues the same issue.
    id: 'v012_sample_case',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sample_case (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'project_id VARCHAR(32) NOT NULL,',
      'seed_index INT NOT NULL,',
      'issue_id VARCHAR(32) NULL,',
      'steps_done INT NOT NULL DEFAULT 0,',
      'claimed_gen INT NOT NULL,',
      'claimed_at BIGINT NOT NULL,',
      'done_at BIGINT NULL,',
      'INDEX idx_sample_case_project (project_id)',
      ')',
    ]),
  },
  {
    // Every Jira object the sample created (or the project's own schemes), recorded as soon as it
    // exists. "Remove sample" deletes recorded IDs only, each delete idempotent.
    id: 'v013_sample_object',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sample_object (',
      'id VARCHAR(191) NOT NULL PRIMARY KEY,',
      'project_id VARCHAR(32) NOT NULL,',
      'kind VARCHAR(32) NOT NULL,',
      'object_id VARCHAR(64) NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'removed_at BIGINT NULL,',
      'INDEX idx_sample_object_project (project_id),',
      'INDEX idx_sample_object_kind (kind)',
      ')',
    ]),
  },
  {
    // LLM wording for a run (M2-06, ADR-0008): accepted labels and merge proposals, written once.
    // Kept beside run_result, which is write-once and never changes (steps and counts are mined).
    id: 'v014_run_label',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run_label (',
      'run_id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'labels_json JSON NOT NULL,',
      'created_at BIGINT NOT NULL',
      ')',
    ]),
  },
  {
    // Drift alert decisions (M3-04, ADR-0004): append-only, one per alert (UNIQUE alert_id). An alert is
    // open while it has no resolution row; `drift_alert.resolution` is never updated.
    id: 'v015_drift_alert_resolution',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS drift_alert_resolution (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'alert_id VARCHAR(64) NOT NULL,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'version_n INT NOT NULL,',
      'deviation_key VARCHAR(255) NOT NULL,',
      "resolution ENUM('reconfirmed','revised','exception') NOT NULL,",
      "role ENUM('owner','admin') NOT NULL,",
      'resolved_by VARCHAR(128) NOT NULL,',
      'note VARCHAR(280) NULL,',
      'run_id VARCHAR(64) NULL,',
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_drift_alert_resolution_alert UNIQUE (alert_id),',
      'INDEX idx_drift_alert_resolution_procedure (procedure_id, version_n)',
      ')',
    ]),
  },
  {
    // "Simulate new work" batches (M3-05): the primary key `<projectId>:<batchSeed>` is the UNIQUE
    // (project_id, batch_seed) that allows one batch per seed, so a second click is a no-op. State moves
    // by guarded single-statement UPDATEs, like `sample`.
    id: 'v016_sample_batch',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sample_batch (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'project_id VARCHAR(32) NOT NULL,',
      'batch_seed INT NOT NULL,',
      'size INT NOT NULL,',
      "state ENUM('running','done','failed') NOT NULL,",
      'done_n INT NOT NULL DEFAULT 0,',
      'error_code VARCHAR(64) NULL,',
      'created_by VARCHAR(128) NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'updated_at BIGINT NOT NULL,',
      'INDEX idx_sample_batch_project (project_id)',
      ')',
    ]),
  },
  {
    // SOP revisions (M3-01, ADR-0022, ADR-0026): the pasted text, kept until replaced. Only the latest
    // rev is served; earlier revs are deleted when a new one lands (the one delete path ADR-0026 allows).
    // A rev is assigned by a guarded INSERT … SELECT; UNIQUE (procedure_id, rev) backstops a race.
    id: 'v017_sop',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sop (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'rev INT NOT NULL,',
      'text_body MEDIUMTEXT NOT NULL,',
      'sentences_json JSON NOT NULL,',
      'created_by VARCHAR(128) NOT NULL,',
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_sop_procedure_rev UNIQUE (procedure_id, rev)',
      ')',
    ]),
  },
  {
    // The mapper's proposal per sentence (LLM or fallback), written once: UNIQUE (procedure_id, rev, sentence_idx).
    id: 'v018_sop_mapping',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sop_mapping (',
      'id VARCHAR(128) NOT NULL PRIMARY KEY,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'rev INT NOT NULL,',
      'sentence_idx INT NOT NULL,',
      'mapping_json JSON NOT NULL,',
      "source ENUM('llm','fallback') NOT NULL,",
      'reason VARCHAR(32) NULL,',
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_sop_mapping_sentence UNIQUE (procedure_id, rev, sentence_idx)',
      ')',
    ]),
  },
  {
    // The owner's decisions, one sentence at a time (confirm, reject, manual mapping); append-only, the
    // latest per sentence wins (derived by query). UNIQUE idem_key absorbs a retried call.
    id: 'v019_sop_decision',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS sop_decision (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'idem_key VARCHAR(191) NOT NULL,',
      'procedure_id VARCHAR(64) NOT NULL,',
      'rev INT NOT NULL,',
      'sentence_idx INT NOT NULL,',
      "action ENUM('confirm','reject','manual') NOT NULL,",
      'mapping_json JSON NULL,',
      'decided_by VARCHAR(128) NOT NULL,',
      "role ENUM('owner','admin') NOT NULL,",
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_sop_decision_idem UNIQUE (idem_key),',
      'INDEX idx_sop_decision_procedure_rev (procedure_id, rev)',
      ')',
    ]),
  },
  {
    // Comment suggestions (M3-08, ADR-0026): one write-once row per run beside run_result, like run_label.
    // IDs and offsets only, never comment text. outcome: 'llm' | 'fallback:<reason>'.
    id: 'v020_run_suggestion',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS run_suggestion (',
      'run_id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'suggestions_json JSON NOT NULL,',
      'outcome VARCHAR(48) NOT NULL,',
      'sampled INT NOT NULL,',
      'created_at BIGINT NOT NULL',
      ')',
    ]),
  },
  {
    // The owner's decision per suggestion, one item per call (M3-08); append-only, the latest per item
    // wins. Only an accept stores text: the quote (at most 280 characters) and its source IDs.
    id: 'v021_suggestion_decision',
    sql: ddl([
      'CREATE TABLE IF NOT EXISTS suggestion_decision (',
      'id VARCHAR(64) NOT NULL PRIMARY KEY,',
      'idem_key VARCHAR(191) NOT NULL,',
      'run_id VARCHAR(64) NOT NULL,',
      'item_idx INT NOT NULL,',
      "action ENUM('accept','reject','undo') NOT NULL,",
      'quote VARCHAR(280) NULL,',
      'sources_json JSON NULL,',
      'decided_by VARCHAR(128) NOT NULL,',
      "role ENUM('owner','admin') NOT NULL,",
      'created_at BIGINT NOT NULL,',
      'CONSTRAINT uq_suggestion_decision_idem UNIQUE (idem_key),',
      'INDEX idx_suggestion_decision_run (run_id)',
      ')',
    ]),
  },
];

/** The subset of `MigrationRunner` this module uses; lets tests pass a fake. */
export interface Runner {
  enqueue(name: string, statement: string): unknown;
  run(): Promise<string[]>;
}

/** Enqueues every migration (the runner ignores an ID it already holds) and runs the pending ones. */
export async function runMigrations(runner: Runner = migrationRunner): Promise<string[]> {
  for (const m of MIGRATIONS) runner.enqueue(m.id, m.sql);
  return runner.run();
}
