import { expect, test } from 'vitest';
import { voiceEnds, voiceProblems } from '@meetmomo/momo-contract/voice';
import { displayCopy } from '@meetmomo/momo-wording';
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

test('627.1 · 旧安卓要位置权限时，两种语言都说清楚 Momo 不读取位置', () => {
  for (const [{ display }, not] of [
    [appCopy['zh-CN'], '不读取你的位置'],
    [appCopy.en, 'does not read your location']
  ] as const)
    for (const said of [display.oldAndroid, display.location]) expect(said).toContain(not);
  // The page is for phones here, so it never sends anybody to a browser.
  for (const { display } of Object.values(appCopy)) expect(display.unsupported).not.toMatch(/Chrome|浏览器/);
  // One word for each step of a row of choices: the display counts from 0 to 3.
  for (const { screen } of Object.values(displayCopy)) {
    expect(screen.volumes).toHaveLength(4);
    expect(screen.sleeps).toHaveLength(4);
  }
});

test('612 · 「把回复念出来」写明在手机上只管通话，打字聊天不念，网页、手表和小智设备也用它', () => {
  const receiver = 'MiniMax (https://api.minimax.test/v1)';
  for (const [{ speech }, here, elsewhere] of [
    [appCopy['zh-CN'], /^在手机上只管通话，打字聊天不会念。/, /网页、手表和小智设备也用这个开关/],
    [
      appCopy.en,
      /^On the phone this is for voice calls\. Replies in a typed chat are not read\./,
      /page, the watch and Xiaozhi devices use the same/
    ]
  ] as const) {
    for (const hint of [speech.hint(), speech.hint(receiver)]) {
      expect(hint).toMatch(here);
      expect(hint).toMatch(elsewhere);
    }
    expect(speech.hint(receiver)).toContain(receiver);
    expect(speech.hint()).not.toMatch(/undefined|发给|sent to/);
  }
});

test('609.7 · 手表登录不成时，不让通过 Apple 注册的人去输口令，他们没有', () => {
  for (const [{ watch }, password, order] of [
    [appCopy['zh-CN'], /有口令的账号/, /请.*输账号和口令/],
    [appCopy.en, /account (?:that has|with) a password/, /[Tt]ype your account/]
  ] as const)
    for (const said of [watch.failures.watch_too_many, watch.failures.watch_server_outdated]) {
      expect(said).toMatch(password);
      expect(said).not.toMatch(order);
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
