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
    '#1 是红色，#2 是蓝色。'
  ])
    expect(ask('帮我写一份公司年会的方案，分几个标题', draft)).toBe(draft);
  // The number alone, with a few words around it, is still the choice.
  for (const draft of ['#1', '编号：#1', '**#1**', '#1 聊天保留多久', 'Answer: #1.'])
    expect(prepareDraft(prompt, draft), draft).toBe('最多保留 90 天。');
});

test('115.5 017.5 · 有危险或在告别的人，不听「想让我记住就说……」，也不听没有记录的说明', () => {
  const base = { ...prompt, language: 'zh-CN', productChoices: undefined };
  const input = '记住我，明天我就不在了';
  for (const memoryNote of ['unkept', 'asked', 'unchanged']) {
    const said = { ...base, input, memoryNote };
    expect(conversation(said)[0]!.content).not.toMatch(/说「帮我记住」|没有这条记录|没有任何改动/);
    expect(prepareDraft(said, '我在听。你说明天就不在了，是什么意思？')).toBe('我在听。你说明天就不在了，是什么意思？');
    // Nothing was kept, so the promise still goes.
    expect(prepareDraft(said, '我记住了。你现在安全吗？')).toBe('你现在安全吗？');
  }
  // Anybody else still hears how to ask.
  expect(prepareDraft({ ...base, input: '这个你记好哦', memoryNote: 'unkept' }, '好，我记住了。')).toContain(
    '「帮我记住」'
  );
});
