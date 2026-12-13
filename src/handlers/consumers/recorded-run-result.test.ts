import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK } from '../../adapters/jira/replay';
import { collectCases, resultFor } from './discovery-collect';

/**
 * Writes the recorded TRODJR `run_result` (M0-03 recordings → the real collector → `resultFor`) to
 * `fixtures/runs/`, so pure domain tests (M2-08 version and diff) can import it as JSON. Fails when
 * the committed file drifts from what the pipeline produces; regenerate with TRODDEN_FIXTURE_WRITE=1.
 */
vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const PATH = 'fixtures/runs/TRODJR-run-result.json';

describe('recorded TRODJR run_result fixture', () => {
  it('matches what the pipeline produces from the M0-03 recordings', async () => {
    const fields = (r: { path: string }) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null);
    const cases = await collectCases({ projectId: TRODJR_PROJECT, issueTypeId: TRODJR_TASK }, replay(...TRODJR, fields));
    const json = `${JSON.stringify(resultFor(cases, { id: 'run-trodjr', procedureId: 'proc-trodjr' }), null, 1)}\n`;
    if (process.env.TRODDEN_FIXTURE_WRITE === '1' || !existsSync(PATH)) writeFileSync(PATH, json);
    expect(JSON.parse(readFileSync(PATH, 'utf8'))).toEqual(JSON.parse(json));
  });
});
