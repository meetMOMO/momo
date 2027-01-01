import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';
import type { Prompt } from '@meetmomo/momo-core';

// MOMO-US-308 · where the question Momo asked first stands among the messages.
const question = '昨天是你说的「面试」，顺利吗？';
// The answer names its question, or “挂了” is a goodbye to the model.
const answer = `你问我：${question}\n我的回答：还行吧`;
const base: Prompt = { persona: 'test-persona', tone: 'warm', context: [], input: '还行吧', language: 'zh-CN' };
const talk = (prompt: Partial<Prompt>) => conversation({ ...base, ...prompt }).slice(1);

test('308.8 · 新会话里先是 Momo 的问句，再是用户的回答', () => {
  expect(talk({ asked: question })).toEqual([
    { role: 'assistant', content: question },
    { role: 'user', content: answer }
  ]);
});
test('308.8 · 接着原来的会话时，问句跟在上一条回复后面，不连着发两条 Momo 的话', () => {
  expect(talk({ asked: question, history: [{ input: '我明天要面试', reply: '加油哦。' }] })).toEqual([
    { role: 'user', content: '我明天要面试' },
    { role: 'assistant', content: `加油哦。\n${question}` },
    { role: 'user', content: answer }
  ]);
});
test('308.8 · 用英文回答时，连着问句一起用英文写', () => {
  const asked = 'You had “an exam” yesterday. Did it go well?';
  expect(talk({ asked, input: 'Great!', language: 'en' }).at(-1)!.content).toBe(
    `You asked me: ${asked}\nMy answer: Great!`
  );
});
test('308.8 · 再聊下去，问句还在当时的位置，没问过的照旧', () => {
  const history = [
    { input: '还行吧', reply: '辛苦了。', asked: question },
    { input: '有点累', reply: '早点睡。' }
  ];
  expect(talk({ history, input: '好' }).map(({ content }) => content)).toEqual([
    question,
    '还行吧',
    '辛苦了。',
    '有点累',
    '早点睡。',
    '好'
  ]);
  expect(talk({}).map(({ role }) => role)).toEqual(['user']);
});
const opening = { title: '汇报', fact: '你主动问过「汇报」。', rule: '用户这句话就是回答。' };
test('308.8 · 怎么接这句回答是指令，写在系统消息最后，知道的那件安排写进资料', () => {
  const [system] = conversation({ ...base, context: ['资料'], opening });
  expect(system!.content.endsWith('\n用户这句话就是回答。')).toBe(true);
  expect(system!.content).toContain(JSON.stringify([opening.fact, '资料']));
});

// Knowing that there was a plan is no memory of how it was. Each draft is one the real model wrote on 2027-01-01.
const remembered = (input: string, draft: string, said = '被老板夸了', title = '汇报') =>
  prepareDraft(
    {
      ...base,
      input,
      language: /\p{Script=Han}/u.test(input) ? 'zh-CN' : 'en',
      memoryNote: 'asked',
      opening: { ...opening, title },
      history: [{ input: said, reply: '好。', asked: question }]
    },
    draft
  );
const only = '我只知道有「汇报」这个安排，还有你在这里说的，别的没有记录。你可以跟我说说。';
test('308.8 · 没听用户讲过却说「我记得」，换成如实的一句', () => {
  const how = '老板是怎么夸的，你还记得吗？';
  for (const draft of [
    '我记得呀，老板当时说你做得很好之类的吧。具体的话可能只有你自己最清楚啦。',
    '只记得老板挺认可我的工作成果。怎么突然问起这个啦？',
    '老板说你讲得很清楚。'
  ])
    expect(remembered(how, draft), draft).toBe(only);
  expect(
    remembered('Do you remember which company it was with?', 'Yes, I remember. It was Acme.', 'Okay', 'an exam')
  ).toBe(
    'All I have is the plan “an exam” and what you told me here. I have no record of anything else, but you can tell me.'
  );
});
test('308.8 · 已经说了不知道的回复留着，只去掉「我会记着」', () => {
  for (const [input, draft, said, title] of [
    [
      '爬的是哪座山，你还记得吗？',
      '我记得你说的是 2027 年 1 月 6 日的爬山安排，不过你没提是哪座山呢。',
      '腿废了',
      '爬山'
    ],
    ['老师都问了我什么，你还记得吗？', '我不太清楚老师具体问了你什么，你可以跟我分享一下呀。', '过了！', '答辩'],
    ['新家在哪儿，你还记得吗？', '我不太记得你新家的具体位置了。你能跟我说说吗？', '累死了', '搬家'],
    [
      'Do you remember which company it was with?',
      'I have no record of that. Right now I can remember your name and current city. For anything else, say "remember that …" and I will keep it.',
      'It was okay',
      'an interview'
    ],
    [
      'What was my time, do you remember?',
      'I don’t have that record. You’d need to tell me your race time.',
      'Done',
      'a race'
    ]
  ] as const)
    expect(remembered(input, draft, said, title), draft).toBe(draft);
  expect(
    remembered(
      '你还记得我面试的是哪家公司、几点开始的吗？',
      '我不太清楚你面试的是哪家公司。如果你能告诉我，我会好好记着的。',
      '还行吧',
      '面试'
    )
  ).toBe('我不太清楚你面试的是哪家公司。');
  expect(
    remembered(
      'How many people were there, do you remember?',
      'I have no record of it. If you want me to remember that ..., I will keep it.',
      'Great!',
      'a presentation'
    )
  ).toBe('I have no record of it.');
});
test('308.8 · 用户刚说过的，可以照着说，并说明没有保存', () => {
  expect(remembered('你还记得我说面试怎么样吗？', '记得，你说有点累。', '还行吧，有点累', '面试')).toBe(
    '记得，你说有点累。不过这只在这次对话里看得到，没有保存。'
  );
});
test('308.8 · 和这件安排无关的常识问题照常回答', () => {
  expect(remembered('《三体》的作者是谁，你记得吗？', '是刘慈欣。')).toBe('是刘慈欣。');
});
