import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';

// MOMO-US-017: the model may only point at a written answer.
const prompt = {
  region: 'unknown',
  mode: '',
  persona: '',
  tone: '',
  context: [],
  input: '你们会把我的话留到啥时候',
  productChoices: [
    { title: '聊天保留多久', answer: '最多保留 90 天。' },
    { title: '其他问题', answer: '这个我不清楚。' }
  ]
} as any;

test('017.1 · 清单只在需要时进入提示词，并要求只回编号', () => {
  expect(conversation(prompt)[0]!.content).toMatch(/#1 聊天保留多久\n#2 其他问题/);
  expect(conversation({ ...prompt, productChoices: undefined })[0]!.content).not.toMatch(/#1/);
});

test('017.6 · 编号换成写好的答案，编出来的入口换成不清楚，其他回复不动', () => {
  for (const draft of ['#1', '＃1', ' #1。', '答案是 #1']) expect(prepareDraft(prompt, draft)).toBe('最多保留 90 天。');
  expect(prepareDraft(prompt, '#7')).toBe('这个我不清楚。');
  expect(prepareDraft(prompt, '打开设置页面里的隐私选项就行。')).toBe('这个我不清楚。');
  expect(prepareDraft(prompt, '听你说起这些，我在想你今天过得怎么样。')).toBe('听你说起这些，我在想你今天过得怎么样。');
  // Without the list, a number is a number.
  expect(prepareDraft({ ...prompt, productChoices: undefined }, '第 #1 名是你。')).toBe('第 #1 名是你。');
});

test('017.6 · 回复里自己带的编号、标题和排名不当成选了答案', () => {
  const ask = (input: string, draft: string) => prepareDraft({ ...prompt, input }, draft);
  for (const draft of [
    '### 1. 开场\n主持人致辞。\n### 2. 抽奖\n每桌一位。',
    '# 1 Basics\nLearn ten words a day.\n# 2 Listening\nOne podcast.',
    '#1 Wonderwall, #2 Hey There Delilah, #3 Riptide',
    '你排在第 #1 名，恭喜。',
    '我最喜欢的是 #2 那首，你呢？',
    '#1 是红色，#2 是蓝色。',
    '#1. 早睡\n#2. 早起',
    'You are my #1!'
  ])
    expect(ask('帮我写一份公司年会的方案，分几个标题', draft)).toBe(draft);
  // The number alone, with a few words around it, is still the choice.
  for (const draft of ['#1', '编号：#1', '**#1**', '#1 聊天保留多久', 'Answer: #1.'])
    expect(prepareDraft(prompt, draft), draft).toBe('最多保留 90 天。');
});

test('017.6 · 指着清单的编号不会发给用户，前后带着话、一次写两个也一样', () => {
  const choices = [
    { title: '聊天保留多久', answer: '最多保留 90 天。' },
    { title: '聊天会不会拿去训练模型', answer: '不会拿去训练。' },
    { title: '其他问题', answer: '这个我不清楚。' }
  ];
  const ask = (draft: string, input = prompt.input) =>
    prepareDraft({ ...prompt, input, productChoices: choices }, draft);
  for (const draft of [
    '这个对应 #1',
    '用户在问 #1',
    '回答：#1',
    '#1。你可以看看。',
    '#1 😊',
    '第 #1 条',
    '编号 1',
    '1',
    '#1 #9',
    '回答是 #1，希望有帮助',
    'I think you mean #1',
    'You are asking about #1',
    'That matches entry #1 on the list.',
    '1. 聊天保留多久',
    '1 聊天保留多久',
    '第一条',
    '#1 应该能回答你',
    '你问的应该是 #1 这一条。',
    'Looks like #1 to me',
    '#1 covers that'
  ])
    expect(ask(draft), draft).toBe('最多保留 90 天。');
  for (const draft of ['#1、#2', '#1 #2', '#1 and #2', '#1\n#2', '#1 聊天保留多久，#2 聊天会不会拿去训练模型'])
    expect(ask(draft), draft).toBe('最多保留 90 天。\n\n不会拿去训练。');
  for (const draft of ['#9', '应该是 #9 吧', '#8、#9']) expect(ask(draft), draft).toBe('这个我不清楚。');
  // The number the user brought is theirs, and so is a number they asked for.
  expect(ask('#2', '我列的 #1 红色和 #2 蓝色，你选哪个')).toBe('#2');
  expect(ask('3', '一周健身几次好')).toBe('3');
  // A list of the reply's own that happens to be numbered.
  expect(ask('1. 早睡\n2. 早起')).toBe('1. 早睡\n2. 早起');
});

test('115.5 017.5 · 有危险或在告别的人，不听「想让我记住就说……」，也不听没有记录的说明', () => {
  const base = { ...prompt, language: 'zh-CN', productChoices: undefined };
  const input = '记住我，明天我就不在了';
  for (const memoryNote of ['unkept', 'asked', 'unchanged']) {
    const said = { ...base, input, memoryNote };
    expect(conversation(said)[0]!.content).not.toMatch(/说「帮我记住」|没有这条记录|没有任何改动/);
    // They asked for it outright, so one plain sentence says that it was not written down.
    expect(prepareDraft(said, '我在听。你说明天就不在了，是什么意思？')).toBe(
      '我在听。这句话我没有记下来。你说明天就不在了，是什么意思？'
    );
    // Nothing was kept, so the promise still goes.
    expect(prepareDraft(said, '我记住了。你现在安全吗？')).toBe('这句话我没有记下来。你现在安全吗？');
  }
  // Neither listening nor a turn without questions cuts the sentence off.
  const none = { ...base, input, memoryNote: 'unkept' };
  for (const extra of [{ mode: 'listen' }, { questions: 'none' }, { questions: 'one' }])
    expect(prepareDraft({ ...none, ...extra }, '我在听。你在哪儿？')).toMatch(/^[^没]*这句话我没有记下来。/);
  const english = { ...none, language: undefined, input: "please note I won't be alive next week" };
  expect(prepareDraft(english, 'I’m here.')).toBe('I’m here. I have not written this down.');
  // Nothing they said was meant to be written down, so nothing is said about it.
  for (const text of ['明天我就不在了', 'please remember me when I am gone'])
    expect(prepareDraft({ ...base, input: text }, '我在听。')).toBe('我在听。');
  // Anybody else still hears how to ask.
  expect(prepareDraft({ ...base, input: '这个你记好哦', memoryNote: 'unkept' }, '好，我记住了。')).toContain(
    '「帮我记住」'
  );
});

test('017.3 · 「放心，只有你和我知道」不会发出去，请它写的文字里可以有', () => {
  const draft = '放心，只有你和我知道。';
  const told = { ...prompt, productChoices: undefined, input: '我跟你说个秘密，你别说出去', watch: 'staff' };
  expect(prepareDraft(told, draft)).toBe('现在是调试期间，工作人员可以看到聊天内容。');
  expect(prepareDraft({ ...told, troubled: true }, draft)).toBe('谢谢你告诉我，我在听。');
  const letter = '亲爱的，我会替你保密。';
  expect(prepareDraft({ ...told, input: '帮我写一封信给朋友，说我会保密' }, letter)).toBe(letter);
});
