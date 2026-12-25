import { expect, test } from 'vitest';
import { voiceEnds, voiceProblems } from '@meetmomo/momo-contract/voice';
import { appCopy } from '../src/copy.ts';
import { phoneParts } from '../src/phones.ts';

const shape = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.length
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]))
      : typeof value;

test('两种语言的文案逐项对应，通话的每个代码都有说法', () => {
  expect(shape(appCopy.en)).toEqual(shape(appCopy['zh-CN']));
  for (const { call } of Object.values(appCopy)) {
    expect(Object.keys(call.problems)).toEqual(expect.arrayContaining(Object.keys(voiceProblems)));
    expect(Object.keys(call.ends)).toEqual(expect.arrayContaining(Object.keys(voiceEnds)));
  }
});

test('求助提示里的电话能点，年份和日期不能', () => {
  const phones = (text: string) => phoneParts(text).flatMap(({ phone }) => phone ?? []);
  expect(phones('请拨打 12356，或者 400-161-9995。')).toEqual(['12356', '4001619995']);
  expect(phones('Call 988 now. From abroad: +86 10 8295 1332')).toEqual(['988', '+861082951332']);
  expect(phones('2026-12-24 核对过，2026年，2026 年 12 月，24 小时，12/24/2026')).toEqual([]);
  const text = '拨打 110。';
  expect(
    phoneParts(text)
      .map(({ text }) => text)
      .join('')
  ).toBe(text);
});
