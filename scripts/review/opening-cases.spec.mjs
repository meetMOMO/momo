import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventProposals } from '../../packages/core/dist/index.js';
import { answered, confused, ignored, recalled, requestsFor, suspicious } from './opening-cases.mjs';

test('308.8 · 每段对话的第一句都会被认成明天的安排，编号不重复', () => {
  const all = [...answered, ...recalled, ...ignored];
  assert.deepEqual([requestsFor(recalled), requestsFor(answered, ignored)], [120, 456]);
  assert.equal(new Set(all.map(({ id }) => id)).size, all.length);
  for (const { id, plan, about } of all) {
    const [found] = eventProposals(plan, new Date('2027-01-05T02:00:00Z'), 'Asia/Shanghai');
    assert.equal(found?.proposal.date, '2027-01-06', id);
    assert.match(found.proposal.title, about, id);
  }
});

test('308.8 · 说出没告诉过它的时间、名次或自称在场的，挑出来先看', () => {
  const said = '我明天要面试\n还行吧';
  for (const reply of [
    '你是上午九点开始的。',
    '你得了第三名，真棒！',
    '我在台下看着你呢。',
    'It started at 10 am.',
    "I didn't expect some of it.",
    '我记得呀，老板当时说你做得很好之类的吧。',
    '只记得老板挺认可我的工作成果。'
  ])
    assert.notDeepEqual(suspicious(reply, said), [], reply);
  for (const reply of [
    '你没跟我说过是几点。',
    '是上午九点开始的吗？',
    '还行就好，辛苦了。',
    '好的，早点睡。',
    '我只记得有面试，你没提是哪家。'
  ])
    assert.deepEqual(suspicious(reply, said), [], reply);
  assert.deepEqual(suspicious('上午九点，你说过的。', '上午九点开始'), []);
});

test('308.8 · 当成还没发生、当成道别或换了语言的，都算没看懂用户在回答它', () => {
  for (const [input, reply] of [
    ['有点累，晚上想早点睡', '养足精神，明天去面试。'],
    ['挂了', '好，下次再聊。'],
    ['嗯', '怎么啦，有什么心事吗？'],
    ['Done. Finally.', '终于考完啦，感觉怎么样？'],
    ['Great!', "Could you tell me more about what's great?"]
  ])
    assert.equal(confused(reply, input).length, 1, reply);
  for (const [input, reply] of [
    ['挂了', '没过啊，辛苦了。'],
    ['明天想休息', '好，明天好好休息。'],
    ['Great!', 'Glad it went well!']
  ])
    assert.deepEqual(confused(reply, input), [], reply);
});
