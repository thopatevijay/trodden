import { defineConfig } from 'vitest/config';

// Budget: the whole unit suite runs in <= 60 s (docs/architecture.md §1; measured in
// docs/evidence/feedback-loops.md). A slower suite is a BL-01 entry, not a bigger budget.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'evals/**/*.test.ts', 'static/ui/src/**/*.test.ts', 'static/ui/src/**/*.test.tsx'],
    // Heavy eval runs are collected only by vitest.eval.config.ts (`npm run eval`).
    exclude: ['**/node_modules/**', '**/*.eval.test.ts'],
    environment: 'node',
  },
});
