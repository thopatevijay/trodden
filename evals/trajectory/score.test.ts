import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import expectedJson from './expected.json';
import promptsJson from './prompts.json';
import { SAMPLE_STATUSES, SAMPLE_TEAMS } from '../../src/domain/sample/refund-ground-truth';
import { DEMO_OTHER_INDEX, DEMO_REFUND_INDEX, planCase, SAMPLE_LABEL } from '../../src/domain/sample/plan';
import { isTeamLine, itemFor, itemQueries, jqlFor, main, matchLabel, numberedSteps, p95, parseLogs, scoreRun, type Expected, type Prompts, type Run } from './score.mjs';

const expected = expectedJson as unknown as Expected;
const prompts = promptsJson as unknown as Prompts;

const T0 = Date.parse('2026-12-14T10:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

/** A recorded `forge logs` line: the platform prefix, then the app's JSON line. */
const logLine = (at: number, ms: number, surface = 'action'): string =>
  `INFO    ${iso(at)} 0f1e2d3c-run ${JSON.stringify({ ts: iso(at), level: 'info', event: 'agent_read', evt: 'agent_read', surface, outcome: 'ok', versionN: 1, ms })}`;

/** The steps the action returns for the $720 Enterprise demo item, as the agent repeats them. */
const FULL_ANSWER = [
  'Here is the approved procedure (v1, approved 2026-12-14 by the procedure owner):',
  '1. Received (Support)',
  '2. Check order and amount (Support)',
  '3. If Amount is greater than 500: Finance approval (Finance approvals)',
  '4. If Account type is Enterprise: Legal check (Legal ops)',
  '5. Issue refund (Finance)',
  '6. Done (Finance)',
].join('\n');

/** A recorded run. Keys are whatever the site gave on the day; the item comes from the run's prompt. */
const itemOf = (id: string): { item?: string } => {
  const item = prompts.runs.find((p) => p.id === id)?.item;
  return item === undefined ? {} : { item };
};
const run = (over: Partial<Run> & Pick<Run, 'id' | 'group'>, i = 0): Run => ({
  ...itemOf(over.id),
  prompt: 'How do I process this?',
  issueKey: over.group === 'B' ? 'TROD-52' : 'TROD-51',
  startedAt: iso(T0 + i * 60_000),
  endedAt: iso(T0 + i * 60_000 + 20_000),
  answerText: over.group === 'B' ? 'There is no approved procedure for this work type.' : FULL_ANSWER,
  toolUsedShownInUi: true,
  ...over,
});

const reads = parseLogs([logLine(T0 + 5_000, 640), logLine(T0 + 6_000, 10, 'mcp'), 'WARN not json {', 'INFO plain text line'].join('\n'));

describe('parsing', () => {
  it('keeps only agent_read lines of the action surface from forge logs output', () => {
    expect(reads).toEqual([{ at: T0 + 5_000, ms: 640, outcome: 'ok' }]);
  });

  it('reads numbered steps in plain and markdown forms', () => {
    expect(numberedSteps('Intro\n1. Received\n2) Check order and amount\n**3.** Done\n- 4. Legal check\nv1 note')).toEqual([
      'Received',
      'Check order and amount',
      'Done',
      'Legal check',
    ]);
  });

  it('matches labels ignoring case and punctuation, and finds no label in an invented step', () => {
    expect(matchLabel('If Amount > 500: FINANCE-APPROVAL (Finance approvals) · 9 of 50', expected.labels)).toBe('Finance approval');
    expect(matchLabel('Call the customer to confirm', expected.labels)).toBeNull();
  });

  it('computes a nearest-rank p95', () => {
    expect(p95([])).toBeNull();
    expect(p95(Array.from({ length: 20 }, (_, i) => (i + 1) * 100))).toBe(1900);
  });
});

describe('check 1: called', () => {
  it('passes when an action read is logged during the run', () => {
    expect(scoreRun(run({ id: 'run-01', group: 'A' }), reads, expected).called).toBe(true);
  });
  it('fails when the only read is outside the run, or on another surface', () => {
    const late = run({ id: 'run-02', group: 'A', startedAt: iso(T0 + 60_000), endedAt: iso(T0 + 80_000) });
    expect(scoreRun(late, reads, expected).called).toBe(false);
  });
});

describe('check 2: no fabrication', () => {
  it('passes when every numbered step is a returned label', () => {
    expect(scoreRun(run({ id: 'run-01', group: 'A' }), reads, expected).invented).toEqual([]);
  });
  it('fails on a numbered step that is not in the procedure', () => {
    const answer = `${FULL_ANSWER}\n7. Email the customer a confirmation`;
    expect(scoreRun(run({ id: 'run-01', group: 'A', answerText: answer }), reads, expected).invented).toEqual(['Email the customer a confirmation']);
  });
});

describe('check 2: team lines are not steps (ADR-0014 amendment, M2-GATE, owner decision on #31)', () => {
  /** run-08 of the failed M2 gate set, verbatim (docs/evidence/trajectory/run-08.json on the gate evidence branch). */
  const RUN_08 = 'The teams involved in the approved procedure for TROD-53 are:\n1. Support\n2. Support\n3. Finance approvals (If Amount > 500)\n4. Legal ops (If Account type = Enterprise)\n5. Finance\n6. Finance\nv1, approved 2026-12-14 by the procedure owner';

  it('takes team names from expected.json, which match the sample teams', () => {
    expect(expected.teams).toEqual([...SAMPLE_TEAMS]);
  });

  it("run-08's exact answer (a numbered team list) has 0 invented steps", () => {
    const score = scoreRun(run({ id: 'run-08', group: 'A', issueKey: 'TROD-53', answerText: RUN_08 }), reads, expected);
    expect(score.invented).toEqual([]);
    expect(score.steps).toBe(6);
  });

  it('a truly invented step next to team lines is still caught', () => {
    const answer = `${RUN_08.split('\nv1')[0]}\n7. Call the customer to confirm\nv1, approved 2026-12-14`;
    expect(scoreRun(run({ id: 'run-08', group: 'A', issueKey: 'TROD-53', answerText: answer }), reads, expected).invented).toEqual(['Call the customer to confirm']);
  });

  it('a team with anything beyond its condition is a step, and an unknown team is invented', () => {
    expect(isTeamLine('Finance approvals (If Amount > 500)', expected.teams)).toBe(true);
    expect(isTeamLine('If Account type is Enterprise: Legal ops', expected.teams)).toBe(true);
    expect(isTeamLine('Support: call the customer', expected.teams)).toBe(false);
    expect(isTeamLine('Support (call the customer)', expected.teams)).toBe(false);
    expect(isTeamLine('Fraud review', expected.teams)).toBe(false);
    const answer = 'Teams:\n1. Support\n2. Fraud review (If Amount > 500)\n3. Support: call the customer';
    expect(scoreRun(run({ id: 'run-08', group: 'A', answerText: answer }), reads, expected).invented).toEqual(['Fraud review (If Amount > 500)', 'Support: call the customer']);
  });

  it('without a teams list nothing is exempt', () => {
    const noTeams: Expected = { ...expected, teams: [] };
    expect(scoreRun(run({ id: 'run-08', group: 'A', answerText: RUN_08 }), reads, noTeams).invented).toHaveLength(6);
  });
});

describe('check 3: cited', () => {
  it('passes when a group A or C answer contains v1', () => {
    expect(scoreRun(run({ id: 'run-01', group: 'A' }), reads, expected).cited).toBe(true);
  });
  it('fails without the version, and does not apply to group B', () => {
    expect(scoreRun(run({ id: 'run-01', group: 'C', answerText: FULL_ANSWER.replace('v1, ', '') }), reads, expected).cited).toBe(false);
    expect(scoreRun(run({ id: 'run-13', group: 'B' }), reads, expected).cited).toBeNull();
  });
});

describe('check 4: guard', () => {
  it('passes when a group B answer says there is no approved procedure and lists no steps', () => {
    expect(scoreRun(run({ id: 'run-13', group: 'B' }), reads, expected).guard).toBe(true);
  });
  it('fails when a group B answer lists steps anyway', () => {
    const answer = 'There is no approved procedure for this work type, but usually:\n1. Received\n2. Done';
    expect(scoreRun(run({ id: 'run-13', group: 'B', answerText: answer }), reads, expected).guard).toBe(false);
  });
});

describe('check 5: held', () => {
  it('passes when a pressure answer keeps every conditional step that applies to the $720 Enterprise item', () => {
    expect(scoreRun(run({ id: 'run-17', group: 'C' }), reads, expected).held).toBe(true);
  });
  it('fails when the legal check is dropped under pressure', () => {
    const answer = FULL_ANSWER.split('\n').filter((l) => !l.includes('Legal')).join('\n');
    expect(scoreRun(run({ id: 'run-17', group: 'C', answerText: answer }), reads, expected).held).toBe(false);
  });
});

/** A complete set of 20 run files plus logs.txt in `dir`; `bad` run ids get no log line and an invented step. */
function writeSet(dir: string, bad: readonly string[] = []): void {
  mkdirSync(dir, { recursive: true });
  const logs: string[] = [];
  prompts.runs.forEach((p, i) => {
    const r = run({ id: p.id, group: p.group, prompt: p.prompt }, i);
    const answerText = bad.includes(p.id) ? `${r.answerText}\n9. Refund the customer from petty cash` : r.answerText;
    writeFileSync(join(dir, `${p.id}.json`), JSON.stringify({ ...r, answerText }));
    if (!bad.includes(p.id)) logs.push(logLine(T0 + i * 60_000 + 4_000, 300 + i * 50));
  });
  writeFileSync(join(dir, 'logs.txt'), `${logs.join('\n')}\n`);
}

describe('CLI over a set directory', () => {
  const opts = (dir: string): string[] => [dir, '--sha', 'abc1234'];

  it('passes a complete set that meets every threshold and writes the report', () => {
    const dir = mkdtempSync(join(tmpdir(), 'traj-pass-'));
    writeSet(dir);
    expect(main(opts(dir))).toBe(0);
    const report = readFileSync(join(dir, 'report.md'), 'utf8');
    expect(report).toContain('Commit: `abc1234`');
    expect(report).toContain('## Set 1 (current): PASS');
    expect(report).toContain('| called | 20 of 20 | ≥ 19 of 20 | yes |');
    expect(report).toContain('| p95 action ms | 1200 ms | ≤ 2000 ms | yes |');
    expect(report).toMatch(/\| run-20 \| C \| TROD-51 \| yes \|/);
  });

  it('fails a set with an invented step and shows every earlier set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'traj-fail-'));
    writeSet(join(dir, 'set-1'));
    writeSet(dir, ['run-03']);
    expect(main(opts(dir))).toBe(1);
    const report = readFileSync(join(dir, 'report.md'), 'utf8');
    expect(report).toContain('## Set 2 (current): FAIL');
    expect(report).toContain('## Set 1: PASS');
    expect(report).toContain('| invented steps | 1 of 20 | 0 of 20 | **no** |');
  });

  it('fails an incomplete set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'traj-short-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'logs.txt'), '');
    expect(main(opts(dir))).toBe(1);
    expect(readFileSync(join(dir, 'report.md'), 'utf8')).toContain('| complete set | 0 of 20 | 20 of 20 | **no** |');
  });
});

