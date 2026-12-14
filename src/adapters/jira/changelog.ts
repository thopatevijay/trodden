import type { ChangeRecord } from '../../domain/history';
import { parseStatusId, STATUS_FIELD_ID, type FieldId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';
import type { ResolvedIssue } from './search';

/**
 * `POST /rest/api/3/changelog/bulkfetch` for status changes (and the team field's, ADR-0031), mapped to
 * M1-02 change records (`{ at, fieldId, toId, changeId }`), IDs only: display strings (`fromString`,
 * `toString`) and the history author are never read (ADR-0012, ADR-0024).
 */

/** Bulkfetch takes at most this many issues per request. */
export const BULKFETCH_ISSUES = 1_000;
/** Upper bound on pages per batch, so a repeating cursor can never loop forever. */
export const BULKFETCH_MAX_PAGES = 200;

export interface History {
  readonly id: string;
  /** `status`, or the team field's ID (a select: `from`/`to` are option IDs, recorded R1). */
  readonly fieldId: string;
  readonly at: number;
  readonly from: string | null;
  readonly to: string | null;
}

/** The items of one changelog history for `fieldIds` (bulkfetch `changeHistories[]` and `issue.changelog.histories[]` share the shape). */
export function historyItems(raw: unknown, fieldIds: readonly string[]): History[] {
  if (!isRecord(raw)) return [];
  const id = asString(raw.id);
  const at = typeof raw.created === 'number' ? raw.created : Date.parse(asString(raw.created) ?? '');
  if (id === null || !Number.isFinite(at)) return [];
  return asArray(raw.items)
    .filter((i) => isRecord(i) && typeof i.fieldId === 'string' && fieldIds.includes(i.fieldId))
    .map((i) => {
      const item = i as Record<string, unknown>;
      return { id, at, fieldId: item.fieldId as string, from: asString(item.from), to: asString(item.to) };
    });
}

/** The status items of one changelog history. */
export function statusItems(raw: unknown): History[] {
  return historyItems(raw, [STATUS_FIELD_ID]);
}

/** Status histories (plus `extraFieldIds`' histories, e.g. the team field) per issue ID, across every page. */
export async function fetchStatusHistories(transport: JiraTransport, issueIds: readonly string[], extraFieldIds: readonly FieldId[] = []): Promise<Map<string, History[]>> {
  const fieldIds = [STATUS_FIELD_ID, ...extraFieldIds.filter((f) => f !== STATUS_FIELD_ID)];
  const out = new Map<string, History[]>();
  for (let i = 0; i < issueIds.length; i += BULKFETCH_ISSUES) {
    let nextPageToken: string | undefined;
    let pages = 0;
    do {
      pages++;
      const body = { issueIdsOrKeys: issueIds.slice(i, i + BULKFETCH_ISSUES), fieldIds, ...(nextPageToken === undefined ? {} : { nextPageToken }) };
      const page = await jiraJson(transport, { method: 'POST', path: '/rest/api/3/changelog/bulkfetch', body });
      if (!isRecord(page)) throw new JiraError('bad_response', 200, '/rest/api/3/changelog/bulkfetch');
      for (const log of asArray(page.issueChangeLogs)) {
        if (!isRecord(log)) continue;
        const issueId = asString(log.issueId);
        if (issueId === null) continue;
        out.set(issueId, [...(out.get(issueId) ?? []), ...asArray(log.changeHistories).flatMap((h) => historyItems(h, fieldIds))]);
      }
      const next = asString(page.nextPageToken) ?? undefined;
      nextPageToken = next === nextPageToken ? undefined : next;
    } while (nextPageToken !== undefined && pages < BULKFETCH_MAX_PAGES);
  }
  return out;
}

const byTime = (a: History, b: History): number => a.at - b.at || (a.id < b.id ? -1 : 1);

/**
 * The change records of one issue. The changelog has no history for the initial status, so a
 * synthetic creation-time record carries it (M1-02 handoff): the oldest change's `from`, just before
 * it (or at `created` when known); with no status change at all, the current status at creation.
 * With a team field (ADR-0031), its changes become records too, and the team at creation (the oldest
 * team change's `from`, else the current value) gets a record at the same instant, which `buildCase`
 * orders before the status record so the first step carries it.
 */
export function changeRecords(issue: ResolvedIssue, histories: readonly History[], teamFieldId: FieldId | null = null): ChangeRecord[] {
  const status = histories.filter((h) => h.fieldId === STATUS_FIELD_ID);
  const records: ChangeRecord[] = status
    .filter((h) => h.to !== null && parseStatusId(h.to) !== null)
    .map((h) => ({ at: h.at, fieldId: STATUS_FIELD_ID, toId: h.to, changeId: h.id }));
  const oldest = [...status].sort(byTime)[0];
  const initial = oldest === undefined ? issue.statusId : oldest.from;
  const at = issue.createdAt ?? (oldest === undefined ? issue.resolvedAt : oldest.at - 1);
  if (initial !== null && parseStatusId(initial) !== null) records.push({ at, fieldId: STATUS_FIELD_ID, toId: initial, changeId: '0' });
  if (teamFieldId === null) return records;
  const team = histories.filter((h) => h.fieldId === teamFieldId);
  records.push(...team.map((h) => ({ at: h.at, fieldId: teamFieldId, toId: h.to, changeId: h.id })));
  const oldestTeam = [...team].sort(byTime)[0];
  const current = issue.attributes[teamFieldId];
  const initialTeam = oldestTeam === undefined ? (typeof current === 'string' ? current : null) : oldestTeam.from;
  if (initialTeam !== null) records.push({ at, fieldId: teamFieldId, toId: initialTeam, changeId: '0' });
  return records;
}
