import { defineConfig } from 'vitest/config';

// Evals (ADR-0014): `npm run eval`. Heavy runs live in `*.eval.test.ts` and are collected only here,
// never by the unit config. Recorded fixtures only; live LLM runs need TRODDEN_EVAL_LIVE=1.
export default defineConfig({
  test: {
    include: ['evals/**/*.eval.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
});
