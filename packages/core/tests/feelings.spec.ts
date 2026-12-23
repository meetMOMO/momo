import { expect, test } from 'vitest';
import { baseline, emotion, localReply } from '../dist/index.js';

const tones = (input: string) => {
  const state = emotion(input, baseline, 0);
  return { state: state.tone, reply: localReply(input, state.tone).tone };
};

test.each([
  '我好崩溃',
  '好烦啊，周末还要加班',
  '气死我了',
  '我真的好委屈',
  '感觉自己很没用',
  '我快疯了，要不要跟她摊牌？',
  'I feel awful about it.'
])('005 · 没有「难过」一类词的直接感受，当轮和状态都按难过处理 %s', input =>
  expect(tones(input)).toEqual({ state: 'gentle', reply: 'gentle' })
);

test.each([
  '分手了',
  '我和男朋友分手了',
  '我被裁员了怎么办？',
  '今天被领导骂了',
  '面试挂了',
  '我考研没考上',
  '我妈住院了',
  '我家猫走丢了',
  '我睡不着',
  '升职了，但是和女朋友分手了',
  'I got fired today',
  'We broke up',
  'My dad is in the hospital'
])('005 · 难事只让当轮温和，不替用户断定情绪 %s', input =>
  expect(tones(input)).toEqual({ state: 'warm', reply: 'gentle' })
);

test.each([
  '我升职了',
  '考过了！',
  '我拿到offer了',
  '我被录取了',
  '我找到工作了',
  '房子租好了',
  '我终于毕业了',
  'I got promoted',
  'I finally passed my exam'
])('005 · 喜讯当轮明快，同样不写入状态 %s', input => expect(tones(input)).toEqual({ state: 'warm', reply: 'bright' }));

test.each([
  '他被裁员了',
  '我朋友分手了',
  '朋友最近很惨，被裁员了',
  '我同事升职了',
  '如果分手了怎么办',
  '分手了吗？',
  '我在看《分手了》',
  '终于分手了',
  '没那么烦了',
  '我不生气',
  '麻烦你了',
  '系统又崩溃了',
  '我先挂了',
  '我没用过这个',
  '我妈在住院部上班',
  '我爸出院了',
  '没拿到offer',
  '我拿到offer了，但是家里不同意',
  '我已经毕业了',
  'I graduated in June.',
  'I won’t go',
  "I won't go",
  'My friend got fired'
])('005 · 他人、假设、否定、疑问和同形词保持中性 %s', input =>
  expect(tones(input)).toEqual({ state: 'warm', reply: 'warm' })
);

test('005 · 倾听中提到的好结果是经过，不结束倾听，也不庆祝', () => {
  const requested = { input: '先听我说', ageMs: 60_000 };
  expect(localReply('后来我被录取了', 'warm', [requested])).toEqual({ tone: 'gentle', mode: 'listen' });
});
