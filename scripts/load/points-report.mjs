// DEV ONLY (M3-11): points per flow, SLO timings and scaling arithmetic from `forge logs` output.
// Capture with `forge logs -e development --since 1h -n 2000`: without -n the CLI returns only 20 lines.
//
//   node scripts/load/points-report.mjs "$TMPDIR/m3-11-logs.txt" --out docs/evidence/points-load-test.json \
//        [--app-version <v>] [--label <flow>=<runId>]… [--checks-per-day N]
//   node scripts/load/points-report.mjs --markdown docs/evidence/points-load-test.json   # the ADR tables
//   node scripts/load/points-report.mjs --check docs/evidence/points-load-test.json docs/adr/0020-scaling-in-points.md
//
// The app version comes from --app-version or TRODDEN_APP_VERSION. A report is written only when every
// flow and both discovery timings are in the logs. Logic: scripts/load/lib/report.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import '../lib/register-ts.mjs';

const { buildReport, check, DEFAULT_ASSUMPTIONS, measuredMarkdown, parseCli } = await import('./lib/report.ts');

const fail = (line) => {
  process.stderr.write(`points-report: ${line}\n`);
  process.exitCode = 1;
};

const args = parseCli(process.argv.slice(2));
if ('error' in args) {
  fail(args.error);
} else if (args.mode === 'check') {
  const [jsonPath, adrPath] = args.files;
  const problems = check(JSON.parse(readFileSync(jsonPath, 'utf8')), readFileSync(adrPath, 'utf8'));
  if (problems.length === 0) process.stdout.write(`points-report --check: ${adrPath} reproduces from ${jsonPath}\n`);
  for (const p of problems) fail(p);
} else if (args.mode === 'markdown') {
  process.stdout.write(`${measuredMarkdown(JSON.parse(readFileSync(args.files[0], 'utf8'))).join('\n')}\n`);
} else {
  const assumptions = args.checksPerDay === undefined ? DEFAULT_ASSUMPTIONS : { ...DEFAULT_ASSUMPTIONS, checksPerSitePerDay: args.checksPerDay };
  const built = buildReport(readFileSync(args.files[0], 'utf8'), { appVersion: args.appVersion ?? process.env.TRODDEN_APP_VERSION ?? 'unknown', labels: args.labels, assumptions });
  if ('missing' in built) {
    for (const m of built.missing) fail(`missing ${m}`);
  } else {
    if (args.out !== undefined) writeFileSync(args.out, `${JSON.stringify(built.report, null, 2)}\n`);
    process.stdout.write(`${measuredMarkdown(built.report).join('\n')}\n`);
  }
}
