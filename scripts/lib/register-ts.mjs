// Lets a Node script import this repo's TypeScript (src/domain, scripts/**/lib) with no flags and no deps.
// src is TypeScript with extensionless imports and one parameter property, which Node 24's default
// type-stripping cannot load. The hooks resolve `./x` to `./x.ts` (or `./x/index.ts`) and compile .ts
// with Node's built-in `stripTypeScriptTypes` in transform mode. Import this module first, for its effect.
import { existsSync, readFileSync } from 'node:fs';
import module from 'node:module';
import { fileURLToPath } from 'node:url';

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
