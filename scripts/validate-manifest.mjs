#!/usr/bin/env node
// Offline Forge manifest validation with the same @forge/manifest the Forge CLI bundles (no login).
// Usage: node scripts/validate-manifest.mjs [path/to/manifest.yml]   (default: ./manifest.yml)
// Exits 1 on any error. Part of scripts/landing-checks.sh and CI (ADR-0016).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const manifestPath = resolve(process.argv[2] ?? 'manifest.yml');

// Resource paths that are gitignored build output: before `npm run build:ui` they are missing on a
// fresh clone. Only that one error is downgraded to a warning; CI builds the UI first, so it never applies there.
const BUILD_OUTPUTS = ['static/ui/build'];

// `app.rovo` (required for rovo:skill/rovo:mcp from 5 Jan 2027, ADR-0009): Forge CLI 16.1.0 accepts it,
// but @forge/manifest 13.10.0's schema rejects it with exactly this error. That one error is downgraded
// when the block has the shape the CLI accepted in M0-05 (fixtures/rovo/deploy-app-rovo-*.txt).
const ROVO_SCHEMA_ERROR = "app should NOT have additional property 'rovo'";
const ROVO_TAG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Returns null when app.rovo is absent or well formed, else what is wrong with it.
function checkAppRovo(rovo) {
  if (rovo === undefined) return null;
  if (rovo === null || typeof rovo !== 'object' || Array.isArray(rovo)) return 'app.rovo must be a mapping';
  const allowed = new Set(['tag', 'description', 'keywords']);
  const extra = Object.keys(rovo).filter((k) => !allowed.has(k));
  if (extra.length > 0) return `app.rovo has unknown key(s): ${extra.join(', ')}`;
  if (typeof rovo.tag !== 'string' || !ROVO_TAG.test(rovo.tag)) return 'app.rovo.tag must be lowercase kebab-case';
  if (typeof rovo.description !== 'string' || rovo.description.trim() === '') return 'app.rovo.description is required';
  const kw = rovo.keywords;
  if (kw !== undefined && (!Array.isArray(kw) || kw.some((k) => typeof k !== 'string' || k === ''))) {
    return 'app.rovo.keywords must be a list of strings';
  }
  return null;
}

function appRovoProblem(path) {
  // yaml is @forge/manifest's own dependency: resolve it from there, not from the root package.
  const yaml = createRequire(require.resolve('@forge/manifest'))('yaml');
  return checkAppRovo(yaml.parse(readFileSync(path, 'utf8'))?.app?.rovo);
}

// @forge/manifest's `exports` hides package.json, so walk up from its entry point.
function manifestPkgVersion(req) {
  let dir = dirname(req.resolve('@forge/manifest'));
  while (dir !== dirname(dir)) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      const json = JSON.parse(readFileSync(pkg, 'utf8'));
      if (json.name === '@forge/manifest') return json.version;
    }
    dir = dirname(dir);
  }
  throw new Error('@forge/manifest package.json not found');
}

function warnOnCliDrift(pinned) {
  let cliBin;
  try {
    cliBin = execFileSync('sh', ['-c', 'command -v forge'], { encoding: 'utf8' }).trim();
  } catch {
    return; // no global forge CLI: nothing to compare
  }
  try {
    const cliRoot = resolve(dirname(execFileSync('realpath', [cliBin], { encoding: 'utf8' }).trim()), '..');
    const cliRequire = createRequire(join(cliRoot, 'package.json'));
    const cliVersion = manifestPkgVersion(cliRequire);
    if (cliVersion !== pinned) {
      console.warn(`validate-manifest: WARNING forge CLI bundles @forge/manifest ${cliVersion}, repo pins ${pinned}`);
    }
  } catch {
    console.warn('validate-manifest: WARNING could not read the forge CLI bundled @forge/manifest version');
  }
}

async function main() {
  if (!existsSync(manifestPath)) {
    console.error(`validate-manifest: ${manifestPath} not found`);
    process.exit(1);
  }
  const pinned = manifestPkgVersion(require);
  warnOnCliDrift(pinned);
  const { validate } = require('@forge/manifest');
  // validate() resolves resource paths against the working directory.
  process.chdir(dirname(manifestPath));
  const result = await validate(false, manifestPath);
  const issues = result.errors ?? [];
  const isMissingBuild = (e) =>
    e.reference === 'valid-resource-required' && BUILD_OUTPUTS.some((p) => e.message.includes(`'${p}'`));
  const rovoProblem = appRovoProblem(manifestPath);
  const isAcceptedRovo = (e) => rovoProblem === null && e.message === ROVO_SCHEMA_ERROR;
  const downgraded = (e) => isMissingBuild(e) || isAcceptedRovo(e);
  if (rovoProblem) issues.push({ level: 'error', reference: 'app-rovo', message: rovoProblem });
  const errors = issues.filter((e) => e.level === 'error' && !downgraded(e));
  for (const e of issues) {
    const where = `${manifestPath}:${e.line ?? '?'}:${e.column ?? '?'}`;
    const level = e.level === 'error' && !downgraded(e) ? 'error' : 'warning';
    const hint = isMissingBuild(e)
      ? ' (run `npm run build:ui` first; resource check skipped)'
      : isAcceptedRovo(e)
        ? ' (accepted: the Forge CLI accepts app.rovo, the bundled schema predates it; checked here instead)'
        : '';
    console[level === 'error' ? 'error' : 'warn'](`${where} ${level} [${e.reference}] ${e.message}${hint}`);
  }
  if (errors.length > 0 || (!result.success && issues.length === 0)) {
    console.error(`validate-manifest: FAIL (${errors.length} error(s), @forge/manifest ${pinned})`);
    process.exit(1);
  }
  console.log(`validate-manifest: ok (@forge/manifest ${pinned})`);
}

await main();
