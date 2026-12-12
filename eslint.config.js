// ESLint flat config (CommonJS: the root package has no "type": "module"; see M0-07).
const js = require('@eslint/js');
const tseslint = require('typescript-eslint');

// ADR-0001: src/domain is pure. The same rule is grepped by scripts/landing-checks.sh.
const domainForbidden = {
  paths: [
    { name: 'fs', message: 'src/domain does no I/O (ADR-0001).' },
    { name: 'node:fs', message: 'src/domain does no I/O (ADR-0001).' },
    { name: 'node:http', message: 'src/domain does no I/O (ADR-0001).' },
    { name: 'node:https', message: 'src/domain does no I/O (ADR-0001).' },
    { name: 'node:net', message: 'src/domain does no I/O (ADR-0001).' },
  ],
  patterns: [{ group: ['@forge/*'], message: 'src/domain imports no Forge SDK (ADR-0001); use src/adapters.' }],
};

module.exports = tseslint.config(
  { ignores: ['**/node_modules/**', '**/build/**', '**/dist/**', '**/coverage/**', '.claude/**', 'spikes/**' /* throwaway spikes: own tsconfig, not product code */] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: __dirname },
    },
    rules: {
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['src/domain/**'],
    rules: { 'no-restricted-imports': ['error', domainForbidden] },
  },
  {
    files: ['**/*.{js,cjs,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      globals: { require: 'readonly', module: 'writable', __dirname: 'readonly', process: 'readonly', console: 'readonly', URL: 'readonly' },
    },
  },
  {
    files: ['eslint.config.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
