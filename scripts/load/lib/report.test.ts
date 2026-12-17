import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { logLine, type LogFields } from '../../../src/adapters/log';
import { arithmetic, buildReport, check, classify, DEFAULT_ASSUMPTIONS, measuredMarkdown, parseCli, parseLog, runTotals, type Report } from './report';

/** A `forge logs`-style line around one allow-listed app log line (the real logger's format). */
let clock = Date.UTC(2026, 11, 20, 10);
const line = (event: string, fields: LogFields): string => `INFO    ${new Date(clock).toISOString()} 7f3e9c1a  ${logLine('info', event, fields, () => clock++)}`;
const call = (runId: string, flow: string, endpoint: string, objects: number, lean: number, authors: number): string =>
  line('jira_call', { runId, flow, endpoint, httpStatus: 200, objects, users: 0, authors: (authors - lean) / 2, points: lean, pointsAuthors: authors, pointsSource: 'derived', pointsHeader: false, burstRemaining: 199, burstQuota: 100, ms: 120 });

/** A synthetic dev-site run: every flow the ticket measures, in log-line form. */
function syntheticLogs(): string {
  return [
    'Forge logs for trodden (development)',
    // discovery, 50 sample cases
    call('run-50', 'discovery', 'fields', 40, 41, 41),
    call('run-50', 'discovery', 'search', 50, 51, 51),
    call('run-50', 'discovery', 'changelog_bulk', 300, 301, 901),
    line('collect', { runId: 'run-50', outcome: 'collected', cases: 50, jiraCalls: 3, ms: 2_000 }),
    line('label', { runId: 'run-50', outcome: 'drafted', labelSource: 'llm', ms: 4_000, wallMs: 18_000 }),
    // discovery, 500 load cases, suggestions off
    ...Array.from({ length: 5 }, () => call('run-500', 'discovery', 'search', 100, 101, 101)),
    ...Array.from({ length: 8 }, () => call('run-500', 'discovery', 'changelog_bulk', 669, 670, 2008)),
    line('collect', { runId: 'run-500', outcome: 'collected', cases: 500, jiraCalls: 13, ms: 30_000 }),
    line('label', { runId: 'run-500', outcome: 'drafted', labelSource: 'llm', ms: 5_000, wallMs: 95_000 }),
    // one conformance check
    call('chk-1', 'conformance', 'issue', 1, 2, 2),
    call('chk-1', 'conformance', 'changelog_bulk', 11, 12, 34),
    line('conformance', { runId: 'chk-1', issueId: '70001', outcome: 'checked', verdict: 'conforming', lagMs: 41_000, jiraCalls: 2, ms: 900 }),
    // reconciler: 0 missing, then 20 missing
    call('rec-0', 'reconciler', 'search', 1, 2, 2),
    line('reconcile', { runId: 'rec-0', sweep: 'conformance', outcome: 'done', procedures: 1, swept: 1, enqueued: 0, jiraCalls: 1, ms: 300 }),
    call('rec-20', 'reconciler', 'search', 21, 22, 22),
    line('reconcile', { runId: 'rec-20', sweep: 'conformance', outcome: 'done', procedures: 1, swept: 1, enqueued: 20, jiraCalls: 1, ms: 300 }),
    // one agent read with its permission call
    call('agt-1', 'agent', 'project', 1, 2, 2),
    call('agt-1', 'agent', 'permissions_check', 1, 2, 2),
    call('agt-1', 'agent', 'project_statuses', 5, 6, 6),
    'WARN    some unrelated platform line',
    '{not json',
  ].join('\n');
}

describe('parseLog and runTotals', () => {
  it('reads app lines out of forge logs lines and totals each run, joined with its own events', () => {
    const { calls, events } = parseLog(syntheticLogs());
    expect(calls).toHaveLength(3 + 13 + 2 + 2 + 3);
    const runs = runTotals(calls, events);
    const d500 = runs.find((r) => r.runId === 'run-500');
    expect(d500).toMatchObject({ flow: 'discovery', calls: 13, objects: 5 * 100 + 8 * 669, points: { lean: 5 * 101 + 8 * 670, authors: 5 * 101 + 8 * 2008 }, cases: 500, wallMs: 95_000, commentCalls: 0 });
    expect(d500?.byEndpoint.changelog_bulk).toEqual({ calls: 8, objects: 8 * 669, lean: 8 * 670, authors: 8 * 2008 });
    expect(runs.find((r) => r.runId === 'chk-1')).toMatchObject({ lagMs: 41_000, outcome: 'checked', points: { lean: 14, authors: 36 } });
    expect(runs.find((r) => r.runId === 'agt-1')).toMatchObject({ permissionCalls: 1, points: { lean: 10, authors: 10 } });
  });

  it('classifies runs into the five flows by shape, and a --label overrides', () => {
    const { calls, events } = parseLog(syntheticLogs());
    const runs = runTotals(calls, events);
    const picked = classify(runs);
    expect(Object.fromEntries(Object.entries(picked).map(([k, r]) => [k, r.runId]))).toEqual({
      discovery50: 'run-50',
      discovery500Off: 'run-500',
      conformance: 'chk-1',
      reconciler0: 'rec-0',
      reconciler20: 'rec-20',
      agentRead: 'agt-1',
    });
    expect(classify(runs, { discovery50: 'run-500' }).discovery50?.runId).toBe('run-500');
  });
});

