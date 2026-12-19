import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FIELD_SEARCH_MAX_IDS, fieldMeta, fieldNamesByIds, optionName } from './fields';
import type { FieldId, IssueId } from '../../domain/ids';
import { JiraError } from './http';
import { optionNames } from './issues';
import { FIELD_SEARCH, replay } from './replay';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

const PATH = '/rest/api/3/issue/createmeta/10300/issuetypes/10206?maxResults=200';
const SELECT = 'com.atlassian.jira.plugin.system.customfieldtypes:select';
// Shape per the Jira REST reference, not a recording (the dev site was in use; the M2 gate checks it live).
const field = (fieldId: string, name: string, custom: string | null, allowedValues: unknown[] = []) => ({ fieldId, key: fieldId, name, schema: custom === null ? { type: 'string', system: fieldId } : { type: 'option', custom }, allowedValues });

describe('fieldMeta: create metadata as the reader (ADR-0031)', () => {
  it('gives field names and option names for custom select and radio fields only, in one call', async () => {
    const body = {
      startAt: 0,
      maxResults: 200,
      total: 4,
      fields: [
        field('priority', 'Priority', null, [{ id: '3', name: 'Medium' }]),
        field('customfield_10901', 'Account type', SELECT, [{ id: '10701', value: 'Enterprise' }, { id: 'x', value: null }]),
        field('customfield_10902', 'Team', 'com.atlassian.jira.plugin.system.customfieldtypes:radiobuttons', [{ id: '10628', value: 'Finance approvals' }]),
        field('customfield_10900', 'Amount', 'com.atlassian.jira.plugin.system.customfieldtypes:float'),
      ],
    };
    const jira = replay((r) => (r.path === PATH ? { status: 200, body } : null));
    const meta = await fieldMeta(jira, '10300', '10206');
    expect(jira.calls).toHaveLength(1);
    expect(Object.fromEntries(meta.names)).toEqual({ priority: 'Priority', customfield_10901: 'Account type', customfield_10902: 'Team', customfield_10900: 'Amount' });
    expect([...meta.options.keys()]).toEqual(['customfield_10901', 'customfield_10902']);
    expect(optionName(meta, '10701')).toBe('Enterprise');
    expect(optionName(meta, '10628')).toBe('Finance approvals');
    expect(optionName(meta, '3')).toBeUndefined();
  });

  it('reads `values` too (the older page shape), and caps long names', async () => {
    const long = 'L'.repeat(300);
    const jira = replay(() => ({ status: 200, body: { values: [field('customfield_1', long, SELECT, [{ id: '1', value: long }])] } }));
    const meta = await fieldMeta(jira, '10300', '10206');
    expect(meta.names.get('customfield_1' as never)).toHaveLength(120);
    expect(optionName(meta, '1')).toHaveLength(120);
  });

  it('a 403 (no Create permission) or a non-object body throws, so callers fall back to IDs', async () => {
    await expect(fieldMeta(replay(() => ({ status: 403, body: { errorMessages: ['No permission'] } })), '10300', '10206')).rejects.toBeInstanceOf(JiraError);
    await expect(fieldMeta(replay(() => ({ status: 200, body: [] })), '10300', '10206')).rejects.toBeInstanceOf(JiraError);
  });
});

