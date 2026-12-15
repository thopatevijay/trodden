import { describe, expect, it } from 'vitest';
import { decodeStatus, encodeStatus, statusLabel, viewOf, type TwgStatus } from './status';

const ALL: TwgStatus[] = [
  { kind: 'pending' },
  { kind: 'done', key: 'key-done-1' },
  { kind: 'not_connected' },
  { kind: 'unpublishable', reason: 'issue_security', key: 'key-unpub-1' },
  { kind: 'failed', code: 'twg_503' },
  { kind: 'retired' },
];

describe('twg status: the (twg_status, twg_reason) pair (ADR-0025 amended)', () => {
  it.each(ALL.map((s) => [statusLabel(s), s] as const))('%s round-trips', (_label, s) => {
    const c = encodeStatus(s);
    expect(['pending', 'done', 'failed', 'not_published']).toContain(c.status);
    expect(decodeStatus(c.status, c.reason)).toEqual(s);
  });
  it('uses the ticket words', () => {
    expect(ALL.map(statusLabel)).toEqual(['pending', 'done', 'not_connected', 'unpublishable:issue_security', 'failed', 'retired']);
  });
  it('reads anything unrecognised as pending, so it is retried', () => {
    expect(decodeStatus('not_published', 'unpublishable:made_up:x')).toEqual({ kind: 'pending' });
    expect(decodeStatus('weird', null)).toEqual({ kind: 'pending' });
  });
  it('the view carries no fingerprint or error code', () => {
    expect(viewOf({ kind: 'failed', code: 'twg_503' })).toEqual({ status: 'failed' });
    expect(viewOf({ kind: 'unpublishable', reason: 'anyone', key: 'k' })).toEqual({ status: 'unpublishable', reason: 'anyone' });
  });
});
