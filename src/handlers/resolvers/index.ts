import { guarded, type GuardedResolver } from '../guard';
import { instrumentAll } from '../instrument';
import { adminHealth, forgeHealthDeps, type HealthDeps } from './adminHealth';
import { settingsResolvers } from './settings';
import { start, status } from './discovery';
import { forgeDraftDeps, getDraft, getEvidence, type DraftDeps } from './draft';
import { forgeDeps, listWorkTypes, type PageDeps } from './projectPage';

/** Built on first use, so a module import does nothing with Forge. */
let deps: PageDeps | null = null;
const live = (): PageDeps => (deps ??= forgeDeps());
let healthDeps: HealthDeps | null = null;
const liveHealth = (): HealthDeps => (healthDeps ??= forgeHealthDeps());
let draftDeps: DraftDeps | null = null;
const liveDraft = (): DraftDeps => (draftDeps ??= forgeDraftDeps());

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
  // Draft review (M2-07): the run's draft with names resolved as the viewer, and per-target evidence.
  'draft.get': guarded('browse', (req, ctx) => getDraft(req, ctx, liveDraft())),
  'draft.evidence': guarded('browse', (req, ctx) => getEvidence(req, ctx, liveDraft())),
  // Discovery pipeline (M2-03): start a run (one active run per procedure) and poll its status.
  'discovery.start': guarded('discovery_starter', (req, ctx) => start(req, ctx, live())),
  'discovery.status': guarded('browse', (req, ctx) => status(req, ctx, live())),
  // Admin health panel (M1-04): site admins only; anyone else gets not_found.
  adminHealth: guarded('site_admin', () => adminHealth(liveHealth())),
});
