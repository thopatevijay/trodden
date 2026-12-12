/**
 * Test-only builders for mining tests: hand-built logs go through the real M1-02 `buildCase`.
 * Not imported by product code.
 */
import { buildCase, type AttributeValue, type Case, type ChangeRecord } from '../history';
import type { FieldId, IssueId, IssueTypeId, ProjectId } from '../ids';

export const TEAM_FIELD = 'customfield_10050' as FieldId;
export const HOUR = 3_600_000;
export const MINUTE = 60_000;

/** A status ID, or a status ID entered at a time (ms from the case start) with a team value. */
export type StepSpec = string | { readonly s: string; readonly at?: number; readonly team?: string };

export function makeCase(issueId: number, steps: readonly StepSpec[], attributes: Readonly<Record<string, AttributeValue>> = {}): Case {
  const changes: ChangeRecord[] = [];
  steps.forEach((spec, i) => {
    const { s, at = i * HOUR, team } = typeof spec === 'string' ? { s: spec } : spec;
    const changeId = String(i + 1);
    if (team !== undefined) changes.push({ at, fieldId: TEAM_FIELD, toId: team, changeId });
    changes.push({ at, fieldId: 'status' as FieldId, toId: s, changeId });
  });
  return buildCase({
    issueId: String(issueId) as IssueId,
    projectId: '10000' as ProjectId,
    issueTypeId: '10002' as IssueTypeId,
    resolvedAt: steps.length * HOUR,
    attributes: attributes,
    changes,
    teamFieldId: TEAM_FIELD,
  });
}

/** `count` cases with consecutive issue IDs from `firstId`, all following `steps`. */
export function repeat(
  firstId: number,
  count: number,
  steps: readonly StepSpec[],
  attributes: Readonly<Record<string, AttributeValue>> = {},
): Case[] {
  return Array.from({ length: count }, (_, i) => makeCase(firstId + i, steps, attributes));
}

/** Deterministic shuffle (mulberry32 Fisher–Yates), so a failing seed is reproducible. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  let s = seed;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

interface JiraItem {
  readonly fieldId?: string;
  readonly to: string | null;
}
interface JiraIssue {
  readonly id: string;
  readonly fields: { readonly project: { readonly id: string }; readonly issuetype: { readonly id: string }; readonly resolutiondate: string };
  readonly changelog: { readonly histories: readonly { readonly id: string; readonly created: string; readonly items: readonly JiraItem[] }[] };
}
export interface JiraFixture {
  readonly teamFieldId: string;
  readonly issues: readonly JiraIssue[];
}

/**
 * Minimal stand-in for the M1-03 adapter: changelog items → change records by field ID and value
 * ID. Display names (`toString`) and the history author (the API actor) are never read.
 */
export function casesFromJiraFixture(fixture: JiraFixture): Case[] {
  return fixture.issues.map((issue) =>
    buildCase({
      issueId: issue.id as IssueId,
      projectId: issue.fields.project.id as ProjectId,
      issueTypeId: issue.fields.issuetype.id as IssueTypeId,
      resolvedAt: Date.parse(issue.fields.resolutiondate),
      attributes: {},
      changes: issue.changelog.histories.flatMap((h) =>
        h.items
          .filter((item) => item.fieldId !== undefined)
          .map((item) => ({ at: Date.parse(h.created), fieldId: item.fieldId as FieldId, toId: item.to, changeId: h.id })),
      ),
      teamFieldId: fixture.teamFieldId as FieldId,
    }),
  );
}
