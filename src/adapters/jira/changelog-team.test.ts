import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildCase } from '../../domain/history';
import type { FieldId, IssueId, IssueTypeId, ProjectId } from '../../domain/ids';
import { changeRecords, fetchStatusHistories } from './changelog';
import { replay } from './replay';
import type { ResolvedIssue } from './search';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

/**
 * ADR-0031: the team field's changes come from the same changelog bulkfetch. R1 is the recorded live
 * response (M0-02, dev site, as the app) to `fieldIds: [status, <Team>, <Stage>]`: select items carry
 * option IDs in `from`/`to`.
 */
const R1 = JSON.parse(readFileSync('fixtures/sample-schema/R1.asApp.run4.json', 'utf8')) as { calls: { body: unknown; request: { fieldIds: string[] } }[] };
const TEAM = 'customfield_10885' as FieldId;
const r1 = () => replay((req) => (req.path === '/rest/api/3/changelog/bulkfetch' ? { status: 200, body: R1.calls[0]?.body } : null));
const issue = (issueId: string, attributes: Record<string, string> = {}): ResolvedIssue => ({ issueId, statusId: null, issueTypeId: null, resolvedAt: 0, createdAt: null, attributes });
const caseOf = (i: ResolvedIssue, records: ReturnType<typeof changeRecords>, teamFieldId: FieldId | null) =>
  buildCase({ issueId: i.issueId as IssueId, projectId: '10000' as ProjectId, issueTypeId: '10001' as IssueTypeId, resolvedAt: 0, attributes: {}, changes: records, teamFieldId });

describe('team field in the changelog (replaying R1)', () => {
  it('asks for status and the team field in one bulkfetch and keeps only those items', async () => {
    const jira = r1();
    const histories = await fetchStatusHistories(jira, ['66421'], [TEAM]);
    expect(jira.calls).toHaveLength(1);
    expect(jira.calls[0]?.body).toMatchObject({ fieldIds: ['status', TEAM] });
    const fields = new Set([...histories.values()].flat().map((h) => h.fieldId));
    expect(fields).toEqual(new Set(['status', TEAM]));
    expect(JSON.stringify([...histories.values()])).not.toMatch(/Support|Finance|Legal|Payments/);
  });

  it('every status event carries the team set before it; the creation event gets the oldest change\'s `from`', async () => {
    const histories = await fetchStatusHistories(r1(), ['66421'], [TEAM]);
    const i = issue('66421');
    const kase = caseOf(i, changeRecords(i, histories.get('66421') ?? [], TEAM), TEAM);
    // R1 (before BL-01 7653265181) moved the status a moment before the team, so each team lags one step.
    expect(kase.events.map((e) => [e.activityId, e.team])).toEqual([
      ['status:10357', '10628'],
      ['status:10358', '10628'],
      ['status:10359', '10629'],
      ['status:10360', '10630'],
      ['status:10361', '10631'],
      ['status:10362', '10628'],
    ]);
  });

  it('without a team field nothing changes: status records only, and no team on any event', async () => {
    const histories = await fetchStatusHistories(r1(), ['66421']);
    const i = issue('66421');
    const records = changeRecords(i, histories.get('66421') ?? []);
    expect(records.every((r) => r.fieldId === 'status')).toBe(true);
    expect(caseOf(i, records, null).events.every((e) => e.team === null)).toBe(true);
  });

  it('a team that never changed is the current value, from creation on', () => {
    const i = { ...issue('1', { [TEAM]: '10628' }), statusId: '10357', createdAt: 5 };
    expect(changeRecords(i, [], TEAM)).toEqual([
      { at: 5, fieldId: 'status', toId: '10357', changeId: '0' },
      { at: 5, fieldId: TEAM, toId: '10628', changeId: '0' },
    ]);
    expect(caseOf(i, changeRecords(i, [], TEAM), TEAM).events).toMatchObject([{ activityId: 'status:10357', team: '10628' }]);
  });
});
