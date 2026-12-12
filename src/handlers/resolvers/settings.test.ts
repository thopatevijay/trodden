import { describe, expect, it, vi } from 'vitest';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { KeyValueStore } from '../../adapters/kvs/store';
import type { ProjectId } from '../../domain/ids';
import { NOT_FOUND, type Permissions } from '../guard';
import type { ResolverRequest } from '../context';
import { settingsResolvers } from './settings';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls')) }) }, route: () => '' }));

const OWNER = '712020:owner';
const ADMIN = '712020:admin';
const STRANGER = '712020:stranger';

function setup() {
  const t = sqliteDb();
  t.db.prepare("INSERT INTO work_procedure VALUES ('proc-1','10214','10002',?,?,0,NULL)").run(OWNER, OWNER);
  t.db.prepare("INSERT INTO work_procedure VALUES ('proc-9','99999','10002',?,?,0,NULL)").run(STRANGER, STRANGER);
  const data = new Map<string, unknown>();
  const store: KeyValueStore = { get: <T>(k: string) => Promise.resolve(data.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void data.set(k, v)) };
  const perms = (browse: boolean, admins: string[], who: string): Permissions => ({
    canBrowse: (ids) => Promise.resolve(new Set(browse ? ids : [])),
    isProjectAdmin: () => Promise.resolve(admins.includes(who)),
    isSiteAdmin: () => Promise.resolve(false),
  });
  const make = (who: string, opts: { browse?: boolean; admins?: string[] } = {}) =>
    settingsResolvers({ perms: () => perms(opts.browse ?? true, opts.admins ?? [ADMIN], who), store, client: { driver: t.driver } });
  const req = (who: string, payload: unknown, projectId = '10214'): ResolverRequest => ({ payload, context: { accountId: who, extension: { project: { id: projectId as ProjectId } } } });
  return { data, make, req };
}

describe('settings.getShowNames / settings.setShowNames (ADR-0026, ADR-0011)', () => {
  it('is off by default', async () => {
    const { make, req } = setup();
    expect(await make(STRANGER)['settings.getShowNames'](req(STRANGER, { procedureId: 'proc-1' }))).toEqual({ ok: true, showNames: false });
  });

  it('lets the owner and a project admin turn it on and off', async () => {
    const { make, req, data } = setup();
    expect(await make(OWNER)['settings.setShowNames'](req(OWNER, { procedureId: 'proc-1', showNames: true }))).toEqual({ ok: true, showNames: true });
    expect(data.get('settings:procedure:proc-1')).toEqual({ showNames: true });
    expect(await make(ADMIN)['settings.setShowNames'](req(ADMIN, { procedureId: 'proc-1', showNames: false }))).toEqual({ ok: true, showNames: false });
    expect(await make(STRANGER)['settings.getShowNames'](req(STRANGER, { procedureId: 'proc-1' }))).toEqual({ ok: true, showNames: false });
  });

  it('refuses a non-owner non-admin with the same not_found, and changes nothing', async () => {
    const { make, req, data } = setup();
    expect(await make(STRANGER)['settings.setShowNames'](req(STRANGER, { procedureId: 'proc-1', showNames: true }))).toBe(NOT_FOUND);
    expect(data.size).toBe(0);
  });

  it('ignores payload IDs: a spoofed accountId, projectId or owner does not help', async () => {
    const { make, req, data } = setup();
    const spoof = { procedureId: 'proc-1', showNames: true, accountId: OWNER, ownerAccountId: STRANGER, projectId: '10214' };
    expect(await make(STRANGER)['settings.setShowNames'](req(STRANGER, spoof))).toBe(NOT_FOUND);
    // A procedure from another project cannot be selected from this project's context.
    expect(await make(STRANGER, { admins: [STRANGER] })['settings.setShowNames'](req(STRANGER, { procedureId: 'proc-9', showNames: true }))).toBe(NOT_FOUND);
    expect(data.size).toBe(0);
  });

  it('answers not_found without browse, for an unknown procedure, and rejects a non-boolean value', async () => {
    const { make, req } = setup();
    expect(await make(OWNER, { browse: false })['settings.setShowNames'](req(OWNER, { procedureId: 'proc-1', showNames: true }))).toBe(NOT_FOUND);
    expect(await make(OWNER)['settings.getShowNames'](req(OWNER, { procedureId: 'nope' }))).toBe(NOT_FOUND);
    expect(await make(OWNER)['settings.setShowNames'](req(OWNER, { procedureId: 'proc-1', showNames: 'yes' }))).toEqual({ ok: false, error: 'bad_request' });
  });
});
