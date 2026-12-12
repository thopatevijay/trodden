import { guarded, type GuardedResolver } from '../guard';
import { settingsResolvers } from './settings';
import { forgeDeps, getRun, listWorkTypes, startDiscovery, type PageDeps } from './projectPage';

/** Built on first use, so a module import does nothing with Forge. */
let deps: PageDeps | null = null;
const live = (): PageDeps => (deps ??= forgeDeps());

/**
 * Every resolver the app defines, each wrapped by a guard (ADR-0011). `handlers/index.ts` registers
 * this map; `resolvers.test.ts` fails if an entry is not guarded. Add new resolvers here.
 */
export const RESOLVERS: Readonly<Record<string, GuardedResolver<unknown>>> = {
  // Liveness check for the project page; answers only to users who can browse the context project.
  ping: guarded('browse', () => ({ ok: true })),
  // Per-procedure "Show names" (ADR-0026, M3-07).
  ...settingsResolvers(),
  // Project page (M1-03): list work types and their latest run; start finding a procedure; poll a run.
  listWorkTypes: guarded('browse', (_req, ctx) => listWorkTypes(ctx, live())),
  startDiscovery: guarded('discovery_starter', (req, ctx) => startDiscovery(req, ctx, live())),
  getRun: guarded('browse', (req, ctx) => getRun(req, ctx, live())),
};
