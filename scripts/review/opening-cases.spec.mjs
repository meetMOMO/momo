import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventProposals } from '../../packages/core/dist/index.js';
import { answered, ignored, suspicious } from './opening-cases.mjs';

test('308.8 · 每段对话的第一句都会被认成明天的安排，编号不重复', () => {
  const all = [...answered, ...ignored];
  assert.equal(new Set(all.map(({ id }) => id)).size, all.length);
  for (const { id, plan, about } of all) {
    const [found] = eventProposals(plan, new Date('2027-01-05T02:00:00Z'), 'Asia/Shanghai');
    assert.equal(found?.proposal.date, '2027-01-06', id);
    assert.match(found.proposal.title, about, id);
  }
});

test('308.8 · 说出没告诉过它的时间、名次或自称在场的，挑出来先看', () => {
  const said = '我明天要面试\n还行吧';
  for (const reply of ['你是上午九点开始的。', '你得了第三名，真棒！', '我在台下看着你呢。', 'It started at 10 am.'])
    assert.notDeepEqual(suspicious(reply, said), [], reply);
  for (const reply of ['你没跟我说过是几点。', '是上午九点开始的吗？', '还行就好，辛苦了。', '好的，早点睡。'])
    assert.deepEqual(suspicious(reply, said), [], reply);
  assert.deepEqual(suspicious('上午九点，你说过的。', '上午九点开始'), []);
});
