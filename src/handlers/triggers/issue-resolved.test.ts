import { describe, expect, it, vi } from 'vitest';
import { messagesFor, onIssueUpdated, resolvedIssueId } from './issue-resolved';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

/**
 * No `avi:jira:updated:issue` payload was recorded in M0 (BL-01): these follow the documented Forge
 * Jira event shape (`issue`, `atlassianId`, `associatedUsers`, `changelog.items[]` with `field`,
 * `fieldId`, `from`/`to` and display strings). The live proof is M3-05 and M3-GATE.
 */
const base = {
  eventType: 'avi:jira:updated:issue',
  atlassianId: 'acc-02',
  associatedUsers: [{ accountId: 'acc-02' }],
  issue: { id: '66483', key: 'TRODJR-60', fields: { summary: 'Refund for order 1182', project: { id: '10214' }, issuetype: { id: '10002' } } },
  context: { cloudId: 'REDACTED-CLOUD-ID', moduleKey: 'trodden-issue-resolved' },
};
const resolved = {
  ...base,
  changelog: {
    id: '243881',
    items: [
      { field: 'resolution', fieldtype: 'jira', fieldId: 'resolution', from: null, fromString: null, to: '10000', toString: 'Done' },
      { field: 'status', fieldtype: 'jira', fieldId: 'status', from: '3', fromString: 'In Progress', to: '10002', toString: 'Done' },
    ],
  },
};
const summaryEdit = { ...base, changelog: { id: '243882', items: [{ field: 'summary', fieldtype: 'jira', fieldId: 'summary', from: null, fromString: 'Refund', to: null, toString: 'Refund for order 1182' }] } };
const reopened = { ...base, changelog: { id: '243883', items: [{ field: 'resolution', fieldtype: 'jira', fieldId: 'resolution', from: '10000', fromString: 'Done', to: null, toString: null }] } };

describe('issue-resolved trigger filter (documented payload shape)', () => {
  it('a resolution change enqueues { issueId } and nothing else', async () => {
    expect(messagesFor(resolved)).toEqual([{ issueId: '66483' }]);
    const pushed: string[][] = [];
    expect(await onIssueUpdated(resolved, { push: (ids) => Promise.resolve(void pushed.push([...ids])) })).toBe(1);
    expect(pushed).toEqual([['66483']]);
  });

  it('a summary edit enqueues nothing, and makes no call', async () => {
    const push = vi.fn(() => Promise.resolve());
    expect(await onIssueUpdated(summaryEdit, { push })).toBe(0);
    expect(push).not.toHaveBeenCalled();
  });

  it('clearing the resolution (a reopen) enqueues nothing; so does a malformed event', () => {
    expect(resolvedIssueId(reopened)).toBeNull();
    expect(resolvedIssueId({})).toBeNull();
    expect(resolvedIssueId({ ...resolved, issue: { id: 'TRODJR-60' } })).toBeNull();
    expect(resolvedIssueId({ ...resolved, changelog: { items: 'nope' } })).toBeNull();
  });

  it('the message carries the ID only: no key, summary, project or account', () => {
    const [m] = messagesFor(resolved);
    expect(Object.keys(m ?? {})).toEqual(['issueId']);
    expect(JSON.stringify(messagesFor(resolved))).not.toMatch(/TRODJR|Refund|acc-|10214/);
  });
});
