import { describe, expect, it, vi } from 'vitest';
import { replay } from '../../adapters/jira/replay';
import type { KeyValueStore } from '../../adapters/kvs/store';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { FieldId } from '../../domain/ids';
import type { ResolverRequest } from '../context';
import { NOT_FOUND, type Permissions } from '../guard';
import { teamFieldResolvers } from './teamField';

vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls')) }) }, route: () => '', assumeTrustedRoute: (p: string) => p }));

/**
 * ADR-0033 on the recorded field list of the dev site (P8-fields.json, 341 fields): `customfield_10888`
 * is "TRODJR Team" (single select), `customfield_10148` "Kudos Type" (radio buttons), `customfield_10393`
 * "Teams" (multi-checkboxes), `customfield_10188` a multi-user picker, `labels` the system labels.
 */
const PROJECT = '10214';
const OWNER = '712020:owner';
const ADMIN = '712020:admin';
const STRANGER = '712020:stranger';
const RETIRED_OWNER = '712020:retired';
const KEY = `settings:project:${PROJECT}:teamField`;

function setup(sampleField: FieldId | null = null) {
  const t = sqliteDb();
  t.db.prepare("INSERT INTO work_procedure VALUES ('proc-1',?,'10002',?,?,0,NULL)").run(PROJECT, OWNER, OWNER);
  t.db.prepare("INSERT INTO work_procedure VALUES ('proc-2',?,'10003',?,?,0,5)").run(PROJECT, RETIRED_OWNER, RETIRED_OWNER);
  t.db.prepare("INSERT INTO work_procedure VALUES ('proc-9','99999','10002',?,?,0,NULL)").run(STRANGER, STRANGER);
  const data = new Map<string, unknown>();
  const store: KeyValueStore = { get: <T>(k: string) => Promise.resolve(data.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void data.set(k, v)) };
  const jira = replay((r) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null));
  const browseAsked: string[][] = [];
  const perms = (browse: boolean, admins: string[], who: string): Permissions => ({
    canBrowse: (ids) => (browseAsked.push([...ids]), Promise.resolve(new Set(browse ? ids : []))),
    isProjectAdmin: () => Promise.resolve(admins.includes(who)),
    isSiteAdmin: () => Promise.resolve(false),
  });
  const make = (who: string, opts: { browse?: boolean; admins?: string[] } = {}) =>
    teamFieldResolvers({ perms: () => perms(opts.browse ?? true, opts.admins ?? [ADMIN], who), store, client: { driver: t.driver }, userJira: () => jira, sampleField: () => Promise.resolve(sampleField) });
  const req = (who: string, payload: unknown = {}, projectId = PROJECT): ResolverRequest => ({ payload, context: { accountId: who, extension: { project: { id: projectId } } } });
  return { data, make, req, jira, browseAsked };
}

describe('teamField.get (ADR-0033)', () => {
  it('unset on a real project: no field, source none; no Jira call', async () => {
    const { make, req, jira } = setup();
    expect(await make(STRANGER)['teamField.get'](req(STRANGER))).toEqual({ ok: true, fieldId: null, source: 'none', defaultFieldId: null, canChange: false });
    expect(jira.calls).toHaveLength(0);
  });

  it("the sample keeps its schema default with zero configuration", async () => {
    const { make, req } = setup('customfield_10885' as FieldId);
    expect(await make(ADMIN)['teamField.get'](req(ADMIN))).toEqual({ ok: true, fieldId: 'customfield_10885', source: 'sample', defaultFieldId: 'customfield_10885', canChange: true });
  });

  it('a set field wins over the sample default', async () => {
    const { make, req, data } = setup('customfield_10885' as FieldId);
    data.set(KEY, { fieldId: 'customfield_10888' });
    expect(await make(OWNER)['teamField.get'](req(OWNER))).toEqual({ ok: true, fieldId: 'customfield_10888', source: 'setting', defaultFieldId: 'customfield_10885', canChange: true });
  });

  it('a stored value that is not a field ID reads as no setting', async () => {
    const { make, req, data } = setup();
    data.set(KEY, { fieldId: 'TRODJR Team' });
    expect(await make(OWNER)['teamField.get'](req(OWNER))).toMatchObject({ fieldId: null, source: 'none' });
  });
});

