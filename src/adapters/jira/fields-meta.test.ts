import { describe, expect, it, vi } from 'vitest';
import { fieldMeta, optionName } from './fields';
import { JiraError } from './http';
import { replay } from './replay';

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
