import Resolver from '@forge/resolver';

// Thin resolver layer (ADR-0001). Real resolvers arrive with M1-03.
const resolver = new Resolver();

resolver.define('ping', () => ({ ok: true }));

export const handler = resolver.getDefinitions();
