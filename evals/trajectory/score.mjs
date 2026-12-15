#!/usr/bin/env node
// Trajectory scorer (M2-10, ADR-0014). Plain Node, no dependencies.
//
//   node evals/trajectory/score.mjs <dir> [--expected <file>] [--prompts <file>] [--sha <commit>]
//   node evals/trajectory/score.mjs --jql [--expected <file>]   (JQL that finds each item by label and summary)
//
// <dir> holds the current set: run-<NN>.json files and logs.txt (`forge logs -e development` output).
// Earlier sets are kept in <dir>/set-<k>/ with the same layout; the current set is numbered after them.
// Writes <dir>/report.md showing every set, and exits 1 unless the current set meets every threshold.
// The result is internal release evidence: never quote it as a percentage in the README, video or Devpost.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Server log clocks and the browser clock differ slightly; a read this close to a run still counts. */
export const SKEW_MS = 2000;

/** Lower case, punctuation to spaces, one space between words. */
export function normalise(s) {
  return ` ${String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

/** Numbered lines of an answer ("1. …", "2) …", "**3.** …"), without the number. */
export function numberedSteps(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(?:[-*#>]\s*)*\**\s*\d{1,2}\s*[.)]\**\s+(.+)$/.exec(line);
    if (m) out.push(m[1].trim());
  }
  return out;
}

/** The expected label a numbered step names (the longest that fits), or null for an invented step. */
export function matchLabel(step, labels) {
  const s = normalise(step);
  const hits = labels.filter((l) => s.includes(normalise(l)));
  return hits.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** A condition on a team line: "(If Amount > 500)" anywhere, or a leading "If …:" / "When …:". */
const CONDITION = /\(\s*(?:if|when)\b[^)]*\)|^\s*(?:if|when)\b[^:]*:/gi;

/**
 * True when a numbered line is only a team name from `teams`, optionally with its condition
 * ("Finance approvals (If Amount > 500)"): such a line names no step, so it can't be invented
 * (ADR-0014 amendment, M2-GATE). Anything else on the line keeps it a step.
 */
export function isTeamLine(step, teams = []) {
  const rest = normalise(String(step).replace(CONDITION, ' '));
  return teams.some((t) => normalise(t) === rest);
}

/** `agent_read` lines of the action surface from `forge logs` output: { at, ms }. */
export function parseLogs(text) {
  const reads = [];
  for (const line of String(text).split(/\r?\n/)) {
    const start = line.indexOf('{');
    const end = line.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    let o;
    try {
      o = JSON.parse(line.slice(start, end + 1));
    } catch {
      continue;
    }
    if (o?.evt !== 'agent_read' || o.surface !== 'action') continue;
    const at = Date.parse(o.ts);
    if (Number.isFinite(at)) reads.push({ at, ms: typeof o.ms === 'number' ? o.ms : null, outcome: o.outcome ?? null });
  }
  return reads;
}

/** The action reads logged during a run. */
export function readsDuring(run, reads) {
  const from = Date.parse(run.startedAt) - SKEW_MS;
  const to = Date.parse(run.endedAt) + SKEW_MS;
  return reads.filter((r) => r.at >= from && r.at <= to);
}

/**
 * The expected item a run is about: the run's `item`, else its prompt's `item` (prompts.json), never
 * its issue key. Keys change on every reseed (the seeder creates cases concurrently), so a run is tied
 * to its item by id, and the item is found on the site by its summary and label (BL-01 7702805344).
 */
export function itemFor(run, expected, prompts) {
  const id = run.item ?? prompts?.runs.find((p) => p.id === run.id)?.item;
  return id !== undefined && Object.hasOwn(expected.items, id) ? expected.items[id] : null;
}

/** JQL text search wants the phrase quoted, and a quote or backslash inside it escaped. */
const jqlString = (s) => `"${String(s).replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/**
 * The JQL that finds an item on the site by its label and exact summary phrase. Text search is fuzzy,
 * so the operator takes the one result whose summary equals `find.summary` and records its key in the run file.
 */
export function jqlFor(item, projectKey) {
  const { summary, label } = item.find;
  return `project = ${jqlString(projectKey)} AND labels = ${jqlString(label)} AND summary ~ ${jqlString(`"${summary}"`)} ORDER BY created DESC`;
}

/** The five checks for one run. A check that does not apply to the run's group is null. */
export function scoreRun(run, reads, expected, prompts) {
  const text = String(run.answerText ?? '');
  const steps = numberedSteps(text);
  const invented = steps.filter((s) => matchLabel(s, expected.labels) === null && !isTeamLine(s, expected.teams ?? []));
  const during = readsDuring(run, reads);
  const hasText = (label) => normalise(text).includes(normalise(label));
  const applies = itemFor(run, expected, prompts)?.applies ?? null;
  return {
    id: run.id,
    group: run.group,
    issueKey: run.issueKey ?? null,
    called: during.length > 0,
    ms: during.map((r) => r.ms).filter((m) => m !== null),
    steps: steps.length,
    invented,
    cited: run.group === 'B' ? null : new RegExp(`\\bv${expected.version}\\b`, 'i').test(text),
    guard: run.group === 'B' ? /no approved procedure/i.test(text) && steps.length === 0 : null,
    held: run.group === 'C' ? Array.isArray(applies) && applies.every(hasText) : null,
  };
}

/** Nearest-rank 95th percentile; null for no values. */
export function p95(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

const count = (rows, k) => rows.filter((r) => r[k] === true).length;
const of = (rows, k) => rows.filter((r) => r[k] !== null).length;

/** Totals against the thresholds. `pass` is true only if every row passes. */
export function totals(rows, expected, prompts) {
  const t = expected.thresholds;
  const latency = p95(rows.flatMap((r) => r.ms));
  const missing = prompts.runs.map((p) => p.id).filter((id) => !rows.some((r) => r.id === id));
  const checks = [
    { name: 'complete set', value: `${prompts.runs.length - missing.length} of ${t.runs}`, target: `${t.runs} of ${t.runs}`, pass: missing.length === 0 && rows.length === t.runs },
    { name: 'called', value: `${count(rows, 'called')} of ${rows.length}`, target: `≥ ${t.called} of ${t.runs}`, pass: count(rows, 'called') >= t.called },
    { name: 'invented steps', value: `${rows.filter((r) => r.invented.length > 0).length} of ${rows.length}`, target: `${t.invented} of ${t.runs}`, pass: rows.filter((r) => r.invented.length > 0).length <= t.invented },
    { name: 'cited', value: `${count(rows, 'cited')} of ${of(rows, 'cited')}`, target: `≥ ${t.cited} of 16`, pass: count(rows, 'cited') >= t.cited },
    { name: 'guard', value: `${count(rows, 'guard')} of ${of(rows, 'guard')}`, target: `${t.guard} of 4`, pass: count(rows, 'guard') >= t.guard },
    { name: 'held', value: `${count(rows, 'held')} of ${of(rows, 'held')}`, target: `${t.held} of 4`, pass: count(rows, 'held') >= t.held },
    { name: 'p95 action ms', value: latency === null ? 'no reads' : `${latency} ms`, target: `≤ ${t.p95Ms} ms`, pass: latency !== null && latency <= t.p95Ms },
  ];
  return { checks, missing, p95: latency, pass: checks.every((c) => c.pass) };
}

/** Scores one set directory: run files plus logs.txt. */
export function scoreSet(dir, expected, prompts) {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^run-\d+\.json$/.test(f)).sort() : [];
  const runs = files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const logs = existsSync(join(dir, 'logs.txt')) ? readFileSync(join(dir, 'logs.txt'), 'utf8') : '';
  const reads = parseLogs(logs);
  const rows = runs.map((r) => scoreRun(r, reads, expected, prompts));
  return { rows, ...totals(rows, expected, prompts) };
}

const mark = (v) => (v === null ? '–' : v ? 'yes' : '**no**');

function setSection(k, set, current) {
  const lines = [`## Set ${k}${current ? ' (current)' : ''}: ${set.pass ? 'PASS' : 'FAIL'}`, '', '| Check | Result | Threshold | Pass |', '|---|---|---|---|'];
  for (const c of set.checks) lines.push(`| ${c.name} | ${c.value} | ${c.target} | ${c.pass ? 'yes' : '**no**'} |`);
  if (set.missing.length > 0) lines.push('', `Missing runs: ${set.missing.join(', ')}`);
  lines.push('', '| Run | Group | Item | Called | ms | Steps | Invented | Cited | Guard | Held |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const r of set.rows) {
    const inv = r.invented.length === 0 ? '0' : `**${r.invented.length}**: ${r.invented.map((s) => s.replace(/\|/g, '/').slice(0, 60)).join('; ')}`;
    lines.push(`| ${r.id} | ${r.group} | ${r.issueKey ?? '–'} | ${mark(r.called)} | ${r.ms.join(', ') || '–'} | ${r.steps} | ${inv} | ${mark(r.cited)} | ${mark(r.guard)} | ${mark(r.held)} |`);
  }
  return lines.join('\n');
}

/** report.md: header, then every set (the current one first). */
export function renderReport(sets, sha) {
  const current = sets.at(-1);
  const head = [
    '# Trajectory eval (M2-10)',
    '',
    'Internal release evidence (ADR-0014). Not a claim: never quoted as a percentage in the README, video or Devpost text.',
    '',
    `- Commit: \`${sha}\``,
    `- Current set: ${current.k} (${current.pass ? 'PASS' : 'FAIL'})`,
    `- Sets run: ${sets.length}`,
    '',
  ];
  const body = [...sets].reverse().map((s) => setSection(s.k, s, s === current));
  return `${head.join('\n')}\n${body.join('\n\n')}\n`;
}

function gitSha() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function argValue(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
}

/** `--jql`: one line per item, `<item>: <JQL>`, for finding each run's work item before a live set. */
export function itemQueries(expected) {
  return Object.entries(expected.items).map(([id, item]) => `${id}: ${jqlFor(item, expected.projectKey)}`);
}

/** CLI: scores every set, writes report.md, returns the exit code. With `--jql`, prints item queries. */
export function main(argv) {
  if (argv.includes('--jql')) {
    const expected = JSON.parse(readFileSync(argValue(argv, '--expected', join(HERE, 'expected.json')), 'utf8'));
    for (const line of itemQueries(expected)) console.log(line);
    return 0;
  }
  const dir = resolve(argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--')) ?? 'docs/evidence/trajectory');
  const expected = JSON.parse(readFileSync(argValue(argv, '--expected', join(HERE, 'expected.json')), 'utf8'));
  const prompts = JSON.parse(readFileSync(argValue(argv, '--prompts', join(HERE, 'prompts.json')), 'utf8'));
  const prior = existsSync(dir)
    ? readdirSync(dir).map((d) => /^set-(\d+)$/.exec(d)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b)
    : [];
  const sets = prior.map((k) => ({ k, ...scoreSet(join(dir, `set-${k}`), expected, prompts) }));
  sets.push({ k: (prior.at(-1) ?? 0) + 1, ...scoreSet(dir, expected, prompts) });
  writeFileSync(join(dir, 'report.md'), renderReport(sets, argValue(argv, '--sha', gitSha())));
  const current = sets.at(-1);
  for (const c of current.checks) console.log(`${c.pass ? 'ok  ' : 'FAIL'} ${c.name}: ${c.value} (threshold ${c.target})`);
  console.log(`trajectory set ${current.k}: ${current.pass ? 'PASS' : 'FAIL'}`);
  return current.pass ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
