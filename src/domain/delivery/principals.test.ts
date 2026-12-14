import { describe, expect, it } from 'vitest';
import schemeRecording from '../../../fixtures/sample-schema/BL01-admin-role-before.json';
import usersRecording from '../../../fixtures/jira/M3-06-user-permission-search.json';
import { audienceText, humanAccounts, mapPrincipals, schemeReason, UNPUBLISHABLE_REASONS, USER_CAP, type BrowseScheme, type BrowseUser, type Holder, type UnpublishableReason } from './principals';

/** The recorded Default Permission Scheme of the sample project (dev site, BL-01 fix, 2026-12-14). */
const call = schemeRecording.calls.find((c) => c.path.includes('/permissionscheme'));
const permissions = (call?.body as { permissions: { permission: string; holder: Holder }[] }).permissions;
const RECORDED: BrowseScheme = { grants: permissions.filter((p) => p.permission === 'BROWSE_PROJECTS').map((p) => p.holder), issueSecurity: false };
/** The recorded user objects (M2-08), as `user/permission/search` returns them: 8 humans, 2 apps. */
const USERS = usersRecording.body as BrowseUser[];

describe('principals on the recorded permission scheme (ADR-0025 amended: USER principals)', () => {
  it('reads the recorded BROWSE grants: an application role, three project roles and one user', () => {
    expect(RECORDED.grants.map((h) => h.type).sort()).toEqual(['applicationRole', 'projectRole', 'projectRole', 'projectRole', 'user']);
  });

  it('maps project roles, the application role and a user grant to one USER principal per human account', () => {
    const a = mapPrincipals(RECORDED, USERS);
    const humans = USERS.filter((u) => u.accountType === 'atlassian').map((u) => u.accountId).sort();
    expect(humans).toHaveLength(8);
    expect(a).toEqual({ principals: humans.map((atlassianAccountId) => ({ type: 'USER', atlassianAccountId })) });
  });

  it('maps group grants too (a group holder added to the recorded scheme)', () => {
    const withGroup: BrowseScheme = { ...RECORDED, grants: [...RECORDED.grants, { type: 'group', parameter: 'group-in-01' }] };
    expect('principals' in mapPrincipals(withGroup, USERS)).toBe(true);
  });

  it('drops app accounts, inactive accounts and duplicates, and sorts', () => {
    const users: BrowseUser[] = [
      { accountId: 'b', accountType: 'atlassian', active: true },
      { accountId: 'a', accountType: 'atlassian', active: true },
      { accountId: 'a', accountType: 'atlassian', active: true },
      { accountId: 'x', accountType: 'app', active: true },
      { accountId: 'c', accountType: 'customer', active: true },
      { accountId: 'd', accountType: 'atlassian', active: false },
    ];
    expect(humanAccounts(users)).toEqual(['a', 'b']);
  });

  it('never uses EVERYONE, ATLASSIAN_WORKSPACE or GROUP principals', () => {
    const a = mapPrincipals(RECORDED, USERS);
    if (!('principals' in a)) throw new Error('expected principals');
    expect(new Set(a.principals.map((p) => p.type))).toEqual(new Set(['USER']));
  });
});

describe('each unpublishable reason (the recorded scheme plus one grant)', () => {
  const plus = (h: Holder, issueSecurity = false): BrowseScheme => ({ grants: [...RECORDED.grants, h], issueSecurity });
  const cases: [UnpublishableReason, BrowseScheme, readonly BrowseUser[]][] = [
    ['anyone', plus({ type: 'anyone' }), USERS],
    ['issue_security', { ...RECORDED, issueSecurity: true }, USERS],
    ['role_on_issue', plus({ type: 'reporter' }), USERS],
    ['unknown_holder', plus({ type: 'sd.customer.portal.only' }), USERS],
    ['too_many_users', RECORDED, Array.from({ length: USER_CAP + 1 }, (_, i) => ({ accountId: `acc-${i}`, accountType: 'atlassian', active: true }))],
  ];
  it('covers every reason in the enum', () => {
    expect(cases.map(([r]) => r)).toEqual([...UNPUBLISHABLE_REASONS]);
  });
  it.each(cases)('%s', (reason, scheme, users) => {
    expect(mapPrincipals(scheme, users)).toEqual({ unpublishable: reason });
  });
  it.each([['assignee'], ['userCustomField'], ['groupCustomField'], ['reporterWithCreatePermission']])('%s is role_on_issue', (type) => {
    expect(schemeReason(plus({ type }))).toBe('role_on_issue');
  });
  it('anyone wins over the other reasons; the user list is not needed', () => {
    expect(mapPrincipals({ grants: [{ type: 'reporter' }, { type: 'anyone' }], issueSecurity: true }, null)).toEqual({ unpublishable: 'anyone' });
  });
  it('grants that resolve to no human account are unknown_holder (fail closed, never an empty document)', () => {
    expect(mapPrincipals(RECORDED, USERS.filter((u) => u.accountType === 'app'))).toEqual({ unpublishable: 'unknown_holder' });
  });
  it(`exactly ${USER_CAP} accounts still publish`, () => {
    const users = Array.from({ length: USER_CAP }, (_, i) => ({ accountId: `acc-${i}`, accountType: 'atlassian', active: true }));
    expect('principals' in mapPrincipals(RECORDED, users)).toBe(true);
  });
});

describe('audienceText (the sweep fingerprint)', () => {
  it('is equal for the same access in any order, and changes when a user is added', () => {
    const a = audienceText(RECORDED, mapPrincipals(RECORDED, USERS));
    expect(audienceText(RECORDED, mapPrincipals(RECORDED, [...USERS].reverse()))).toBe(a);
    const more = [...USERS, { accountId: 'acc-new', accountType: 'atlassian', active: true }];
    expect(audienceText(RECORDED, mapPrincipals(RECORDED, more))).not.toBe(a);
  });
  it('for an unpublishable scheme, covers the reason and the grants', () => {
    const s: BrowseScheme = { grants: [...RECORDED.grants, { type: 'anyone' }], issueSecurity: false };
    expect(audienceText(s, mapPrincipals(s, null))).toBe('unpublishable|anyone|anyone:,applicationRole:,projectRole:10002,projectRole:10003,projectRole:10186,user:acc-14|0');
  });
});
