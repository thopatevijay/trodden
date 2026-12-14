import { forgeSampleDeps, type SampleDeps } from '../sample/deps';
import { adoptSample, loadSample, removeSample, resumeSample, sampleStatus, simulateSample } from '../sample/actions';
import { guarded, notFound, type GuardedResolver, type NotFound, type Permissions } from '../guard';

/**
 * The admin page's sample resolvers (ADR-0021, M2-04). Every one is site-admin only, checked **as
 * the user** on every call through the permission adapter (ADR-0011); anyone else gets the same
 * `not_found` as a missing object, and nothing is read or created. The payload is ignored: there is
 * one sample per site, and the account comes from `req.context`.
 */

export type SampleResolverKey = 'sample.status' | 'sample.load' | 'sample.resume' | 'sample.remove' | 'sample.adopt' | 'sample.simulate';

export interface SampleResolverDeps {
  readonly perms?: () => Permissions;
  readonly deps?: () => SampleDeps;
}

export function sampleResolvers(options: SampleResolverDeps = {}): Record<SampleResolverKey, GuardedResolver<unknown>> {
  let built: SampleDeps | null = null;
  const deps = (): SampleDeps => (built ??= (options.deps ?? forgeSampleDeps)());
  const admin = <R>(fn: (d: SampleDeps, accountId: string) => Promise<R>) =>
    guarded<R | NotFound>('site_admin', (_req, ctx) => (ctx.accountId === null ? notFound() : fn(deps(), ctx.accountId)), options.perms);
  return {
    'sample.status': admin((d) => sampleStatus(d)),
    'sample.load': admin((d, accountId) => loadSample(d, accountId)),
    'sample.resume': admin((d, accountId) => resumeSample(d, accountId)),
    'sample.remove': admin((d, accountId) => removeSample(d, accountId)),
    'sample.adopt': admin((d, accountId) => adoptSample(d, accountId)),
    'sample.simulate': admin((d, accountId) => simulateSample(d, accountId)),
  };
}
