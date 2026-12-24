import { expect, test } from 'vitest';
import * as wording from '../src/index.ts';

// MOMO-US-611: the page and the app say the same, in both languages.
const tables = Object.entries(wording).flatMap(([name, value]) =>
  name.endsWith('Copy') || name.endsWith('Wording') ? [[name, 'table' in value ? value.table : value] as const] : []
);
const shape = (value: unknown): unknown =>
  Array.isArray(value)
    ? 'list'
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, inner]) => [key, shape(inner)])
        )
      : typeof value;

test('每张文案表两种语言的内容项相同', () => {
  expect(tables.map(([name]) => name).sort()).toEqual([
    'accountWording',
    'devicesCopy',
    'feedbackCopy',
    'memoryCopy',
    'onboardingWording',
    'pendingCopy',
    'peopleCopy',
    'protectionWording',
    'uiWording'
  ]);
  for (const [name, table] of tables) expect(shape(table['en']), name).toEqual(shape(table['zh-CN']));
});

test('服务器上的说法只换掉列出来的那几项', () => {
  const { uiWording, onServer } = wording;
  const changed = onServer(uiWording);
  expect(changed['zh-CN'].localAccount).toBe('账号');
  expect(changed['zh-CN'].send).toBe(uiWording.table['zh-CN'].send);
});
