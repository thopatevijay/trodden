import { describe, expect, it } from 'vitest';
import { AUDIT_KINDS, IDEM_KEY_MAX, agentReadKey, approvalKey, driftDecisionKey, minuteBucket, publicationKey } from './audit';

describe('audit idempotency keys', () => {
  it('are deterministic and kind-prefixed', () => {
    expect(agentReadKey('ver-1', '557058:abc', 29_000_000)).toBe('agent_read:ver-1:557058:abc:29000000');
    expect(agentReadKey('ver-1', '557058:abc', 29_000_000)).toBe(agentReadKey('ver-1', '557058:abc', 29_000_000));
    expect(approvalKey('proc-1', 3)).toBe('approval:proc-1:3');
    expect(driftDecisionKey('alert-9')).toBe('drift_decision:alert-9');
    expect(publicationKey('proc-1', 3)).toBe('publication:proc-1:3');
  });

  it('buckets agent reads per minute', () => {
    expect(minuteBucket(119_999)).toBe(1);
    expect(minuteBucket(120_000)).toBe(2);
    const t = 1_765_000_000_000;
    expect(agentReadKey('v', 'a', minuteBucket(t))).toBe(agentReadKey('v', 'a', minuteBucket(t + 30_000 - (t % 60_000 > 30_000 ? 30_000 : 0))));
  });

  it('refuses keys longer than the idem_key column', () => {
    expect(() => agentReadKey('v'.repeat(64), 'a'.repeat(128), 1)).toThrow(RangeError);
    expect(agentReadKey('v'.repeat(64), '557058:' + 'a'.repeat(36), 29_000_000).length).toBeLessThanOrEqual(IDEM_KEY_MAX);
  });

  it('lists the kinds', () => {
    expect(AUDIT_KINDS).toEqual(['approval', 'drift_decision', 'publication', 'agent_read']);
  });
});
