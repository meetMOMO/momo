import { readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import { characters, rangeOf } from '../../../scripts/website-font.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const rules = [...read('../src/hand/hand.css').matchAll(/@font-face \{([^}]*)\}/g)].map(([, rule]) => rule!);
const codes = (range: string) =>
  [...range.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)].flatMap(([, from, to = from]) =>
    Array.from({ length: parseInt(to!, 16) - parseInt(from!, 16) + 1 }, (_, i) => parseInt(from!, 16) + i)
  );

// The whole font has 7 MB. Without this the first page of the site would load it for a headline.
test('官网自己的字都在小字体里。加了新字就运行 node scripts/website-font.mjs', async () => {
  const small = new Set(codes(/unicode-range:([^;]*);/.exec(rules.at(-1)!)![1]!));
  const missing = (await characters()).filter(code => !small.has(code));
  expect(String.fromCodePoint(...missing)).toBe('');
  expect(statSync(new URL('../src/hand/lxgw-wenkai.woff2', import.meta.url)).size).toBeLessThan(400_000);
});
test('完整的字体写在前面、不限范围：起名用到别的字才下载，字形不变', () => {
  expect(rules.map(rule => /url\('([^']*)'\)/.exec(rule)![1])).toEqual([
    '@fontsource/lxgw-wenkai/files/lxgw-wenkai-latin-700-normal.woff2',
    './lxgw-wenkai.woff2'
  ]);
  expect(rules[0]).not.toContain('unicode-range');
  // The package's own style sheets would load the whole font again.
  expect(read('../src/main.tsx')).not.toContain('lxgw-wenkai');
});
test('字体的许可证和字体放在一起，没有改动', () => {
  const theirs = read('../node_modules/@fontsource/lxgw-wenkai/LICENSE').replaceAll('\r\n', '\n');
  expect(read('../src/hand/LICENSE')).toBe(theirs);
});
test('连续的字写成一段', () => {
  expect(rangeOf([0x20, 0x21, 0x22, 0x4e00, 0x4e09, 0x4e0a])).toBe('U+20-22, U+4E00, U+4E09-4E0A');
});
