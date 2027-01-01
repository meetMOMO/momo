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
    '**/test-results/**',
    'apps/desktop/src-tauri/**'
  ]),
  { files: ['**/*.mjs'], extends: [js.configs.recommended], languageOptions: { globals: globals.nodeBuiltin } },
  { files: ['**/*.{ts,tsx}'], extends: [js.configs.recommended, ts.configs.recommended] },
  // Tests describe loosely typed rows and fakes; they are type-checked for calls into the code under test.
  {
    files: ['**/tests/**/*.ts', 'apps/admin/browser/**/*.ts', 'apps/web/browser/**/*.ts', 'apps/web/e2e/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' }
  },
  // The browsers the chat page is built for (Chrome 111, Firefox 114, Safari 16.4) do not all have these. The build only
  // rewrites the syntax, so a missing function passes everything here and then stops the page. `lib` in apps/web/tsconfig.json
  // keeps out what came with ES2024 and later.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'AbortSignal', property: 'any', message: 'Safari 17.4 以前没有它。用 src/chat-api.ts 的 limit。' },
        { object: 'URL', property: 'parse', message: 'Safari 18 以前没有它。用 new URL，再接住它的错误。' },
        ...['toSorted', 'toReversed', 'toSpliced', 'Segmenter', 'canParse', 'checkVisibility']
          .concat(['requestIdleCallback', 'startViewTransition', 'showPopover'])
          .map(property => ({ property, message: '页面还要能在旧一点的浏览器里打开，那里没有它。先判断有没有。' }))
      ]
    }
  },
  // The phone app runs in Hermes, which has no such functions. They pass the types and the tests, which run in Node, and
  // then close the app.
  {
    files: ['apps/mobile/{app,src,modules}/**/*.{ts,tsx}', 'packages/{contract,display,wording}/src/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...['toSorted', 'fromAsync', 'getOrInsert', 'getOrInsertComputed', 'toBase64', 'fromBase64', 'toHex', 'fromHex']
          .concat(['ListFormat', 'PluralRules', 'RelativeTimeFormat', 'DisplayNames', 'Segmenter', 'DurationFormat'])
          .map(property => ({ property, message: '手机的 JS 引擎（Hermes）没有它，运行到这里 App 会崩溃。' })),
        // What these packages say and check is built into the chat page too, see above. Their types are newer than its own.
        ...['toReversed', 'toSpliced', 'groupBy', 'withResolvers'].map(property => ({
          property,
          message: '网页也用这里的代码，它要能打开的旧浏览器没有它。'
        }))
      ],
      'no-restricted-globals': ['error', { name: 'structuredClone', message: '手机的 JS 引擎（Hermes）没有它。' }],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'expo-router',
              importNames: ['useFocusEffect'],
              message: '登录后的第一页收不到它等的事件，会一直转圈。用 src/ui.tsx 的 useInFront。'
            }
          ]
        }
      ]
    }
  }
);
