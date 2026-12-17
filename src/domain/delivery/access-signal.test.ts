import { describe, expect, it } from 'vitest';
import { groupsToCount, RELIST_BACKSTOP_MS, relistDecision, signalReads, signalText, type AccessInputs } from './access-signal';
import type { BrowseScheme } from './principals';

/** The sample's BROWSE grants as recorded (fixtures/jira/M3-06-permissionscheme.json). */
const SAMPLE: BrowseScheme = {
  grants: [{ type: 'applicationRole' }, { type: 'projectRole', parameter: '10003' }, { type: 'projectRole', parameter: '10002' }, { type: 'projectRole', parameter: '10186' }, { type: 'user', parameter: 'acc-01' }],
  issueSecurity: false,
};

const inputs = (over: Partial<AccessInputs> = {}): AccessInputs => ({
  scheme: SAMPLE,
  roles: new Map([['10002', { users: ['acc-01'], groups: [] }], ['10003', { users: ['acc-02', 'acc-03'], groups: [] }], ['10186', { users: [], groups: [] }]]),
  groupTotals: new Map(),
  appRoleCounts: new Map([['jira-software', 16], ['jira-servicedesk', 16]]),
  lead: null,
  ...over,
});

describe('access signal reads (ADR-0034)', () => {
  it('reads the granting roles and the application roles; a user grant needs no read', () => {
    expect(signalReads(SAMPLE)).toEqual({ roles: ['10002', '10003', '10186'], groups: [], appRoles: true, lead: false });
  });

  it('reads groups by ID when Jira gives one, else by name; the lead only with a projectLead grant', () => {
    const s: BrowseScheme = { grants: [{ type: 'group', parameter: 'jira-users', value: 'g-1' }, { type: 'group', parameter: 'legacy' }, { type: 'projectLead' }], issueSecurity: false };
    expect(signalReads(s)).toEqual({ roles: [], groups: ['id:g-1', 'name:legacy'], appRoles: false, lead: true });
  });

  it('reads nothing beyond the scheme when it cannot be mirrored', () => {
    expect(signalReads({ grants: [...SAMPLE.grants, { type: 'anyone' }], issueSecurity: false })).toEqual({ roles: [], groups: [], appRoles: false, lead: false });
    expect(signalReads({ ...SAMPLE, issueSecurity: true }).roles).toEqual([]);
  });

  it('counts the granted groups and the groups that act in a granting role, once each', () => {
    const roles = new Map([['10002', { users: [], groups: ['id:g-2', 'id:g-1'] }]]);
    expect(groupsToCount({ roles: ['10002'], groups: ['id:g-1'], appRoles: false, lead: false }, roles)).toEqual(['id:g-1', 'id:g-2']);
  });
});

describe('access signal text (ADR-0034)', () => {
  it('is the same for the same inputs in any order', () => {
    const shuffled = inputs({ roles: new Map([['10186', { users: [], groups: [] }], ['10003', { users: ['acc-03', 'acc-02'], groups: [] }], ['10002', { users: ['acc-01'], groups: [] }]]) });
    expect(signalText(shuffled)).toBe(signalText(inputs()));
  });

  it.each<[string, Partial<AccessInputs>]>([
    ['a grant added', { scheme: { ...SAMPLE, grants: [...SAMPLE.grants, { type: 'group', parameter: 'x', value: 'g-9' }] } }],
    ['issue security set', { scheme: { ...SAMPLE, issueSecurity: true } }],
    ['a role actor added', { roles: new Map([['10002', { users: ['acc-01'], groups: [] }], ['10003', { users: ['acc-02', 'acc-03'], groups: [] }], ['10186', { users: ['acc-40'], groups: [] }]]) }],
    ['a group member total changed', { groupTotals: new Map([['id:g-1', 12]]) }],
    ['an application role gained a user', { appRoleCounts: new Map([['jira-software', 17], ['jira-servicedesk', 16]]) }],
    ['the lead changed', { lead: 'acc-07' }],
  ])('changes when %s', (_name, over) => {
    expect(signalText(inputs(over))).not.toBe(signalText(inputs()));
  });

  it('is the grants and the issue-security flag only for a scheme that cannot be mirrored', () => {
    const anyone: BrowseScheme = { grants: [{ type: 'anyone' }], issueSecurity: false };
    expect(signalText(inputs({ scheme: anyone }))).toBe('grants|anyone:|sec|0');
  });
});

describe('re-list or skip (ADR-0034)', () => {
  const NOW = Date.UTC(2026, 11, 17, 12);
  it('re-lists without a stored signal, on a changed signal, and when the backstop is due', () => {
    expect(relistDecision(null, 'a', NOW)).toBe('no_signal');
    expect(relistDecision({ sig: 'a', at: NOW - 1000 }, 'b', NOW)).toBe('changed');
    expect(relistDecision({ sig: 'a', at: NOW - RELIST_BACKSTOP_MS }, 'a', NOW)).toBe('backstop');
  });

  it('skips an unchanged signal re-listed less than 24 h ago', () => {
    expect(relistDecision({ sig: 'a', at: NOW - RELIST_BACKSTOP_MS + 1 }, 'a', NOW)).toBe('unchanged');
  });
});
