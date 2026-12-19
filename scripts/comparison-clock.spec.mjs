import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendar, clockComplete, matchesClock } from './comparison-clock.mjs';

const context = '- **Local time**: Tuesday, December 1, 2026 at 12:00 PM GMT+8';
const compiled = '- System prompt last recompiled: 2026-12-01 04:00:00 AM UTC+0000';
function frame(metadata, system = '', text = '你好') {
  return {
    input: [
      { role: 'developer', content: [{ text: system }] },
      { role: 'user', content: [{ text: metadata }, { text }] }
    ]
  };
}
test('208 · 逐轮核对 SDK 原生时间和分类器编译时间，正文不能替代缺失的时间证据', () => {
  assert.equal(new Date(calendar.instant).toISOString(), '2026-12-01T04:00:00.000Z');
  assert.equal(calendar.zone, 'Asia/Shanghai');
  assert.ok(matchesClock(frame(context)));
  assert.ok(matchesClock(frame(context, 'LESS_QUESTIONS\n' + compiled)));
  assert.ok(!matchesClock(frame(context, 'LESS_QUESTIONS')));
  assert.ok(!matchesClock(frame('', '', context)));
  assert.ok(!matchesClock(frame(context + '\n' + context)));
  assert.ok(!matchesClock(frame(context.replace('GMT+8', 'UTC'))));
  assert.ok(!matchesClock(frame(context.replace('12:00', '12:01'))));
  assert.ok(!matchesClock(frame(context, compiled.replace('04:00:00', '04:00:01'))));
});

test('208 · 缺少建档、对照、分类、审核或有重复调用时，不能采纳', () => {
  for (const [group, chat, checked] of [
    ['A', 140, 140],
    ['B', 110, 110],
    ['C', 110, 138]
  ]) {
    const attempts = { screening: chat, review: chat, [group === 'A' ? 'generation' : 'sdk']: checked };
    assert.ok(clockComplete({ group, checked, attempts }));
    assert.ok(!clockComplete({ group, checked: checked - 1, attempts }));
    for (const [key, value] of Object.entries(attempts)) {
      for (const delta of [-1, 1])
        assert.ok(!clockComplete({ group, checked, attempts: { ...attempts, [key]: value + delta } }));
    }
  }
});
