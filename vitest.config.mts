import { defineConfig } from 'vitest/config';

// Budget: the whole unit suite runs in <= 60 s (docs/architecture.md §1; measured in
// docs/evidence/feedback-loops.md). A slower suite is a BL-01 entry, not a bigger budget.
// Two projects: `unit` (everything) and `a11y` (the axe suite over every screen × state, M3-09), so
// `vitest run --project a11y` runs the axe suite alone and a plain `vitest run` runs both.
const exclude = ['**/node_modules/**', '**/*.eval.test.ts'];
export default defineConfig({
  test: {
    environment: 'node',
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'test/**/*.test.ts', 'scripts/**/*.test.ts', 'evals/**/*.test.ts', 'static/ui/src/**/*.test.ts', 'static/ui/src/**/*.test.tsx'],
          // Heavy eval runs are collected only by vitest.eval.config.ts (`npm run eval`).
          exclude: [...exclude, '**/*.a11y.test.tsx'],
        },
      },
      { extends: true, test: { name: 'a11y', include: ['static/ui/src/**/*.a11y.test.tsx'], exclude } },
    ],
  },
});
