import { describe, expect, it } from 'vitest';
import { contextIds } from './context';

const context = { accountId: '557058:abc', extension: { project: { id: '10000' }, issue: { id: '20001' }, issueType: { id: '10002' } } };

describe('contextIds', () => {
  it('reads the IDs from req.context', () => {
    expect(contextIds({ context })).toEqual({ accountId: '557058:abc', projectId: '10000', issueId: '20001', issueTypeId: '10002' });
  });

  it('ignores IDs carried in the payload: the context values win', () => {
    const req = { context, payload: { projectId: '99999', issueId: '88888', accountId: 'attacker', issueTypeId: '77777' } };
    expect(contextIds(req)).toEqual({ accountId: '557058:abc', projectId: '10000', issueId: '20001', issueTypeId: '10002' });
  });

  it('a payload ID never fills a missing context ID', () => {
    const req = { context: { accountId: '557058:abc', extension: {} }, payload: { projectId: '99999', issueId: '88888' } };
    expect(contextIds(req)).toEqual({ accountId: '557058:abc' });
  });

  it('treats a malformed ID (a key or a name) as absent', () => {
    expect(contextIds({ context: { accountId: 'Jane Doe', extension: { project: { id: 'REF' }, issue: { id: 'REF-12' } } } })).toEqual({ accountId: null });
    expect(contextIds({})).toEqual({ accountId: null });
  });

  it('reads the work type of a jira:issuePanel context from issue.typeId', () => {
    const panel = { accountId: '557058:abc', extension: { type: 'jira:issuePanel', project: { id: '10000' }, issue: { id: '20001', key: 'REF-1', typeId: '10002' } } };
    expect(contextIds({ context: panel, payload: { issueTypeId: '77777' } })).toEqual({ accountId: '557058:abc', projectId: '10000', issueId: '20001', issueTypeId: '10002' });
  });
});
