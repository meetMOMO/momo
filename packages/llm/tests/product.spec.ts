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
