import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { answer, openers, places, support } from '../src/chat/lines.ts';

// The same examples that the chat is tested with.
const danger: Record<string, string[]> = JSON.parse(
  readFileSync(new URL('../../../packages/core/tests/distress.json', import.meta.url), 'utf8')
);

describe('试聊台词', () => {
  test('有人可能有危险时给求助信息，不接玩笑', () => {
    expect([...danger.crisis!, ...danger.unsure!].filter(said => answer(said, 0) !== support)).toEqual([]);
    expect(support.text).toContain('紧急服务');
  });
  test('平常的话不会得到求助信息', () => {
    expect([...danger.ordinary!, ...openers].filter(said => answer(said, 0) === support)).toEqual([]);
  });
  test('问到哪一类，就指向哪一类', () => {
    const go = (said: string) => answer(said, 0).go;
    expect(go('有什么衣服？')).toBe('wardrobe');
    expect(go('手表怎么充电')).toBe('shells');
    expect(go('能做成我家的猫吗？')).toBe('custom');
    expect(go('你的朋友是谁')).toBe('friends');
    expect(go('多少钱')).toBe('products');
    expect(Object.values(places).every(({ to }) => /^\/(#\w+|custom)$/.test(to))).toBe(true);
  });
  test('被问到是不是真人时说明自己是 AI 和预设台词', () => {
    for (const said of ['你是真人吗', '你是不是AI']) expect(answer(said, 0).text).toMatch(/AI.*台词/);
  });
  test('同一句话问两次，答得不一样', () => {
    expect(answer('你是谁？', 0).text).not.toBe(answer('你是谁？', 1).text);
  });
});
