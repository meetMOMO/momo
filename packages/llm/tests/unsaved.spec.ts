import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';
import { noRecord, type Prompt } from '@meetmomo/momo-core';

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

test('114 · 完全没有存储时，声称记住的草稿换成如实说明，否定或说明范围的草稿保留', () => {
  const asked: Prompt = { ...base, memoryNote: 'asked' };
  expect(prepareDraft(asked, '好的，我记住了，以后都会记得。')).toBe(noRecord('zh-CN'));
  expect(
    prepareDraft({ ...asked, language: 'en', input: 'Do you remember my allergy?' }, "Of course, I'll remember it.")
  ).toBe(noRecord('en'));
  const honest = '我这里没有这条记录，你再说一次我就知道了。';
  expect(prepareDraft(asked, honest)).toBe(honest);
});

test('114 · 有资料可用、没有询问提示时，不替换草稿', () => {
  const draft = '我记得你住在苏州。';
  expect(prepareDraft({ ...base, memoryNote: 'asked', context: ['你提到的现居地是苏州。'], factCount: 1 }, draft)).toBe(
    draft
  );
  expect(prepareDraft({ ...base, memoryNote: 'asked', userName: '小林' }, draft)).toBe(draft);
  expect(prepareDraft({ ...base }, '好的，我记住了。')).toBe('好的，我记住了。');
  expect(prepareDraft({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' }, '好的，我记住了。')).toBe(
    '好的，我记住了。'
  );
});
