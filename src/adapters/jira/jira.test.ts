import { describe, expect, it, vi } from 'vitest';
import type { IssueTypeId, ProjectId } from '../../domain/ids';
import { parseStatusId } from '../../domain/ids';
import { changeRecords, fetchStatusHistories } from './changelog';
import { JiraError, jiraJson } from './http';
import { projectWorkTypes, statusNames } from './issueTypes';
import { fixture, replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK } from './replay';
import { resolvedJql, searchResolved } from './search';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

const P = TRODJR_PROJECT as ProjectId;
const T = TRODJR_TASK as IssueTypeId;

describe('search/jql (replaying P1)', () => {
  it('reads the 60 resolved TRODJR tasks with IDs and resolution times', async () => {
    const jira = replay(...TRODJR);
    const issues = await searchResolved(jira, P, T);
    expect(issues).toHaveLength(60);
    expect(issues.every((i) => /^\d+$/.test(i.issueId) && i.statusId !== null && Number.isFinite(i.resolvedAt))).toBe(true);
    expect(jira.calls[0]).toMatchObject({ method: 'POST', path: '/rest/api/3/search/jql', body: { jql: resolvedJql(P, T), maxResults: 100 } });
    expect(resolvedJql(P, T)).toBe('project = 10214 AND issuetype = 10002 AND resolution IS NOT EMPTY ORDER BY resolutiondate DESC');
  });

  it('follows nextPageToken across recorded pages (50 + 10)', async () => {
    const jira = replay((req) => {
      const token = (req.body as { nextPageToken?: string }).nextPageToken;
      return token === undefined ? 'P1-search-max50-page1.json' : token === 'npt-01' ? 'P1-search-max50-page2.json' : null;
    });
    const issues = await searchResolved(jira, P, T);
    expect(jira.calls).toHaveLength(2);
    expect(issues).toHaveLength(60);
  });

  it('stops at the item cap, and a token that never ends cannot loop forever', async () => {
    const page = fixture('P1-search-max50-page1.json');
    const endless = replay(() => page);
    expect(await searchResolved(endless, P, T, 60)).toHaveLength(60);
    expect(endless.calls.length).toBeLessThanOrEqual(2);
    const useless = replay(() => fixture('P1-search-site-cap.json'));
    await searchResolved(useless, P, T, 100);
    expect(useless.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('changelog/bulkfetch (replaying P2)', () => {
  it('maps every status change to a change record with status IDs, never names', async () => {
    const jira = replay(...TRODJR);
    const issues = await searchResolved(jira, P, T);
    const histories = await fetchStatusHistories(jira, issues.map((i) => i.issueId));
    expect(histories.size).toBe(60);
    const records = issues.flatMap((i) => changeRecords(i, histories.get(i.issueId) ?? []));
    expect(records.length).toBe(342 + 60);
    for (const r of records) {
      expect(r.fieldId).toBe('status');
      expect(parseStatusId(r.toId)).not.toBeNull();
    }
    expect(JSON.stringify(records)).not.toMatch(/In Progress|Done|Backlog/);
  });

  it('adds one synthetic creation-time record for the initial status', async () => {
    const jira = replay(...TRODJR);
    const [issue] = await searchResolved(jira, P, T);
    if (issue === undefined) throw new Error('no issue');
    const hs = (await fetchStatusHistories(jira, [issue.issueId])).get(issue.issueId) ?? [];
    const synthetic = changeRecords(issue, hs).filter((r) => r.changeId === '0');
    const oldest = [...hs].sort((a, b) => a.at - b.at)[0];
    expect(synthetic).toEqual([{ at: (oldest?.at ?? 0) - 1, fieldId: 'status', toId: oldest?.from, changeId: '0' }]);
  });

  it('follows nextPageToken across the four recorded 100-history pages', async () => {
    // Recorded cursors: page 1 → npt-03 → page 2 → npt-04 → page 3 → npt-05 → page 4 (no token).
    const pages: Record<string, string> = { '': 'P2-bulkfetch-status-max100-page1.json', 'npt-03': 'P2-bulkfetch-status-max100-page2.json', 'npt-04': 'P2-bulkfetch-status-max100-page3.json', 'npt-05': 'P2-bulkfetch-status-max100-page4.json' };
    const jira = replay((req) => pages[(req.body as { nextPageToken?: string }).nextPageToken ?? ''] ?? null);
    const histories = await fetchStatusHistories(jira, ['1']);
    expect(jira.calls).toHaveLength(4);
    expect([...histories.values()].reduce((n, h) => n + h.length, 0)).toBe(342);
  });
});

describe('project issue types and status names (replaying P7, M1-03)', () => {
  it('lists the project’s work types without sub-tasks, names capped', async () => {
    const types = await projectWorkTypes(replay(...TRODJR), P);
    expect(types.map((t) => t.id)).toContain('10002');
    expect(types.find((t) => t.id === '10002')?.name).toBe('Task');
    expect(types.every((t) => t.name.length <= 120)).toBe(true);
  });

  it('resolves status IDs to names at read time, as the viewer (replaying M1-03-project-statuses)', async () => {
    const jira = replay(...TRODJR);
    const names = await statusNames(jira, P);
    expect(Object.fromEntries(names)).toEqual({ '10032': 'Backlog', '10033': 'Selected for Development', '3': 'In Progress', '10002': 'Done' });
    expect(jira.calls[0]).toEqual({ method: 'GET', path: '/rest/api/3/project/10214/statuses' });
  });
});

describe('http errors', () => {
  it.each([
    [429, 'rate_limited'],
    [500, 'jira_error'],
    [503, 'jira_error'],
    [404, 'not_found'],
    [403, 'forbidden'],
  ])('%s → %s, without the body', async (status, code) => {
    const err = await jiraJson(replay(() => ({ status, body: { secret: 'payload' } })), { method: 'GET', path: '/rest/api/3/x' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(JiraError);
    expect(err).toMatchObject({ code, status });
    expect(String((err as Error).message)).not.toContain('payload');
  });

  it('times out with code timeout', async () => {
    await expect(jiraJson(() => new Promise(() => undefined), { method: 'GET', path: '/x' }, 10)).rejects.toMatchObject({ code: 'timeout' });
  });
});