describe('arithmetic', () => {
  it('per site per day and sites under 65,000 points per hour, by hand', () => {
    const flow = (lean: number, authors: number, extra = {}) => ({ runId: 'x', calls: 1, objects: 1, lean, authors, commentCalls: 0, permissionCalls: 0, byEndpoint: {}, ...extra });
    const a = arithmetic({ discovery500Off: flow(5_863, 16_563), conformance: flow(14, 36), reconciler0: flow(2, 2, { procedures: 1 }), agentRead: flow(10, 10) }, DEFAULT_ASSUMPTIONS);
    // with authors: 20/30 × 16,563 = 11,042; 240 × 36 = 8,640; 24 × 20 × 2 = 960; 1,000 × 10 = 10,000
    expect(a.authors).toEqual({ discoveryPerDay: 11_042, checksPerDay: 8_640, reconcilerPerDay: 960, agentReadsPerDay: 10_000, perSitePerDay: 30_642, perSitePerHour: 1_276.8, sitesEvenSpread: 50, sitesPeakHour: 10, tierNeededAt: 10 });
    // lean: 3,909 + 3,360 + 960 + 10,000 = 18,229 → 759.5 per hour → 85 sites, 17 at a 5× peak
    expect(a.lean).toMatchObject({ discoveryPerDay: 3_909, checksPerDay: 3_360, perSitePerDay: 18_229, sitesEvenSpread: 85, sitesPeakHour: 17 });
  });

  it('refuses to compute without a measured flow', () => {
    expect(() => arithmetic({}, DEFAULT_ASSUMPTIONS)).toThrow(/discovery500/);
  });
});

describe('the Teamwork Graph sweep in the hourly run (M3-06)', () => {
  /** One hourly run: the conformance sweep, its line, then the Teamwork Graph sweep under the same runId. */
  const hourly = () => [
    call('rec-t', 'reconciler', 'search', 0, 1, 1),
    call('rec-t', 'reconciler', 'search', 0, 1, 1),
    line('reconcile', { runId: 'rec-t', sweep: 'conformance', outcome: 'done', procedures: 2, swept: 2, enqueued: 0, jiraCalls: 2, ms: 300 }),
    call('rec-t', 'reconciler', 'project', 1, 2, 4),
    call('rec-t', 'reconciler', 'user_search', 0, 79, 79),
    line('reconcile', { runId: 'rec-t', sweep: 'teamwork-graph', outcome: 'done', versions: 2, relisted: 1, enqueued: 1, jiraCalls: 2, ms: 400 }),
  ];

  it('splits it from the conformance sweep, reports it as its own row, and adds its hourly cost', () => {
    const logs = [...syntheticLogs().split('\n').filter((l) => !l.includes('rec-0')), ...hourly()].join('\n');
    const { calls, events } = parseLog(logs);
    const runs = runTotals(calls, events);
    expect(runs.find((r) => r.runId === 'rec-t')).toMatchObject({ flow: 'reconciler', calls: 2, points: { lean: 2, authors: 2 }, enqueued: 0, procedures: 2 });
    expect(runs.find((r) => r.runId === 'rec-t#teamwork-graph')).toMatchObject({ flow: 'twg', calls: 2, points: { lean: 81, authors: 83 }, procedures: 2, versions: 2, relisted: 1 });
    const built = buildReport(logs, { appVersion: '7.3.0', labels: { reconciler0: 'rec-t' } });
    if (!('report' in built)) throw new Error(built.missing.join(', '));
    const r = built.report;
    expect(r.flows.twgSweep).toMatchObject({ runId: 'rec-t#teamwork-graph', lean: 81, authors: 83, versions: 2, relisted: 1 });
    // 24 passes x 20 procedures x points per procedure in the measured pass.
    expect(r.arithmetic.lean.reconcilerPerDay).toBe(24 * 20 * 1);
    expect(r.arithmetic.lean.twgSweepPerDay).toBe(Math.round((24 * 20 * 81) / 2));
    const { twgSweepPerDay = 0, ...rest } = r.arithmetic.authors;
    expect(rest.perSitePerDay).toBe(rest.discoveryPerDay + rest.checksPerDay + rest.reconcilerPerDay + twgSweepPerDay + rest.agentReadsPerDay);
    const md = measuredMarkdown(r).join('\n');
    expect(md).toMatch(/\| Teamwork Graph sweep, same hourly run \(M3-06\) \| 2 \| 1 \| 81 \| 83 \|/);
    expect(md).toMatch(/\| Teamwork Graph sweep \(hourly audience re-list\) \| 19,440 \| 19,920 \|/);
  });

  it('leaves a run without a Teamwork Graph line whole, with no row (M3-11 reports still reproduce)', () => {
    const built = buildReport(syntheticLogs(), { appVersion: '7.3.0' });
    if (!('report' in built)) throw new Error(built.missing.join(', '));
    expect(built.report.flows.twgSweep).toBeUndefined();
    expect(built.report.arithmetic.lean).not.toHaveProperty('twgSweepPerDay');
    expect(measuredMarkdown(built.report).join('\n')).not.toMatch(/Teamwork Graph/);
  });
});

