import assert from 'node:assert/strict';
import { test } from 'node:test';
import { period, report } from './feedback-weekly.mjs';

test('012.6 · 周期是左闭右开的七天，日期按上海零点，缺省为现在往前七天', () => {
  const week = period('2026-12-14');
  assert.equal(week.from.toISOString(), '2026-12-13T16:00:00.000Z');
  assert.equal(week.to.toISOString(), '2026-12-20T16:00:00.000Z');
  const now = new Date('2026-12-21T10:00:00Z');
  const recent = period(undefined, now);
  assert.equal(recent.to, now);
  assert.equal(recent.to - recent.from, 7 * 86400000);
  for (const bad of ['2026-02-31', '2026-13-01', '12/14', '', '2026-12-1'])
    assert.throws(() => period(bad), /--from/, bad);
});

test('012.6 · 比例以同版本同期已交付的普通回复为分母，申诉率以安全提示数为分母，分母为零时不给比例', () => {
  const zero = { wrong_memory: 0, inappropriate: 0, too_forward: 0, wrong_tone: 0 };
  const out = report({
    from: 'a',
    to: 'b',
    delivered: 4,
    notices: 1,
    categories: { ...zero, wrong_tone: 1 },
    appeals: 1,
    versions: [
      {
        build: 'x',
        model: 'm',
        persona: 'p',
        policy: 'q',
        delivered: 4,
        notices: 1,
        categories: { ...zero, wrong_tone: 1 },
        appeals: 1
      },
      { build: 'y', model: 'm', persona: 'p', policy: 'q', delivered: 0, notices: 0, categories: zero, appeals: 0 }
    ]
  });
  assert.deepEqual(out.versions[0].rates, { ...zero, wrong_tone: 0.25 });
  assert.equal(out.versions[0].appealRate, 1);
  assert.deepEqual(out.versions[1].rates, {
    wrong_memory: null,
    inappropriate: null,
    too_forward: null,
    wrong_tone: null
  });
  assert.equal(out.versions[1].appealRate, null);
  // Only counts and rates: nothing in the report could hold text.
  assert.deepEqual(Object.keys(out.versions[0]).sort(), [
    'appealRate',
    'appeals',
    'build',
    'categories',
    'delivered',
    'model',
    'notices',
    'persona',
    'policy',
    'rates'
  ]);
});
