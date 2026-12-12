import { guarded, type GuardedResolver } from '../guard';
import { settingsResolvers } from './settings';

/**
 * Every resolver the app defines, each wrapped by a guard (ADR-0011). `handlers/index.ts` registers
 * this map; `resolvers.test.ts` fails if an entry is not guarded. Add new resolvers here.
 */
export const RESOLVERS: Readonly<Record<string, GuardedResolver<unknown>>> = {
  // Liveness check for the project page; answers only to users who can browse the context project.
  ping: guarded('browse', () => ({ ok: true })),
  // Per-procedure "Show names" (ADR-0026, M3-07).
  ...settingsResolvers(),
};
