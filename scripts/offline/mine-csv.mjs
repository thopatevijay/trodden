// OFFLINE ONLY (M3-10): runs our miner (src/domain/mining) on the cross-check event log and prints
// the result as JSON for offline/pm4py/crosscheck.py. Not part of the app; imports nothing from pm4py.
//
// Usage: node scripts/offline/mine-csv.mjs offline/out/events.csv > offline/out/ours.json
//
// src/domain is TypeScript with extensionless imports and one parameter property, which Node 24's
// default type-stripping cannot load. The hooks below resolve `./x` to `./x.ts` (or `./x/index.ts`)
// and compile .ts with Node's built-in `stripTypeScriptTypes` in transform mode: no flags, no deps.
import { existsSync, readFileSync } from 'node:fs';
import module from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

module.registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !/\.[cm]?[jt]s$/.test(specifier)) {
      for (const suffix of ['.ts', '/index.ts']) {
        const url = new URL(specifier + suffix, context.parentURL);
        if (existsSync(fileURLToPath(url))) return { url: url.href, format: 'module', shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts')) return next(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    return { format: 'module', source: module.stripTypeScriptTypes(source, { mode: 'transform', sourceUrl: url }), shortCircuit: true };
  },
});

const root = new URL('../../', import.meta.url);
const domain = await import(new URL('src/domain/index.ts', root).href);
const { buildCase, mine, collapseCase, DEFAULT_FLIP_WINDOW_MS, parseIssueId, parseProjectId, parseIssueTypeId, STATUS_FIELD_ID } = domain;

const HEADER = 'case_id,project_id,issue_type_id,resolved_at,change_id,activity,timestamp';

/** events.csv (offline/pm4py/build_log.py) → one change list per case. */
function readLog(path) {
  const [header, ...lines] = readFileSync(path, 'utf8').trim().split('\n');
  if (header !== HEADER) throw new Error(`mine-csv: unexpected header in ${path}: ${header}`);
  const byCase = new Map();
  for (const line of lines) {
    const [caseId, projectId, issueTypeId, resolvedAt, changeId, activity, at] = line.split(',');
    const c = byCase.get(caseId) ?? { caseId, projectId, issueTypeId, resolvedAt: Number(resolvedAt), changes: [] };
    c.changes.push({ at: Number(at), fieldId: STATUS_FIELD_ID, toId: activity.replace(/^status:/, ''), changeId });
    byCase.set(caseId, c);
  }
  return [...byCase.values()].map((c) =>
    buildCase({
      issueId: parseIssueId(c.caseId),
      projectId: parseProjectId(c.projectId),
      issueTypeId: parseIssueTypeId(c.issueTypeId),
      resolvedAt: c.resolvedAt,
      attributes: {},
      changes: c.changes,
      teamFieldId: null,
    }),
  );
}

const csvPath = process.argv[2];
if (!csvPath) {
  console.error('usage: node scripts/offline/mine-csv.mjs <events.csv>');
  process.exit(2);
}
const log = readLog(pathToFileURL(csvPath).pathname);
const result = mine(log);
const edge = (e) => ({ from: e.from, to: e.to, cases: e.cases });

console.log(
  JSON.stringify(
    {
      kind: result.kind,
      N: result.N ?? result.cases,
      theta: result.theta ?? null,
      flipWindowMs: result.flipWindowMs ?? DEFAULT_FLIP_WINDOW_MS,
      edges: (result.edges ?? []).map(edge),
      filteredEdges: (result.filteredEdges ?? []).map(edge),
      spine: (result.spine ?? []).map((s) => s.activityId),
      branchActivities: (result.branchCandidates ?? []).map((b) => b.step.activityId),
      variants: (result.variants ?? []).map((v) => ({ trace: v.trace, cases: v.cases, outlier: v.outlier })),
      reworkLoops: (result.reworkLoops ?? []).map((l) => ({ from: l.from, to: l.to, cases: l.cases })),
      // ADR-0027 first-pass traces, so pm4py can be run on the same collapsed log (M2-01 handoff).
      firstPass: log
        .map((c) => collapseCase(c, result.flipWindowMs ?? DEFAULT_FLIP_WINDOW_MS))
        .map((c) => ({ case: c.issueId, trace: c.trace }))
        .sort((a, b) => Number(a.case) - Number(b.case)),
    },
    null,
    1,
  ),
);
