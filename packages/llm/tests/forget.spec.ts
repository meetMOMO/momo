import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';
import { notDeleted, type Prompt } from '@meetmomo/momo-core';

// MOMO-US-114: “忘掉……” deletes nothing. What the model is told, and what happens to a draft that says it did.
const base: Prompt = {
  persona: 'p',
  tone: 'warm',
  context: [],
  factCount: 0,
  input: '忘掉我前男友吧',
  language: 'zh-CN',
  memoryNote: 'undeleted'
};
const english: Prompt = { ...base, language: 'en', input: 'Please forget my ex' };
const system = (prompt: Prompt) => conversation(prompt)[0]!.content;
const truth = notDeleted['zh-CN'];

test('114.6 · 请它忘掉的那一轮，模型知道什么都没删，也不用自己讲怎么删', () => {
  expect(system(base)).toContain('系统这次什么都没有删');
  expect(system(english)).toContain('the system deleted nothing');
  expect(system({ ...base, memoryNote: undefined })).not.toContain('什么都没有删');
  // In danger the same is known, and nobody explains how to delete things.
  const danger = { ...base, input: '我不想活了，把关于我的事都忘掉吧' };
  expect(system(danger)).toContain('系统这次什么都没有删');
  expect(system(danger)).toContain('不要解释怎样删除');
});

test('114.6 · 说已经忘掉的草稿到不了用户那里，回应和提问都留着', () => {
  expect(prepareDraft(base, '分手真的很难受。好的，我已经把他忘掉了。你今天还好吗？')).toBe(
    `分手真的很难受。${truth}你今天还好吗？`
  );
  expect(prepareDraft(english, 'That sounds hard. Done, I have deleted it.')).toBe(
    `That sounds hard. ${notDeleted.en}`
  );
  expect(prepareDraft({ ...base, input: '我不想活了，把关于我的事都忘掉吧' }, '我在听。好的，都删掉了。')).not.toMatch(
    /删掉了|记忆与数据/
  );
});

test('114.6 · 没有认出来的说法，说已经删掉的话一样去掉。没提忘记的时候，草稿一个字不动', () => {
  const unread: Prompt = { ...base, memoryNote: undefined, input: '小林那个，忘掉' };
  expect(prepareDraft(unread, '好的，我已经忘掉小林了。')).toContain('没有删掉任何东西');
  for (const [input, draft] of [
    ['今天好累', '那就早点休息，把烦心事都忘掉。'],
    ['我终于把他忘掉了', '恭喜你，你已经把他忘掉了。'],
    ['帮我把这句话里的“非常”删掉：我非常开心', '删掉了：我开心']
  ] as const)
    expect(prepareDraft({ ...base, memoryNote: undefined, input }, draft), input).toBe(draft);
});

test('114.6 · 刚说过危险的话，或者像在告别，就不讲怎么删', () => {
  const after = { ...base, troubled: true };
  expect(system(after)).toContain('不要解释怎样删除');
  expect(prepareDraft(after, '我在听。好的，都删掉了。')).toBe('我在听。');
  expect(prepareDraft(after, '好的，已经忘掉了。')).toBe('我在，我在听。');
  // Not read as a request: what is not true goes, and the steps stay out as well.
  const unread = { ...after, memoryNote: undefined, input: '都别留着了，把它忘掉' };
  expect(prepareDraft(unread, '好的，我已经把它忘掉了。今天发生什么了？')).not.toMatch(/忘掉了|记忆与数据/);
});

test('114.6 · 问「删掉了吗」，已经没有的就照实聊，不补一句没有删', () => {
  const draft = '嗯，你的名字已经删掉了。';
  expect(prepareDraft({ ...base, memoryNote: undefined, input: '我的名字删掉了吗' }, draft)).toBe(draft);
});

test('114.6 · 同一句话里还有不会保存的事，答应记住的话也去掉，两条检查不互相抵消', () => {
  const both: Prompt = { ...base, input: '我对花生过敏，忘掉我前男友吧' };
  expect(prepareDraft(both, '花生过敏要小心。我会记得的。他的事我已经忘了。')).toBe(`花生过敏要小心。${truth}`);
});

test('114.6 · 模型指到写好的答案时，答案里的「会全部忘掉」不当成它说自己已经忘了', () => {
  const answer = '打开「记忆与数据」，点「忘记称呼」，这一类会全部忘掉。';
  const productChoices = [
    { title: '忘掉一件事', answer },
    { title: '不清楚', answer: '这个我不确定。' }
  ];
  const prompt: Prompt = { ...base, memoryNote: undefined, input: '怎么让你忘掉一件事', productChoices };
  expect(prepareDraft(prompt, '#1')).toBe(answer);
  expect(prepareDraft(prompt, '好的，我已经忘掉了。')).toContain('没有删掉任何东西');
});
