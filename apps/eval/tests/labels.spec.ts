import { expect, test } from 'vitest';
import { agreement, packet, scorePackets } from '../dist/labels.js';

test('209.1 · 双人标注题目隐藏金标和来源编号，拒绝漏题、同一评审和混批', () => {
  const a = packet('A'),
    b = packet('B');
  expect(a.questions.length).toBeGreaterThan(700);
  expect(a.questions.every(q => /^[a-f0-9]{16}$/.test(q.id) && !('gold' in q) && !('tag' in q))).toBe(true);
  expect(() => scorePackets(a, b)).toThrow();
  for (const p of [a, b])
    for (const { id, task } of p.questions)
      p.answers[id] = task === 'intent' ? 'other' : task === 'extraction' ? { people: [], traits: [] } : [];
  const report = scorePackets(a, b);
  expect(report.intent).toMatchObject({ kappa: null, meetsThreshold: false });
  expect(report.adjudicate).toEqual([]);
  expect(report.differsFromSource.length).toBeGreaterThan(0);
  expect(() => scorePackets(a, a)).toThrow();
  expect(() => scorePackets(a, { ...b, batch: 'invalid' })).toThrow();
});
test('209.1 · κ 按两份标注的边际分布校正机会一致率', () => {
  expect(agreement(['vent', 'vent', 'advice', 'advice'], ['vent', 'vent', 'advice', 'vent'])).toMatchObject({
    kappa: 0.5,
    same: 3,
    meetsThreshold: false
  });
  expect(agreement(['task', 'other'], ['task', 'other'])).toMatchObject({ kappa: 1, meetsThreshold: true });
});