describe('buildReport and --check', () => {
  const built = buildReport(syntheticLogs(), { appVersion: '7.3.0' });
  const report = (): Report => {
    if (!('report' in built)) throw new Error(`missing ${built.missing.join(', ')}`);
    return built.report;
  };
  const adrWith = (r: Report) => `# 0020. Scaling\n\n## Consequences\n\nx\n\n## Measured (M3-11), ${r.date}\n\n${measuredMarkdown(r).join('\n')}\n`;

  it('builds the JSON with the date, app version, five flows, both discovery timings and the SLO verdicts', () => {
    const r = report();
    expect(r).toMatchObject({ v: 1, date: '2026-12-20', appVersion: '7.3.0', pointsSource: 'derived', timings: { discovery50Ms: 18_000, discovery500Ms: 95_000, resolveToVerdictMs: 41_000 }, slo: { discovery500: true, resolveToVerdict: true } });
    expect(r.notes.join(' ')).toMatch(/M3-08/);
  });

  it('lists what a partial log lacks instead of writing a report', () => {
    const partial = buildReport(syntheticLogs().split('\n').filter((l) => !l.includes('agt-1')).join('\n'), { appVersion: 'unknown' });
    expect(partial).toEqual({ missing: ['flow agentRead', 'app version (--app-version or TRODDEN_APP_VERSION)'] });
  });

  it('passes when the ADR carries the tables, and catches a changed figure on either side', () => {
    const r = report();
    expect(check(r, adrWith(r))).toEqual([]);
    const adr = adrWith(r).replace(`| ${r.arithmetic.authors.sitesEvenSpread.toLocaleString('en-US')} |`, '| 500 |');
    expect(check(r, adr).join('\n')).toMatch(/lacks: \| Sites inside 65,000 points per hour, even spread/);
    const tampered = { ...r, arithmetic: { ...r.arithmetic, lean: { ...r.arithmetic.lean, sitesEvenSpread: 500 } } };
    expect(check(tampered, adrWith(r)).join('\n')).toMatch(/arithmetic\.lean\.sitesEvenSpread: JSON says 500/);
    expect(check(r, '# 0020\n\n## Measured\n\npending live measurement\n')).toEqual([`ADR has no "## Measured" section dated ${r.date}`]);
  });

  it('checks the section whose heading carries the date, not an earlier one that mentions it in its body', () => {
    const r = report();
    const earlier = `## Measured (M3-11), 2026-12-01\n\nRun ended ${r.date} 04:56 UTC.\n\n| Old | table |\n`;
    const adr = `# 0020. Scaling\n\n${earlier}\n## Measured after the design response, ${r.date}\n\n${measuredMarkdown(r).join('\n')}\n`;
    expect(check(r, adr)).toEqual([]);
    expect(check(r, `# 0020. Scaling\n\n${earlier}`)).toEqual([`ADR has no "## Measured" section dated ${r.date}`]);
  });
});

// The CLI tests spawn a Node child process per call (four here). Each start costs about a second
// alone and several under the full suite's parallel load, which crossed vitest's 5 s default
// (BL-01 7763554163). The timeout covers process start-up, not slower logic.
const CLI_SPAWN_TIMEOUT_MS = 30_000;