describe('fieldNamesByIds: only the named fields (ADR-0020 design response to M3-11, BL-01 7707285373)', () => {
  const f = (...ids: string[]) => ids as FieldId[];
  it('asks field/search for exactly the IDs, once, and names them', async () => {
    const jira = replay(FIELD_SEARCH);
    const names = await fieldNamesByIds(jira, f('customfield_10071', 'customfield_10888', 'customfield_10071'));
    expect(jira.calls.map((c) => c.path)).toEqual(['/rest/api/3/field/search?id=customfield_10071&id=customfield_10888&maxResults=2']);
    expect([...names]).toEqual([
      ['customfield_10071', 'Amount'],
      ['customfield_10888', 'TRODJR Team'],
    ]);
  });

  it('keeps only requested IDs, caps names at 120 characters, and makes no call for none', async () => {
    const extra = { status: 200, body: { isLast: true, values: [{ id: 'customfield_10071', name: 'x'.repeat(300) }, { id: 'customfield_99999', name: 'Not asked for' }] } };
    const names = await fieldNamesByIds(replay(() => extra), f('customfield_10071'));
    expect([...names.keys()]).toEqual(['customfield_10071']);
    expect(names.get('customfield_10071' as FieldId)).toHaveLength(120);
    const none = replay(FIELD_SEARCH);
    expect((await fieldNamesByIds(none, [])).size).toBe(0);
    expect(none.calls).toEqual([]);
  });

  it(`sends at most ${FIELD_SEARCH_MAX_IDS} IDs (one page); a non-page body is a bad_response`, async () => {
    const jira = replay(FIELD_SEARCH);
    await fieldNamesByIds(jira, f(...Array.from({ length: 60 }, (_, i) => `customfield_${10000 + i}`)));
    expect(new URLSearchParams(jira.calls[0]?.path.split('?')[1]).getAll('id')).toHaveLength(FIELD_SEARCH_MAX_IDS);
    await expect(fieldNamesByIds(replay(() => ({ status: 200, body: [] })), f('customfield_10071'))).rejects.toBeInstanceOf(JiraError);
  });
});

/**
 * BL-01 7656612560: the option-name paths replayed against live recordings of the sample's work type
 * (M4-GATE, 2026-12-19, `fixtures/jira/M4-GATE-*.json`), not the REST reference's shape.
 */
describe('option names from live recordings (M4-GATE)', () => {
  const ACCOUNT_TYPE = 'customfield_10975' as FieldId;
  const META = '/rest/api/3/issue/createmeta/10270/issuetypes/10260?maxResults=200';

  it('createmeta names Account type and Team options; the Amount number field and system fields carry none', async () => {
    const jira = replay((r) => (r.path === META ? 'M4-GATE-createmeta-refund-sample.json' : null));
    const meta = await fieldMeta(jira, '10270', '10260');
    expect(jira.calls).toHaveLength(1);
    expect(meta.names.get(ACCOUNT_TYPE)).toBe('Account type');
    expect(meta.names.get('customfield_10974' as FieldId)).toBe('Amount');
    expect([...meta.options.keys()]).toEqual(['customfield_10975', 'customfield_10976']);
    expect(Object.fromEntries(meta.options.get(ACCOUNT_TYPE) ?? [])).toEqual({ '10792': 'Enterprise', '10793': 'Business', '10794': 'Personal' });
    expect(['10795', '10796', '10797', '10798'].map((id) => optionName(meta, id))).toEqual(['Support', 'Finance', 'Finance approvals', 'Legal ops']);
  });

  it('issue/bulkfetch with the Account type field gives the same names for the options the issues carry', async () => {
    const recorded = JSON.parse(readFileSync('fixtures/jira/M4-GATE-issue-bulkfetch-account-type.json', 'utf8')) as { request: { body: { issueIdsOrKeys: IssueId[] } } };
    const ids = recorded.request.body.issueIdsOrKeys;
    const jira = replay((r) => (r.method === 'POST' && r.path === '/rest/api/3/issue/bulkfetch' ? 'M4-GATE-issue-bulkfetch-account-type.json' : null));
    const names = await optionNames(jira, ids, [ACCOUNT_TYPE]);
    expect(jira.calls).toHaveLength(1);
    expect(jira.calls[0]?.body).toMatchObject({ issueIdsOrKeys: ids, fields: [ACCOUNT_TYPE] });
    expect(Object.fromEntries(names.get(ACCOUNT_TYPE) ?? [])).toEqual({ '10792': 'Enterprise', '10793': 'Business', '10794': 'Personal' });
  });
});
