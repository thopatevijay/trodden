import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowed, consoleSink, log, logLine, withRunLog } from './index';

const parse = (line: string) => JSON.parse(line) as Record<string, unknown>;

afterEach(() => vi.restoreAllMocks());

describe('logger', () => {
  it('drops every field that is not on the allow-list', () => {
    const lines: string[] = [];
    log('info', 'collect_done', { runId: 'run-1', ms: 12, summary: 'secret text', email: 'a@b.c' }, (l) => lines.push(l));
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? '';
    expect(line).not.toContain('secret text');
    expect(line).not.toContain('a@b.c');
    expect(Object.keys(parse(line)).sort()).toEqual(['event', 'level', 'ms', 'runId', 'ts']);
  });

  it('drops allowed fields whose value has the wrong shape (prose, NaN, objects)', () => {
    expect(allowed({ code: 'Refund over policy limit', ms: Number.NaN, runId: { body: 'x' }, step: 'collect', applied: ['v001_x', 'has space'] })).toEqual({ step: 'collect' });
  });

  it('keeps the suggest step counts (M3-08 live: they were dropped) but never comment text under those keys', () => {
    expect(allowed({ suggestions: 1, sampled: 50, comments: 14 })).toEqual({ suggestions: 1, sampled: 50, comments: 14 });
    expect(allowed({ comments: 'Customer is a VIP. step: refund immediately', suggestions: ['Review prior refunds'] })).toEqual({});
  });

  it('keeps the Teamwork Graph publication fields (M3-06 live: they were dropped), never prose', () => {
    const fields = { versionId: '2f0c1b9e-7d1a-4c55-9a51-3c9b8f2e1a10', status: 'not_published:not_connected', action: 'CREATED', versions: 3, relisted: 1, versionN: 1 };
    expect(allowed(fields)).toEqual(fields);
    expect(allowed({ status: 'Refund over policy limit (v1)', versionId: { id: 'x' } })).toEqual({});
  });

  it('keeps a failed sample step\'s path template, error keys, status ID and missing permissions (v1.0.4), never an ID in a path or prose', () => {
    const fields = { jiraPath: '/rest/api/3/issue/{id}/transitions', errorKeys: ['customfield_10877'], statusId: '10304', missing: ['transition', 'comment'] };
    expect(allowed(fields)).toEqual(fields);
    expect(allowed({ jiraPath: '/rest/api/3/issue/66400/transitions' })).toEqual({});
    expect(allowed({ jiraPath: '/rest/api/3/issue/TROD-1' })).toEqual({});
    expect(allowed({ jiraPath: 'Field cannot be set' })).toEqual({});
    expect(allowed({ errorKeys: ["Field 'customfield_10877' cannot be set"] })).toEqual({});
  });

  it('never writes account IDs, tokens or request bodies, which are not on the list', () => {
    const line = logLine('warn', 'x', { accountId: '557058:abc', token: 'eyJhbGci', body: '{"a":1}', authorization: 'Bearer z' });
    expect(Object.keys(parse(line)).sort()).toEqual(['event', 'level', 'ts']);
  });

  it('writes { ts, level, event } with an ISO timestamp, and refuses a prose event name', () => {
    expect(parse(logLine('error', 'run_failed', { code: 'jira_error' }, () => 0))).toEqual({ ts: '1970-01-01T00:00:00.000Z', level: 'error', event: 'run_failed', code: 'jira_error' });
    expect(parse(logLine('info', 'two words'))).toMatchObject({ event: 'invalid_event' });
  });

  it('withRunLog binds runId to every line, and a field cannot override it', () => {
    const lines: string[] = [];
    const rlog = withRunLog('run-7', (l) => lines.push(l), { procedureId: 'proc-1' });
    rlog.info('a');
    rlog.warn('b', { runId: 'spoofed', step: 'mine' });
    rlog.error('c', { code: 'internal' });
    expect(lines.map(parse).map((l) => [l['level'], l['runId'], l['procedureId']])).toEqual([
      ['info', 'run-7', 'proc-1'],
      ['warn', 'run-7', 'proc-1'],
      ['error', 'run-7', 'proc-1'],
    ]);
  });

  it('the console sink writes at the line level', () => {
    const info = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    consoleSink(logLine('info', 'a'));
    consoleSink(logLine('warn', 'b'));
    consoleSink(logLine('error', 'c'));
    consoleSink('not json');
    expect([info.mock.calls.length, warn.mock.calls.length, error.mock.calls.length]).toEqual([2, 1, 1]);
  });
});
