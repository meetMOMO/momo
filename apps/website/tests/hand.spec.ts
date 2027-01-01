import { readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import { characters, levels, rangeOf } from '../../../scripts/website-font.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const rulesOf = (file: string) =>
  [...read(`../src/hand/${file}`).matchAll(/@font-face \{([^}]*)\}/g)].map(([, rule]) => rule!);
const rules = rulesOf('hand.css');
const codes = (range: string) =>
  [...range.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)].flatMap(([, from, to = from]) =>
    Array.from({ length: parseInt(to!, 16) - parseInt(from!, 16) + 1 }, (_, i) => parseInt(from!, 16) + i)
  );
const covers = (rule: string) => codes(/unicode-range:([^;]*);/.exec(rule)![1]!);
const size = (file: string) => statSync(new URL(`../src/hand/${file}`, import.meta.url)).size;

// The whole font has 7 MB. Without this the first page of the site would load it for a headline.
test('官网自己的字都在小字体里。加了新字就运行 node scripts/website-font.mjs', async () => {
  const small = new Set(covers(rules.at(-1)!));
  const missing = (await characters()).filter(code => !small.has(code));
  expect(String.fromCodePoint(...missing)).toBe('');
  expect(size('lxgw-wenkai.woff2')).toBeLessThan(400_000);
});
test('起名常用的字在两个小文件里，用到才下载，不用等完整的字体', () => {
  const small = new Set(covers(rules.at(-1)!));
  const names = rulesOf('names.css').map(covers);
  expect(levels.map(level => level.length)).toEqual([3755, 3008]);
  // Not a character twice: the later rule wins, and the page's own text would load a file for names.
  expect(names).toEqual(levels.map(level => level.filter(code => !small.has(code))));
  const there = new Set([...small, ...names.flat()]);
  const some = '咪咪年糕团子可乐毛毛妞妞妈妈宝宝铲屎官梓萱婷婷欣怡昊然';
  expect([...some].filter(sign => !there.has(sign.codePointAt(0)!))).toEqual([]);
  for (const file of ['names-1.woff2', 'names-2.woff2']) expect(size(file)).toBeLessThan(1_000_000);
  // The homepage has no names to show, and does not load the list either.
  expect(read('../src/custom/custom.tsx')).toContain("import '../hand/names.css'");
  expect(read('../src/main.tsx')).not.toContain('names.css');
});
test('完整的字体写在前面、不限范围：起名用到生僻的字才下载，字形不变', () => {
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