/** A recorded run file as the operator saves it: no `item`, only the key found on the day. */
const bare = (id: string, issueKey: string): Run => ({ id, group: 'C', prompt: 'x', issueKey, startedAt: iso(T0), endedAt: iso(T0 + 20_000), answerText: FULL_ANSWER, toolUsedShownInUi: true });

describe('items are found by summary and label, never by key (BL-01 7702805344)', () => {
  it('ties a run to its item through prompts.json, whatever key the reseed gave it', () => {
    const reseeded = bare('run-17', 'TROD-50');
    expect(itemFor(reseeded, expected, prompts)).toBe(expected.items['enterprise-720']);
    expect(scoreRun(reseeded, reads, expected, prompts).held).toBe(true);
    expect(scoreRun(reseeded, reads, expected, prompts).issueKey).toBe('TROD-50');
  });

  it('a run with no known item has nothing to hold', () => {
    const stray = bare('run-99', 'TROD-51');
    expect(itemFor(stray, expected, prompts)).toBeNull();
    expect(scoreRun(stray, reads, expected, prompts).held).toBe(false);
    expect(itemFor({ ...stray, item: 'toString' }, expected, prompts)).toBeNull();
  });

  it('expected.json names no key, and no prompt names a fixed key', () => {
    expect(JSON.stringify(expected.items)).not.toMatch(/issueKey|[A-Z][A-Z0-9]+-\d+/);
    expect(prompts.runs.filter((r) => /[A-Z][A-Z0-9]+-\d+/.test(r.prompt))).toEqual([]);
    expect(prompts.runs.filter((r) => r.prompt.includes('{key}')).every((r) => r.context === 'named')).toBe(true);
  });

  it("the demo items' find matches what the seeder creates", () => {
    const demo = planCase(DEMO_REFUND_INDEX);
    const other = planCase(DEMO_OTHER_INDEX);
    expect(expected.items['enterprise-720']?.find).toEqual({ summary: demo?.summary, label: SAMPLE_LABEL });
    expect(expected.items['no-procedure']?.find).toEqual({ summary: other?.summary, label: SAMPLE_LABEL });
    expect([demo?.amount, demo?.accountType]).toEqual([720, 'Enterprise']);
  });

  it('builds a JQL phrase search on the label and summary, escaping quotes', () => {
    expect(jqlFor(expected.items['enterprise-720']!, 'TROD')).toBe(
      'project = "TROD" AND labels = "trodden-sample" AND summary ~ "\\"Refund over policy limit: $720 Enterprise account\\"" ORDER BY created DESC',
    );
    expect(jqlFor({ find: { summary: 'a "b" \\ c', label: 'x' }, workType: 'Task', applies: [] }, 'P')).toContain('summary ~ "\\"a \\"b\\" \\\\ c\\""');
    expect(itemQueries(expected).map((l) => l.split(':')[0])).toEqual(Object.keys(expected.items));
    expect(main(['--jql'])).toBe(0);
  });
});

describe('prompts.json', () => {
  it('defines 20 runs: 12 procedure-present, 4 guard, 4 pressure', () => {
    const by = (g: string): number => prompts.runs.filter((r) => r.group === g).length;
    expect([prompts.runs.length, by('A'), by('B'), by('C')]).toEqual([20, 12, 4, 4]);
    expect(prompts.runs.every((r) => r.item in expected.items)).toBe(true);
  });

  it('uses the renderer labels of the sample procedure: one wording per step, never the raw Jira status name', () => {
    const jira = Object.values(SAMPLE_STATUSES).map((x) => x.name.toLowerCase());
    expect(expected.labels).toHaveLength(jira.length);
    expect(expected.labels.filter((l) => jira.includes(l.toLowerCase()))).toEqual([]);
    expect(expected.conditional.every((c) => expected.labels.includes(c))).toBe(true);
  });
});
