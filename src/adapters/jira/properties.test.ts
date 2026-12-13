import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { recorded } from '../../handlers/sample/jira.testkit';
import type { AdminRequest, AdminResponse } from './admin';
import { PROCEDURES_PROPERTY, proceduresValue, writeProcedureTypes } from './properties';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

/** The M2-04 live recording (a single `{recorded, request, status, body}` file). */
const live = (name: string): { status: number; body: unknown } => JSON.parse(readFileSync(join('fixtures/sample-schema', name), 'utf8')) as { status: number; body: unknown };

const PATH = `/rest/api/3/project/10218/properties/${PROCEDURES_PROPERTY}`;

/**
 * A project-property endpoint replayed from M2-04's recordings: a stored property answers in the shape
 * of `M2-04-project-property.json` (`{key, value}`), a missing one with the recorded 404 of
 * `S1.asUser.run1.json`. UNRECORDED: the PUT's own response (Jira documents 200/201 with no body
 * we read); only its status is used.
 */
function site() {
  const shape = live('M2-04-project-property.json');
  const missing = recorded('S1.asUser.run1.json', 'GET', /project\//);
  let stored: unknown;
  const calls: AdminRequest[] = [];
  const t = (r: AdminRequest): Promise<AdminResponse> => {
    calls.push(r);
    if (r.path !== PATH) return Promise.reject(new Error(`no route ${r.method} ${r.path}`));
    if (r.method === 'PUT') {
      stored = structuredClone(r.body);
      return Promise.resolve({ status: 200, body: null, retryAfter: null });
    }
    if (stored === undefined) return Promise.resolve({ status: missing.status, body: missing.body, retryAfter: null });
    return Promise.resolve({ status: shape.status, body: { ...(shape.body as object), key: PROCEDURES_PROPERTY, value: stored }, retryAfter: null });
  };
  return { t, calls, stored: () => stored };
}

describe('the display-condition property (AC 4)', () => {
  it('the replayed shapes are what the recordings hold', () => {
    expect(live('M2-04-project-property.json')).toMatchObject({ status: 200, body: { key: 'trodden.sample' } });
    expect(recorded('S1.asUser.run1.json', 'GET', /project\//).status).toBe(404);
  });

  it('writes { issueTypeIds } once; a second write with the same set is a no-op (no PUT)', async () => {
    const s = site();
    expect(await writeProcedureTypes(s.t, '10218', ['10215'])).toBe('written');
    expect(s.stored()).toEqual({ issueTypeIds: ['10215'] });
    expect(s.calls.map((c) => c.method)).toEqual(['GET', 'PUT']);
    expect(await writeProcedureTypes(s.t, '10218', ['10215'])).toBe('unchanged');
    expect(s.calls.map((c) => c.method)).toEqual(['GET', 'PUT', 'GET']);
  });

  it('the same set in another order, or with duplicates, is still a no-op', async () => {
    const s = site();
    await writeProcedureTypes(s.t, '10218', ['10002', '10215']);
    expect(await writeProcedureTypes(s.t, '10218', ['10215', '10002', '10215'])).toBe('unchanged');
    expect(s.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  it('a changed set is written, including the empty set after the last retirement', async () => {
    const s = site();
    await writeProcedureTypes(s.t, '10218', ['10215']);
    expect(await writeProcedureTypes(s.t, '10218', ['10215', '10002'])).toBe('written');
    expect(s.stored()).toEqual({ issueTypeIds: ['10002', '10215'] });
    expect(await writeProcedureTypes(s.t, '10218', [])).toBe('written');
    expect(s.stored()).toEqual({ issueTypeIds: [] });
  });

  it('keeps only valid issue type IDs, sorted numerically', () => {
    expect(proceduresValue(['10215', 'Bug', '9', '10215', ''])).toEqual({ issueTypeIds: ['9', '10215'] });
  });
});
