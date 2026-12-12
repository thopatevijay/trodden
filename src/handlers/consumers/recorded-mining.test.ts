import { describe, expect, it, vi } from 'vitest';
import { fixture, replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK, type Recorded } from '../../adapters/jira/replay';
import { buildDraft } from '../../domain/discovery/draft';
import { buildCase, type ChangeRecord } from '../../domain/history';
import type { FieldId, IssueId, IssueTypeId, ProcedureId, ProjectId, RunId } from '../../domain/ids';
import { validateDraft } from '../../domain/invariants';
import { mine } from '../../domain/mining';
import { shuffled } from '../../domain/mining/testkit';
import { collectCases } from './discovery-collect';

/**
 * BL-01 7652436795 / 7653292312: M2-01 (mining) and M2-02 (decision rules) re-proven on M0-03's
 * recorded TRODJR data (60 resolved Tasks), read through the real Jira adapters, not hand-built logs.
 */
vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const FIELDS = (r: { path: string }) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null);
const run = { projectId: TRODJR_PROJECT, issueTypeId: TRODJR_TASK };
const ids = { runId: 'r' as RunId, procedureId: 'p' as ProcedureId };
const S = (id: string) => `status:${id}`;
const recordedLog = () => collectCases(run, replay(...TRODJR, FIELDS));

describe('M2-01 mining on the recorded TRODJR log', () => {
  it('finds the spine Backlog → Selected for Development → Done, and In Progress as a 30-of-60 branch', async () => {
    const m = mine(await recordedLog());
    if (m.kind !== 'mined') throw new Error(m.kind);
    expect(m.N).toBe(60);
    expect(m.spine.map((s) => [s.activityId, s.support.n, s.support.N])).toEqual([
      [S('10032'), 60, 60],
      [S('10033'), 60, 60],
      [S('10002'), 60, 60],
    ]);
    expect(m.branchCandidates.map((b) => [b.step.activityId, b.step.support.n, b.inEdges.map((e) => e.from)])).toEqual([[S('3'), 30, [S('10033')]]]);
    expect(m.variants.map((v) => v.cases)).toEqual([30, 30]);
    expect(m.outliers).toEqual([]);
    // The six recorded reopens are seconds apart (seed-time timestamps), so they merge as quick flips.
    expect(m.reworkLoops).toEqual([]);
  });

  it('renaming every status and display name in the recordings gives a deep-equal result', async () => {
    const rename = (name: string): Recorded => {
      const rec = fixture(name);
      return { ...rec, body: JSON.parse(JSON.stringify(rec.body), (k: string, v: unknown) => (['toString', 'fromString', 'name', 'displayName', 'value'].includes(k) && typeof v === 'string' ? `renamed ${v}` : v)) as unknown };
    };
    const renamed = replay(
      (r) => (r.path === '/rest/api/3/search/jql' ? rename('P1-search-max100.json') : null),
      (r) => (r.path === '/rest/api/3/changelog/bulkfetch' ? rename('P2-bulkfetch-status-default.json') : null),
      FIELDS,
    );
    expect(mine(await collectCases(run, renamed))).toEqual(mine(await recordedLog()));
  });

  it('shuffling the recorded cases and their events gives a deep-equal result (20 shuffles)', async () => {
    const log = await recordedLog();
    const expected = mine(log);
    for (let seed = 1; seed <= 20; seed++) {
      expect(mine(shuffled(log, seed).map((c, i) => ({ ...c, events: shuffled(c.events, seed * 7 + i) })))).toEqual(expected);
    }
  });

  it('takes the team from the Team field (customfield_10888), never the app actor that authored every change', () => {
    // The wide recording carries status and Team changes; every history's author is the app (acc-02).
    const wide = fixture('P2-bulkfetch-wide-default.json').body as { issueChangeLogs: { issueId: string; changeHistories: { id: string; created: number; author: { accountId: string }; items: { fieldId: string; from: string | null; to: string | null }[] }[] }[] };
    const TEAM = 'customfield_10888' as FieldId;
    const authors = new Set<string>();
    const cases = wide.issueChangeLogs.map((log) => {
      const changes: ChangeRecord[] = [];
      const histories = [...log.changeHistories].sort((a, b) => a.created - b.created);
      for (const h of histories) {
        authors.add(h.author.accountId);
        for (const item of h.items) {
          if (item.fieldId === 'status' || item.fieldId === TEAM) changes.splice(changes.length, 0, { at: h.created, fieldId: item.fieldId as FieldId, toId: item.to, changeId: h.id });
        }
      }
      const first = histories.find((h) => h.items.some((i) => i.fieldId === 'status'))?.items.find((i) => i.fieldId === 'status');
      if (first?.from != null) changes.splice(changes.length, 0, { at: (histories[0]?.created ?? 0) - 1, fieldId: 'status' as FieldId, toId: first.from, changeId: '0' });
      return buildCase({ issueId: log.issueId as IssueId, projectId: TRODJR_PROJECT as ProjectId, issueTypeId: TRODJR_TASK as IssueTypeId, resolvedAt: 0, attributes: {}, changes, teamFieldId: TEAM });
    });
    const m = mine(cases);
    if (m.kind !== 'mined') throw new Error(m.kind);
    const teams = m.spine.map((s) => s.team);
    // Backlog comes from the creation-time status, before any Team change (the seed sets Team before
    // each transition), so it has no team; every later step carries a Team option ID.
    expect(teams[0]).toBeNull();
    expect(teams.slice(1).every((t) => t !== null && /^\d+$/.test(t))).toBe(true);
    for (const author of authors) expect(JSON.stringify(m)).not.toContain(author);
  });
});

describe('M2-02 decision rules on the recorded TRODJR log', () => {
  it('buildDraft passes validateDraft, and the In Progress branch is owner-decides (30 of 60): Team does not explain it', async () => {
    const log = await recordedLog();
    expect(Object.keys(log[0]?.attributes ?? {})).toEqual(['customfield_10888']);
    const d = buildDraft(log, ids);
    if (!('steps' in d)) throw new Error(d.kind);
    expect(validateDraft(d)).toEqual([]);
    expect(d.branches).toEqual([expect.objectContaining({ activityId: S('3'), kind: 'owner-decides', taken: 30, of: 60 })]);
    expect(d.branches[0]?.evidenceKeys).toHaveLength(30);
  });
});
