import { expect, test } from 'vitest';
import { devicesCopy } from '../src/devices-copy.ts';

// MOMO-US-601, 621, 624. What a user agrees to before a device may listen is the same in both languages.
test('both languages carry the same fields, none empty', () => {
  const shape = (value: unknown): unknown =>
    typeof value === 'string'
      ? 'text'
      : typeof value === 'function'
        ? shape(value('X'))
        : Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, shape(v)]));
  expect(shape(devicesCopy.en)).toEqual(shape(devicesCopy['zh-CN']));
  const strings = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : typeof value === 'function'
        ? strings(value('X'))
        : Object.values(value as object).flatMap(strings);
  for (const copy of Object.values(devicesCopy))
    for (const text of strings(copy)) expect(text.trim().length).toBeGreaterThan(1);
});

test('the terms name who gets the recordings, bystanders, defaults, spoken notices and adults', () => {
  const zh = devicesCopy['zh-CN'].link.terms('阿里云百炼').join('');
  for (const part of ['阿里云百炼', '听出你的语气', '不会保存', '旁边的人', '默认不记', '求助提示', '成年人'])
    expect(zh).toContain(part);
  const en = devicesCopy.en.link.terms('Alibaba Cloud Model Studio').join(' ');
  for (const part of [
    'Alibaba Cloud Model Studio',
    'tone of voice',
    'not kept',
    'people nearby',
    'by default',
    'Help',
    'adults'
  ])
    expect(en).toContain(part);
  // MOMO-US-021：自己的服务也可能听出语气，同样要说清楚，只是没有发给别人。
  const own = devicesCopy['zh-CN'].link.terms(undefined).join('');
  expect(own).toMatch(/听出你的语气.*录音和语气都不会保存/);
  expect(own).not.toMatch(/发给/);
  const ownEn = devicesCopy.en.link.terms(undefined).join(' ');
  expect(ownEn).toMatch(/tone of voice.*not kept/);
  expect(ownEn).not.toMatch(/go to/);
});
