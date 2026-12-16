import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist/**',
    '**/coverage/**',
    '.nx/**',
    '**/.wrangler/**',
    '**/playwright-report/**',
    '**/test-results/**'
  ]),
  { files: ['**/*.mjs'], extends: [js.configs.recommended], languageOptions: { globals: globals.nodeBuiltin } },
  { files: ['**/*.{ts,tsx}'], extends: [js.configs.recommended, ts.configs.recommended] }
);
