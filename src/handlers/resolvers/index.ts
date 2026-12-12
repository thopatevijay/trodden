import { guarded, type GuardedResolver } from '../guard';
import { instrumentAll } from '../instrument';
import { adminHealth, forgeHealthDeps, type HealthDeps } from './adminHealth';
import { settingsResolvers } from './settings';
import { start, status } from './discovery';
import { forgeDeps, getRun, listWorkTypes, type PageDeps } from './projectPage';

/** Built on first use, so a module import does nothing with Forge. */
let deps: PageDeps | null = null;
const live = (): PageDeps => (deps ??= forgeDeps());
let healthDeps: HealthDeps | null = null;
const liveHealth = (): HealthDeps => (healthDeps ??= forgeHealthDeps());

/**
 * Every resolver the app defines, each wrapped by a guard (ADR-0011). `handlers/index.ts` registers
 * this map; `resolvers.test.ts` fails if an entry is not guarded. Add new resolvers here. Every entry
 * logs start, done (`ms`) and failure (`code`) through `instrumentAll` (M1-04).
 */
export const RESOLVERS: Readonly<Record<string, GuardedResolver<unknown>>> = instrumentAll({
  // Liveness check for the project page; answers only to users who can browse the context project.
  ping: guarded('browse', () => ({ ok: true })),
  // Per-procedure "Show names" (ADR-0026, M3-07).
  ...settingsResolvers(),
  // Project page (M1-03): list work types and their latest run; start finding a procedure; poll a run.
  listWorkTypes: guarded('browse', (_req, ctx) => listWorkTypes(ctx, live())),
  // The draft read for the skeleton page (M2-07 replaces it with the review screen).
  getRun: guarded('browse', (req, ctx) => getRun(req, ctx, live())),
  // Discovery pipeline (M2-03): start a run (one active run per procedure) and poll its status.
  'discovery.start': guarded('discovery_starter', (req, ctx) => start(req, ctx, live())),
  'discovery.status': guarded('browse', (req, ctx) => status(req, ctx, live())),
  // Admin health panel (M1-04): site admins only; anyone else gets not_found.
  adminHealth: guarded('site_admin', () => adminHealth(liveHealth())),
});
