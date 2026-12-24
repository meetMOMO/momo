import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist/**',
    '**/dist-server/**',
    '**/coverage/**',
    '.nx/**',
    '**/.wrangler/**',
    '**/playwright-report/**',
    '**/test-results/**'
  ]),
  { files: ['**/*.mjs'], extends: [js.configs.recommended], languageOptions: { globals: globals.nodeBuiltin } },
  { files: ['**/*.{ts,tsx}'], extends: [js.configs.recommended, ts.configs.recommended] },
  // Tests describe loosely typed rows and fakes; they are type-checked for calls into the code under test.
  {
    files: ['**/tests/**/*.ts', 'apps/admin/browser/**/*.ts', 'apps/web/browser/**/*.ts', 'apps/web/e2e/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' }
  }
);
