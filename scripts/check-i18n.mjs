#!/usr/bin/env node
// The i18n check (ADR-0010, M3-09), run by `npm run lint`. It parses every UI source file with the
// TypeScript compiler and fails on:
//   1. a key passed to t() (or written where a MessageKey goes) that is missing from en.json
//   2. a key in en.json that no source file uses
//   3. a JSX text literal, or a literal user-facing attribute (aria-label, title, alt, placeholder,
//      label, …), outside tests
// Keys are always written whole: `t('a.b')` or a `Record<…, MessageKey>` map, never built from parts,
// so a string literal equal to a key is a use of that key.
//
//   node scripts/check-i18n.mjs [--src static/ui/src] [--catalogue static/ui/src/i18n/en.json]
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};
const SRC = arg('--src', 'static/ui/src');
const CATALOGUE = arg('--catalogue', join(SRC, 'i18n/en.json'));

/** Tests and the dev-only preview harness (never built or shipped) may hold fixture text. */
const isExempt = (file) => /\.test\.tsx?$/.test(file) || /(^|\/)test\//.test(file) || /(^|\/)preview(App)?\.tsx$/.test(file);
const USER_FACING_ATTRS = new Set(['aria-label', 'aria-description', 'aria-valuetext', 'aria-placeholder', 'title', 'alt', 'placeholder', 'label']);
const HAS_LETTER = /\p{L}/u;
/** A key-shaped literal: dotted lower-camel segments, as every catalogue key is. */
const KEY_SHAPE = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/;

const catalogue = JSON.parse(readFileSync(CATALOGUE, 'utf8'));
const keys = new Set(Object.keys(catalogue));

const files = readdirSync(SRC, { recursive: true })
  .map((f) => join(SRC, String(f)))
  .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'));

const problems = [];
const used = new Set();
const at = (sf, node) => {
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return `${relative(process.cwd(), sf.fileName)}:${line + 1}:${character + 1}`;
};

for (const file of files) {
  const exempt = isExempt(file);
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) => {
    if (!exempt && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
      if (keys.has(node.text)) used.add(node.text);
      else if (isTCallArg(node) || (KEY_SHAPE.test(node.text) && isKeyContext(node))) problems.push(`${at(sf, node)}  missing key "${node.text}" (not in ${CATALOGUE})`);
    }
    if (!exempt && ts.isJsxText(node) && HAS_LETTER.test(node.text)) {
      problems.push(`${at(sf, node)}  JSX text literal "${node.text.trim().slice(0, 60)}": use t('…')`);
    }
    if (!exempt && ts.isJsxAttribute(node) && node.initializer !== undefined) {
      const name = node.name.getText(sf);
      const init = node.initializer;
      const literal = ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) && init.expression !== undefined && ts.isStringLiteral(init.expression) ? init.expression : null;
      if (literal !== null && USER_FACING_ATTRS.has(name) && HAS_LETTER.test(literal.text)) problems.push(`${at(sf, node)}  literal ${name}="${literal.text.slice(0, 60)}": use t('…')`);
    }
    if (!exempt && ts.isJsxExpression(node) && ts.isJsxElement(node.parent) && node.expression !== undefined && ts.isStringLiteral(node.expression) && HAS_LETTER.test(node.expression.text)) {
      problems.push(`${at(sf, node)}  JSX string literal {"${node.expression.text.slice(0, 60)}"}: use t('…')`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

/** The first argument of a call to `t(…)`. */
function isTCallArg(node) {
  const call = node.parent;
  return ts.isCallExpression(call) && call.arguments[0] === node && ts.isIdentifier(call.expression) && call.expression.text === 't';
}

/** A property value or array element: where `Record<…, MessageKey>` maps and key lists live. */
function isKeyContext(node) {
  return ts.isPropertyAssignment(node.parent) || ts.isArrayLiteralExpression(node.parent) || ts.isConditionalExpression(node.parent);
}

for (const key of keys) if (!used.has(key)) problems.push(`${CATALOGUE}  unused key "${key}": delete it or use it`);

if (problems.length > 0) {
  console.error(`check-i18n: ${problems.length} problem(s)\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`check-i18n: ok (${files.length} files, ${keys.size} keys, all used, no JSX literals)`);
