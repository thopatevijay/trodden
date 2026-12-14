import { describe, expect, it } from 'vitest';
import { AUDIT_KINDS, IDEM_KEY_MAX, agentReadKey, approvalKey, driftDecisionKey, minuteBucket, ownerKey, publicationKey, retireKey, secondBucket } from './audit';

describe('audit idempotency keys', () => {
  it('are deterministic and kind-prefixed', () => {
    expect(agentReadKey('action', '557058:abc', '10042', 1_765_000_000)).toBe('read:action:557058:abc:10042:1765000000');
    expect(agentReadKey('mcp', '557058:abc', 'proc-1', 1)).toBe(agentReadKey('mcp', '557058:abc', 'proc-1', 1));
    expect(approvalKey('proc-1', 3)).toBe('approval:proc-1:3');
    expect(driftDecisionKey('alert-9')).toBe('drift_decision:alert-9');
    expect(publicationKey('proc-1', 3)).toBe('publication:proc-1:3');
  });

  it('buckets owner events per minute and agent reads per second', () => {
    expect(minuteBucket(119_999)).toBe(1);
    expect(minuteBucket(120_000)).toBe(2);
    expect(secondBucket(1_765_000_000_999)).toBe(1_765_000_000);
    expect(agentReadKey('action', 'a', '1', secondBucket(1_765_000_000_000))).toBe(agentReadKey('action', 'a', '1', secondBucket(1_765_000_000_999)));
    expect(agentReadKey('action', 'a', '1', secondBucket(1_765_000_000_999))).not.toBe(agentReadKey('action', 'a', '1', secondBucket(1_765_000_001_000)));
  });

  it('refuses keys longer than the idem_key column', () => {
    expect(() => agentReadKey('skill_md', 'a'.repeat(128), 'p'.repeat(64), 1)).toThrow(RangeError);
    expect(agentReadKey('skill_md', '557058:' + 'a'.repeat(36), 'p'.repeat(64), 1_765_000_000).length).toBeLessThanOrEqual(IDEM_KEY_MAX);
  });

  it('lists the kinds', () => {
    expect(AUDIT_KINDS).toEqual(['approval', 'drift_decision', 'publication', 'agent_read', 'owner', 'retire', 'sop_decision', 'suggestion_decision']);
  });

  it('owner and retire keys (M2-08)', () => {
    expect(ownerKey('proc-1', 'acc-07', 29_000_000)).toBe('owner:proc-1:acc-07:29000000');
    expect(retireKey('proc-1', 29_000_000)).toBe('retire:proc-1:29000000');
  });
});
