# Forge SQL responses (M2-08)

Recorded on **2026-12-13** from the dev site by the throwaway spike `spikes/jira-rest/` (`sqlprobe` op,
development only, then uninstalled), on a scratch table `spike_version (id PK, procedure_id, n, base_n,
UNIQUE (procedure_id, n))`, with `@forge/sql` 4.0.12. Written by `spikes/jira-rest/scripts/write_m208_fixtures.py`.
Each file is what `sql.prepare(q).bindParams(...).execute()` resolved to, or the error it threw.

| File | What it proves |
|---|---|
| `M2-08-guarded-insert-inserted.json` | `INSERT … SELECT ?, ?, COALESCE(MAX(n), 0) + 1, ? FROM … WHERE procedure_id = ? HAVING COALESCE(MAX(n), 0) = ?` **runs on Forge SQL**: `rows.affectedRows: 1` |
| `M2-08-guarded-insert-stale.json` | the same statement with a stale `base_n`: `rows.affectedRows: 0`, no error (ADR-0004 guard) |
| `M2-08-duplicate-key-error.json` | a UNIQUE collision throws `ForgeSQLAPIError` with **`code: "SQL_EXECUTION_ERROR"`** (HTTP 400). The MySQL code is only in **`context.debug.code: "ER_DUP_ENTRY"`** (`errno: 1062`) |
| `M2-08-select-max.json` | `SELECT MAX(n) AS n …` gives `rows: [{ n: 2 }]` |
