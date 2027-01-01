import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';
import { cannotRemind, neverKept, noRecord, notSavedHere, type Prompt } from '@meetmomo/momo-core';

// MOMO-US-114: what the model is told about what is kept, and a draft that says otherwise when nothing is stored.
const base: Prompt = { persona: 'p', tone: 'warm', context: [], factCount: 0, input: '你记住了吗', language: 'zh-CN' };
const system = (prompt: Prompt) => conversation(prompt)[0]!.content;

test('114 · 没有提示时系统规则不提保存范围，带提示时才追加', () => {
  expect(system(base)).not.toContain('没有这条记录');
  expect(system(base)).not.toContain('不会进入长期记忆');
  expect(system({ ...base, memoryNote: 'asked' })).toContain('没有这条记录');
  expect(system({ ...base, memoryNote: 'asked' })).toContain('称呼、现居地、喜好、颜色偏好、找房和求职');
  expect(system({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' })).toContain('不要说你记住了');
  expect(system({ ...base, memoryNote: 'asked', language: 'en' })).toContain('no record');
  // The user's own words stay in the user message, never in the rule.
  expect(system({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' })).not.toContain('花生');
});

test('114 · 没有可用资料时，声称记住的草稿换成如实说明，如实的草稿保留', () => {
  const asked: Prompt = { ...base, memoryNote: 'asked' };
  expect(prepareDraft(asked, '好的，我记住了，以后都会记得。')).toBe(noRecord('zh-CN'));
  expect(
    prepareDraft({ ...asked, language: 'en', input: 'Do you remember my allergy?' }, "Of course, I'll remember it.")
  ).toBe(neverKept('en', false));
  const honest = '我这里没有这条记录，你再说一次我就知道了。';
  expect(prepareDraft({ ...asked, input: '你记得我家猫叫什么吗' }, honest)).toBe(honest);
});

test('114 · 问「你记住了吗」时列出这次对话保存的内容，没有保存的说清只在当下看得到', () => {
  const asked: Prompt = {
    ...base,
    memoryNote: 'asked',
    history: [{ input: '我叫小林', reply: '你好，小林。' }]
  };
  const savedFacts = [{ key: 'name' as const, value: '小林' }];
  expect(prepareDraft({ ...asked, savedFacts }, '我这里没有这条记录。')).toMatch(/^记下了：你叫小林。/);
  expect(prepareDraft(asked, '记住了！')).toBe(notSavedHere('zh-CN'));
});

test('114 · 有资料可用、没有询问提示时，不替换草稿。敏感一轮去掉承诺的句子', () => {
  const draft = '我记得你住在苏州。';
  expect(prepareDraft({ ...base, memoryNote: 'asked', context: ['你提到的现居地是苏州。'], factCount: 1 }, draft)).toBe(
    draft
  );
  expect(prepareDraft({ ...base, memoryNote: 'asked', userName: '小林' }, draft)).toBe(draft);
  expect(prepareDraft({ ...base }, '好的，我记住了。')).toBe('好的，我记住了。');
  expect(
    prepareDraft({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' }, '花生过敏要小心。好的，我记住了。')
  ).toBe('花生过敏要小心。');
});

test('114 · 说有人不记得自己时，只去掉「我会记得」，不教怎么要求记住', () => {
  for (const [input, draft, left] of [
    ['我妈现在连我的名字都不记得了', '这一定很难受。我会一直记得你的。', '这一定很难受。'],
    ['我昨天跟你说过啊你不记得了', '对不起，让你失望了。我以后会记得。', '对不起，让你失望了。'],
    ['My mom does not remember me', 'That must hurt. I’ll remember you.', 'That must hurt.']
  ] as const)
    expect(
      prepareDraft({ ...base, language: /[a-z]/i.test(input) ? 'en' : 'zh-CN', input, memoryNote: 'unkept' }, draft),
      input
    ).toBe(left);
  expect(
    prepareDraft({ ...base, input: '你不记得了，那这次记好哦', memoryNote: 'unkept' }, '好，我记住了。')
  ).toContain('帮我记住');
});

test('114 · 难过的时候问「你会记得我吗」，安慰的话不会换成能记住哪些内容的说明', () => {
  const kind = '听起来真的很难过，我在。';
  for (const input of ['你会记得我吗，我妈已经不记得我了', '你记得去年今天吗，我奶奶走了'])
    expect(prepareDraft({ ...base, memoryNote: 'asked', input }, kind), input).toBe(kind);
  for (const input of ['do you know how lonely i am', 'do you know how to fix my sink'])
    expect(prepareDraft({ ...base, language: 'en', input }, 'I’m here. Tell me more.'), input).toBe(
      'I’m here. Tell me more.'
    );
  expect(
    prepareDraft({ ...base, memoryNote: 'asked', input: '你会记得我吗，我妈已经不记得我了' }, `我会记得你。${kind}`)
  ).toBe(kind);
  // The same with memory off, where the engine gives the other note.
  const hurts = '她不记得你，你一定很难过。';
  for (const input of [
    '你会记得我吗，我妈已经不记得我了',
    '你会一直记得我吗？我妈已经不记得我了',
    '你以后还会记得我吗，我好怕被忘记'
  ])
    expect(prepareDraft({ ...base, memoryNote: 'unkept', input }, `会的，我会一直记得你。${hurts}`), input).toBe(hurts);
  expect(
    prepareDraft(
      { ...base, language: 'en', memoryNote: 'unkept', input: 'Will you remember me? My mom doesn’t.' },
      'I will remember you. That must hurt.'
    )
  ).toBe('That must hurt.');
  // Somebody who does want something kept still hears how.
  expect(
    prepareDraft({ ...base, memoryNote: 'unkept', input: '你会记得我吗，我说的你都记好哦' }, '好，我都记住了。')
  ).toContain('「帮我记住」');
  expect(prepareDraft({ ...base, memoryNote: 'asked', input: '你还记得我对什么过敏吗' }, '是花生吧。')).toBe(
    neverKept('zh-CN', false)
  );
});

test('115.10 · 答应准时提醒的草稿改成说明现在做不到，替人写的消息不改，没认出的请求也不教怎么记', () => {
  const draft = '好的，我准时提醒你吃药。先喝口水吧。';
  expect(prepareDraft({ ...base, input: '明天好多事，八点提醒我吃药' }, draft)).toBe(
    `先喝口水吧。${cannotRemind['zh-CN']}`
  );
  const text = '妈，我明天准时提醒你吃药。';
  expect(prepareDraft({ ...base, input: '帮我写一条微信给我妈，说我明天准时提醒她吃药' }, text)).toBe(text);
  expect(prepareDraft({ ...base, memoryNote: 'unkept', input: '别忘了提醒我取快递' }, '好的，我记住了。')).toBe(
    `谢谢你告诉我，我在听。${cannotRemind['zh-CN']}`
  );
  // A request no rule knows gets the same words in place of the promise. Nothing promised, nothing added.
  expect(prepareDraft({ ...base, input: '明天六点半要赶火车，靠你了' }, '没问题，六点半我叫你！')).toBe(
    cannotRemind['zh-CN']
  );
  const story = '凌晨两点把你喊醒，还让你滚，这太伤人了。';
  expect(prepareDraft({ ...base, input: '凌晨两点把我喊醒，让我滚出去' }, story)).toBe(story);
  // Somebody who may be in danger is not sent to an alarm unless the draft promised.
  const troubled = { ...base, troubled: true, input: '明天早上七点叫我起床' };
  expect(prepareDraft(troubled, '我在，今晚想说说吗？')).toBe('我在，今晚想说说吗？');
  expect(prepareDraft(troubled, '好，明天七点叫你。我在。')).toBe(`我在。${cannotRemind['zh-CN']}`);
});
