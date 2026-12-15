// DEV ONLY (M3-11): seeds the points-and-load-test project on the dev site, resumably, or removes it.
//
//   node scripts/load/seed-load-project.mjs --count 500   # create or resume TRODLOAD (500 resolved cases)
//   node scripts/load/seed-load-project.mjs --dry-run     # the plan; no Jira calls
//   node scripts/load/seed-load-project.mjs --remove      # delete the tagged load project(s)
//
// Reads FORGE_DEV_SITE, FORGE_EMAIL and FORGE_API_TOKEN from the environment (export them from your
// shell; this script never reads .env). It runs only against FORGE_DEV_SITE and never prints a
// credential: every line of output goes through a redactor. Logic: scripts/load/lib/seed.ts.
import { setTimeout as sleep } from 'node:timers/promises';
import '../lib/register-ts.mjs';

const { dryRun, parseArgs, readEnv, redactor, removeLoad, seed, SeedError } = await import('./lib/seed.ts');

const env = process.env;
const redact = redactor([env.FORGE_EMAIL ?? '', env.FORGE_API_TOKEN ?? '']);
const out = (line) => process.stdout.write(`${redact(String(line))}\n`);
const fail = (line) => {
  process.stderr.write(`seed-load-project: ${redact(String(line))}\n`);
  process.exitCode = 1;
};

const args = parseArgs(process.argv.slice(2));
if ('error' in args) {
  fail(args.error);
} else if (args.mode === 'dry-run') {
  for (const line of dryRun(args.count, env)) out(line);
} else {
  const read = readEnv(env);
  if ('problems' in read) {
    for (const p of read.problems) fail(p);
  } else {
    const deps = { fetch: (url, init) => globalThis.fetch(url, init), out, sleep: (ms) => sleep(ms) };
    try {
      if (args.mode === 'remove') {
        await removeLoad(read.ok, deps);
      } else {
        const s = await seed(args.count, read.ok, deps);
        out(`done: ${s.projectKey} created ${s.created}, resumed ${s.resumed}, already complete ${s.skipped}, duplicate indexes ${s.duplicates}`);
        if (s.duplicates > 0) process.exitCode = 1;
      }
    } catch (err) {
      fail(err instanceof SeedError ? err.message : 'unexpected error (details withheld so no credential can leak)');
    }
  }
}
