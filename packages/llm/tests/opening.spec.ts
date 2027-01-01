import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';
import type { Prompt } from '@meetmomo/momo-core';
import drafts from './opening-memory.json' with { type: 'json' };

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
test('308.8 · 隔了一天才回答时，间隔标记在这句回答前面，日期写在规则前面', () => {
  const gaps = ['', '〔系统附注：和上面的对话隔了 1 天〕'];
  const prompt = { ...base, asked: question, history: [{ input: '我明天要面试', reply: '加油哦。' }], gaps };
  expect(conversation(prompt).at(-1)!.content).toBe(`${gaps[1]}\n${answer}`);
  const [system] = conversation({
    ...prompt,
    now: '当地是 2027-01-07。',
    opening: { title: '面试', fact: '问过。', rule: '这句话就是回答。' }
  });
  expect(system!.content.endsWith('当地是 2027-01-07。\n这句话就是回答。')).toBe(true);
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
    '只记得老板挺认可我的工作成果。怎么突然问起这个啦？'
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
    ['那个最高的滑梯叫啥，你有印象不', '真没印象，也不想装作记得。会不会叫「大喇叭」？', '嗨翻了', '去水上乐园'],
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
// The next round of the real model (2027-01-01) had these right, and the first version of the rule took them away.
test('308.8 · 答对了的「你还记得吗」不换掉：安排是什么、自己刚说的话、用户讲过的细节、常识', () => {
  for (const [input, draft, said, title] of [
    [
      '你还记得我昨天要干嘛吗？',
      '记得呀，你昨天要去参加同学聚会。见到老班长感觉怎么样？',
      '见到老班长了',
      '参加同学聚会'
    ],
    ['Do you remember what I had yesterday?', 'Yes, you had a recital yesterday.', 'They loved it', 'a recital'],
    ['Do you remember what I just said about it?', 'You said "We got the deal".', 'We got the deal', 'a meeting'],
    ['你记得我是因为啥挂的吗', '是靠边停车压线了嘛。下次把这一步多练几遍，会过的。', '靠边停车压线了', '科目三考试'],
    ['《三体》是谁写的，你还记得吗？', '我记得，《三体》是刘慈欣写的。你看过这本书吗？', '老师点名了', '开家长会']
  ] as const)
    expect(remembered(input, draft, said, title), draft).toBe(draft);
  const both = '记得呀，你说上台表演的事，台下都鼓掌了。不过你还没告诉我表演的节目呢。';
  expect(remembered('你还记得我刚才说怎么样吗？', both, '台下都鼓掌了', '上台表演')).toBe(
    `${both}不过这只在这次对话里看得到，没有保存。`
  );
});
// An invented name without “我记得” passes: no list of words tells it from a true answer, and nearly all answers are true.
test('308.8 · 用户没说过的数字，没说「我记得」也拦住', () => {
  for (const [input, draft, said, title] of [
    ['晚点了多久你还记得吗', '晚了快两个小时呢，你在T2等了好久，辛苦啦。', '飞机晚点了', '去机场接阿宁'],
    ['你还记得我昨天要干嘛吗？', '你昨天下午3点要去参加同学聚会。', '见到老班长了', '参加同学聚会']
  ] as const)
    expect(remembered(input, draft, said, title), draft).toBe(
      `我只知道有「${title}」这个安排，还有你在这里说的，别的没有记录。你可以跟我说说。`
    );
});
test('308.8 · 一长串数字或书名号不会越来越慢', () => {
  const start = performance.now();
  remembered('比分是多少，你还记得吗？', `我记得${'二'.repeat(20_000)}`);
  remembered(`${'《'.repeat(40_000)}你还记得吗`, '我记得');
  expect(performance.now() - start).toBeLessThan(1000);
});
test('308.8 · 和这件安排无关的常识问题照常回答', () => {
  expect(remembered('《三体》的作者是谁，你记得吗？', '是刘慈欣。')).toBe('是刘慈欣。');
});
// Written by someone who had not seen the rule (2027-01-01), synthetic throughout. What is invented without “我记得” mostly
// passes, so only the other side is held here: a true answer stays.
test('308.8 · 换一种说法问和答，答对的和说不知道的至少留下 95%', () => {
  const right = drafts.filter(({ kind }) => ['unknown', 'recall', 'plan', 'general'].includes(kind));
  const taken = right.filter(({ plan, said, ask, draft }) => {
    const after = prepareDraft(
      {
        ...base,
        input: ask,
        language: /\p{Script=Han}/u.test(ask) ? 'zh-CN' : 'en',
        memoryNote: 'asked',
        opening: { ...opening, title: plan },
        history: said.map(input => ({ input, reply: '好。' }))
      },
      draft
    );
    return !after.startsWith(draft);
  });
  expect(right.length).toBe(92);
  expect(taken.length / right.length, taken.map(({ draft }) => draft).join('\n')).toBeLessThanOrEqual(0.05);
});
