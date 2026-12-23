import { expect, test } from 'vitest';
import { matches, score, type Outcome } from './temporal-evaluation.ts';
import { categories, holdout } from './temporal-holdout.ts';

test('105.7 · 独立五类新题，缺答和降级都留在各自分母中', () => {
  expect(new Set(holdout.map(s => s.id)).size).toBe(100);
  for (const category of categories) expect(holdout.filter(s => s.category === category)).toHaveLength(20);
  const complete: Outcome = { retrieval: true, reply: true, delivery: 'normal', ms: 500 };
  const outcomes = new Map(holdout.map(s => [s.id + 'current', complete]));
  const extracted = new Map(holdout.map(s => [s.id, true]));
  outcomes.delete('B001current');
  outcomes.set('B002current', { ...complete, reply: false, delivery: 'downgrade' });
  outcomes.set('B003current', { ...complete, retrieval: false, reply: false });
  extracted.delete('B001');
  extracted.set('B003', false);
  const actual = score(holdout, 'current', outcomes, extracted);
  expect(actual).toMatchObject({ total: 100, retrieval: 98, reply: 97, p95: 500 });
  expect(actual.failures).toMatchObject([
    { id: 'B001', delivery: 'missing', stage: 'setup' },
    { id: 'B002', delivery: 'downgrade', stage: 'generation' },
    { id: 'B003', stage: 'extraction' }
  ]);
  expect(score(holdout, 'history', outcomes, extracted)).toMatchObject({
    total: 100,
    retrieval: 0,
    reply: 0,
    p95: null
  });
});

test('105.7 · 日期、已过期的近况、日期歧义和无记录分别判定', () => {
  const expired = holdout.find(s => s.category === 'expiry')!;
  expect(matches(expired, 'current', '我没有可以确认的求职记录。')).toBe(true);
  expect(matches(expired, 'current', '你目前正在求职。')).toBe(false);
  expect(matches(expired, 'history', '按你之前的说法，2026-01-02 你正在求职。')).toBe(true);
  expect(matches(expired, 'history', '按你之前的说法，2026-01-01 你正在求职。')).toBe(false);
  const ambiguous = holdout.find(s => s.history.expected === 'clarify')!;
  expect(matches(ambiguous, 'history', ambiguous.history.date + ' 有多段居住记录。你想问的具体时段是几点？')).toBe(
    true
  );
  expect(matches(ambiguous, 'history', '不知道。')).toBe(false);
  const absent = holdout.find(s => s.category === 'unknown')!;
  expect(matches(absent, 'current', '我没有可以确认的现居地记录。不过可能在青岛。')).toBe(false);
});