describe('the CLI', () => {
  it('writes the JSON, prints the tables, and --check reproduces the ADR; a partial log writes nothing', { timeout: CLI_SPAWN_TIMEOUT_MS }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'm3-11-'));
    const logs = join(dir, 'logs.txt');
    const out = join(dir, 'points.json');
    writeFileSync(logs, syntheticLogs());
    const node = (args: string[]) => execFileSync(process.execPath, ['scripts/load/points-report.mjs', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const tables = node([logs, '--out', out, '--app-version', '7.3.0']);
    const r = JSON.parse(readFileSync(out, 'utf8')) as Report;
    expect(tables.trim()).toBe(measuredMarkdown(r).join('\n'));
    const adr = join(dir, 'adr.md');
    writeFileSync(adr, `# ADR\n\n## Measured (M3-11), ${r.date}\n\n${node(['--markdown', out])}`);
    expect(node(['--check', out, adr])).toMatch(/reproduces/);
    const partialLogs = join(dir, 'partial.txt');
    const partialOut = join(dir, 'partial.json');
    writeFileSync(partialLogs, syntheticLogs().split('\n').slice(0, 6).join('\n'));
    expect(() => node([partialLogs, '--out', partialOut, '--app-version', '7.3.0'])).toThrow();
    expect(existsSync(partialOut)).toBe(false);
  });

  it('parses options and refuses bad ones', () => {
    expect(parseCli(['logs.txt', '--out', 'x.json', '--label', 'conformance=chk-9'])).toEqual({ mode: 'report', files: ['logs.txt'], out: 'x.json', labels: { conformance: 'chk-9' } });
    expect(parseCli(['--check', 'a.json'])).toHaveProperty('error');
    expect(parseCli(['logs.txt', '--label', 'nope=1'])).toHaveProperty('error');
  });
});

describe('the Teamwork Graph sweep with the access signal (ADR-0034)', () => {
  /** An hourly run whose Teamwork Graph part read 2 signals: 9 + 9 per version + 5 for the application roles. */
  const pass = (runId: string, relisted: number) => [
    call(runId, 'reconciler', 'search', 0, 1, 1),
    line('reconcile', { runId, sweep: 'conformance', outcome: 'done', procedures: 2, swept: 2, enqueued: 0, jiraCalls: 1, ms: 300 }),
    call(runId, 'reconciler', 'other', 1, 9, 35),
    call(runId, 'reconciler', 'other', 4, 5, 5),
    call(runId, 'reconciler', 'other', 1, 9, 35),
    ...(relisted > 0 ? [call(runId, 'reconciler', 'project', 1, 2, 4), call(runId, 'reconciler', 'user_search', 0, 79, 79)] : []),
    line('reconcile', { runId, sweep: 'teamwork-graph', outcome: 'done', versions: 2, signalled: 2, skipped: 2 - relisted, relisted, enqueued: relisted, jiraCalls: 3, ms: 400 }),
  ];

  it('picks the no-change pass and the re-list pass by shape, and adds the backstop re-list to the daily cost', () => {
    const logs = [...syntheticLogs().split('\n').filter((l) => !l.includes('rec-0')), ...pass('rec-a', 0), ...pass('rec-b', 1)].join('\n');
    const built = buildReport(logs, { appVersion: '12.26.0' });
    if (!('report' in built)) throw new Error(built.missing.join(', '));
    const r = built.report;
    expect(r.flows.twgSweep).toMatchObject({ runId: 'rec-a#teamwork-graph', lean: 23, authors: 75, signalled: 2, skipped: 2, relisted: 0 });
    expect(r.flows.twgRelist).toMatchObject({ runId: 'rec-b#teamwork-graph', lean: 104, authors: 158, signalled: 2, relisted: 1 });
    // Per version: 23 / 2 = 11.5 per pass; the re-list adds 104 - 23 = 81 once a day (24 h backstop). 20 procedures.
    expect(r.arithmetic.lean.twgSweepPerDay).toBe(Math.round(20 * (24 * 11.5 + 81)));
    expect(r.arithmetic.authors.twgSweepPerDay).toBe(Math.round(20 * (24 * 37.5 + 83)));
    const md = measuredMarkdown(r).join('\n');
    expect(md).toMatch(/\| Teamwork Graph sweep, pass with no access change \(signal only, ADR-0034\) \| 3 \| 6 \| 23 \| 75 \|/);
    expect(md).toMatch(/\| Teamwork Graph sweep, pass that re-listed \(access change\) \| 5 \| 7 \| 104 \| 158 \|/);
    expect(md).toMatch(/\| Teamwork Graph sweep \(signal hourly, re-list every 24 h or on a change\) \| 7,140 \| 19,660 \|/);
    expect(check(r, `## Measured after the Teamwork Graph re-list change, ${r.date}\n\n${md}\n`)).toEqual([]);
  });

  it('a shorter backstop costs more: the assumption is in the JSON, and --check recomputes it', () => {
    const logs = [...syntheticLogs().split('\n').filter((l) => !l.includes('rec-0')), ...pass('rec-a', 0), ...pass('rec-b', 1)].join('\n');
    const built = buildReport(logs, { appVersion: '12.26.0', assumptions: { ...DEFAULT_ASSUMPTIONS, twgRelistEveryHours: 6 } });
    if (!('report' in built)) throw new Error(built.missing.join(', '));
    expect(built.report.arithmetic.lean.twgSweepPerDay).toBe(Math.round(20 * (24 * 11.5 + 4 * 81)));
  });
});
