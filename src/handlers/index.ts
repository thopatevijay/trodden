import Resolver from '@forge/resolver';
import type { ResolverRequest } from './context';
import { RESOLVERS } from './resolvers';

// Thin resolver layer (ADR-0001): every resolver comes from the guarded map (ADR-0011).
const resolver = new Resolver();

for (const [key, fn] of Object.entries(RESOLVERS)) resolver.define(key, (req: ResolverRequest) => fn(req));

export const handler = resolver.getDefinitions();