describe('teamField.options (ADR-0033): owner path only', () => {
  it('lists only single-select and radio custom fields, as the user, sorted by name', async () => {
    const { make, req, jira } = setup();
    const r = (await make(ADMIN)['teamField.options'](req(ADMIN))) as { ok: true; fields: { id: string; name: string }[] };
    expect(r.ok).toBe(true);
    const ids = r.fields.map((f) => f.id);
    expect(ids).toContain('customfield_10888');
    expect(ids).toContain('customfield_10148');
    for (const refused of ['customfield_10393', 'customfield_10188', 'labels', 'customfield_10036', 'customfield_10031']) expect(ids).not.toContain(refused);
    expect(r.fields.find((f) => f.id === 'customfield_10888')?.name).toBe('TRODJR Team');
    expect(r.fields.map((f) => f.name)).toEqual([...r.fields.map((f) => f.name)].sort((a, b) => a.localeCompare(b, 'en')));
    expect(jira.calls.map((c) => c.path)).toEqual(['/rest/api/3/field']);
  });

  it('a non-owner non-admin gets not_found and no field list is read', async () => {
    const { make, req, jira } = setup();
    expect(await make(STRANGER)['teamField.options'](req(STRANGER))).toBe(NOT_FOUND);
    expect(await make(RETIRED_OWNER)['teamField.options'](req(RETIRED_OWNER))).toBe(NOT_FOUND);
    expect(jira.calls).toHaveLength(0);
  });
});

describe('teamField.set (ADR-0033)', () => {
  it('a project admin and the procedure owner can set it; it stores the field ID only', async () => {
    const { make, req, data } = setup();
    expect(await make(ADMIN)['teamField.set'](req(ADMIN, { fieldId: 'customfield_10888' }))).toEqual({ ok: true, fieldId: 'customfield_10888', source: 'setting', defaultFieldId: null, canChange: true });
    expect(data.get(KEY)).toEqual({ fieldId: 'customfield_10888' });
    expect(await make(OWNER)['teamField.set'](req(OWNER, { fieldId: 'customfield_10148' }))).toMatchObject({ ok: true, fieldId: 'customfield_10148' });
    expect(JSON.stringify([...data.values()])).not.toMatch(/TRODJR Team|Kudos/);
  });

  it('null clears it, back to the sample default (or none)', async () => {
    const { make, req, data } = setup('customfield_10885' as FieldId);
    data.set(KEY, { fieldId: 'customfield_10888' });
    expect(await make(ADMIN)['teamField.set'](req(ADMIN, { fieldId: null }))).toEqual({ ok: true, fieldId: 'customfield_10885', source: 'sample', defaultFieldId: 'customfield_10885', canChange: true });
    expect(data.get(KEY)).toEqual({ fieldId: null });
  });

  it('a non-admin, a retired owner, and an owner from another project cannot set it; nothing changes', async () => {
    const { make, req, data, jira } = setup();
    for (const who of [STRANGER, RETIRED_OWNER]) expect(await make(who)['teamField.set'](req(who, { fieldId: 'customfield_10888' }))).toBe(NOT_FOUND);
    // STRANGER owns proc-9 in project 99999; that gives nothing in 10214, and a payload projectId is ignored.
    expect(await make(STRANGER)['teamField.set'](req(STRANGER, { fieldId: 'customfield_10888', projectId: '99999', accountId: OWNER }))).toBe(NOT_FOUND);
    expect(data.size).toBe(0);
    expect(jira.calls).toHaveLength(0);
  });

  it('refuses a field of another type, a missing field and a malformed value', async () => {
    const { make, req, data } = setup();
    for (const fieldId of ['customfield_10393', 'customfield_10188', 'labels', 'customfield_10036', 'customfield_10031', 'assignee', 'customfield_99999999']) {
      expect(await make(ADMIN)['teamField.set'](req(ADMIN, { fieldId }))).toEqual({ ok: false, error: 'bad_request', reason: 'bad_field_type' });
    }
    for (const fieldId of ['TRODJR Team', 42, true, undefined, '']) {
      expect(await make(ADMIN)['teamField.set'](req(ADMIN, { fieldId }))).toEqual({ ok: false, error: 'bad_request', reason: 'bad_setting' });
    }
    expect(data.size).toBe(0);
  });
});

describe('BROWSE is checked as the user on every team-field resolver', () => {
  it('without BROWSE on the context project: not_found, no KVS write and no Jira call', async () => {
    const { make, req, data, jira, browseAsked } = setup();
    const r = make(ADMIN, { browse: false });
    expect(await r['teamField.get'](req(ADMIN))).toBe(NOT_FOUND);
    expect(await r['teamField.options'](req(ADMIN))).toBe(NOT_FOUND);
    expect(await r['teamField.set'](req(ADMIN, { fieldId: 'customfield_10888' }))).toBe(NOT_FOUND);
    expect(browseAsked).toEqual([[PROJECT], [PROJECT], [PROJECT]]);
    expect(data.size).toBe(0);
    expect(jira.calls).toHaveLength(0);
  });

  it('without a project in the context: not_found', async () => {
    const { make } = setup();
    expect(await make(ADMIN)['teamField.get']({ payload: {}, context: { accountId: ADMIN } })).toBe(NOT_FOUND);
  });
});
