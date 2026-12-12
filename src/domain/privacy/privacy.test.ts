import { describe, expect, it } from 'vitest';
import { AUDIT_KINDS } from '../audit';
import { DAY_MS, DEFAULT_DISPLAY_SETTINGS, ERASED_ACCOUNT, RETENTION_DAYS, displayActor, isExpired, retentionCutoff, type Actor } from './index';

const owner: Actor = { accountId: 'acc-owner', role: 'owner', name: 'Dana Example' };

describe('displayActor (ADR-0026)', () => {
  it('shows the role by default, never the name', () => {
    expect(displayActor(owner, DEFAULT_DISPLAY_SETTINGS)).toEqual({ kind: 'role', role: 'owner' });
    expect(JSON.stringify(displayActor(owner, { showNames: false }))).not.toContain('Dana');
  });

  it('shows the team instead of the role when one is set and names are off', () => {
    expect(displayActor({ ...owner, team: 'Finance ops' }, { showNames: false })).toEqual({ kind: 'team', team: 'Finance ops' });
  });

  it('shows the name only when showNames is on and a name was resolved', () => {
    expect(displayActor(owner, { showNames: true })).toEqual({ kind: 'name', name: 'Dana Example' });
    expect(displayActor({ ...owner, name: '  ' }, { showNames: true })).toEqual({ kind: 'role', role: 'owner' });
    expect(displayActor({ accountId: 'acc-x', role: 'admin', name: null }, { showNames: true })).toEqual({ kind: 'role', role: 'admin' });
  });

  it('says "you" to the viewer, and never resolves an erased account', () => {
    expect(displayActor(owner, { showNames: false }, 'acc-owner')).toEqual({ kind: 'you' });
    expect(displayActor({ accountId: ERASED_ACCOUNT, role: 'owner', name: 'Ghost' }, { showNames: true })).toEqual({ kind: 'erased' });
  });
});

describe('retention (ADR-0026)', () => {
  const now = Date.UTC(2026, 11, 12);
  it('cuts off at 90 days', () => {
    expect(RETENTION_DAYS).toBe(90);
    expect(retentionCutoff(now)).toBe(now - 90 * DAY_MS);
  });

  it('expires only agent_read rows older than 90 days', () => {
    const old = now - 91 * DAY_MS;
    const recent = now - 89 * DAY_MS;
    expect(isExpired({ kind: 'agent_read', createdAt: old }, now)).toBe(true);
    expect(isExpired({ kind: 'agent_read', createdAt: recent }, now)).toBe(false);
    expect(isExpired({ kind: 'agent_read', createdAt: retentionCutoff(now) }, now)).toBe(false);
    for (const kind of AUDIT_KINDS.filter((k) => k !== 'agent_read')) expect(isExpired({ kind, createdAt: old }, now)).toBe(false);
  });
});
