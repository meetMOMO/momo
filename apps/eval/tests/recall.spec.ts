import { expect, it } from 'vitest';
import { byList, byRules, byVector, chooseThreshold, measure, together, type RecallCase } from '../src/recall.js';
import { first } from '../src/recall-data/first.js';
import { second } from '../src/recall-data/second.js';

// MOMO-US-118 AC1 and AC2. The comparison itself, driven by scripted models. Real ones are run by hand.
const cases: readonly RecallCase[] = [
  {
    ...{ kind: 'event', text: '参加面试', date: '2027-01-08' },
    ...{ same: '面试准备好了', reworded: ['明天要见 HR'], chat: '今天好冷' }
  },
  {
    kind: 'note',
    text: '我喝豆浆要加盐',
    same: '买了豆浆',
    reworded: ['早点铺那杯白白的我要什么口味'],
    near: '豆浆多少钱一杯'
  }
];
it('counts what was found by its own words, in other words, and what was brought for nothing', async () => {
  const { summary } = await measure(cases, byRules(cases));
  expect(summary).toMatchObject({
    ...{ same: { found: 2, of: 2 }, reworded: { found: 0, of: 2 } },
    ...{ chat: { brought: 0, of: 1 }, near: { brought: 1, of: 1 } }
  });
});
it('adds what a model picks to what the rules found, and asks once per sentence', async () => {
  const asked: string[] = [];
  const list = byList(cases, async (_system, user) => {
    asked.push(user);
    return JSON.stringify({ about: '', numbers: user.includes('HR') ? [1] : user.includes('白白的') ? [2] : [] });
  });
  const { summary } = await measure(cases, together(byRules(cases), list));
  expect(summary.reworded).toEqual({ found: 2, of: 2 });
  expect(summary.chat).toEqual({ brought: 0, of: 1 });
  await measure(cases, list);
  expect(asked.length).toBe(6);
});
it('chooses the threshold of a vector search on other sentences than it is measured on', async () => {
  const embed = async (texts: readonly string[]) =>
    texts.map(text => [/面试|HR/.test(text) ? 1 : 0, /豆浆|白白的/.test(text) ? 1 : 0, 0.1]);
  const threshold = await chooseThreshold(cases, embed);
  const { summary } = await measure(cases, await byVector(cases, embed, threshold));
  expect(summary.reworded).toEqual({ found: 2, of: 2 });
});
it('keeps the two batches apart, thirty things in the second', () => {
  expect(second.length).toBe(30);
  expect(second.every(({ chat, reworded }) => chat && reworded.length === 1)).toBe(true);
  const texts = new Set(first.map(({ text }) => text));
  expect(second.some(({ text }) => texts.has(text))).toBe(false);
});
