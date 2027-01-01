import { expect, test } from 'vitest';
import { nowLine, type Prompt } from '@meetmomo/momo-core';
import { conversation, prepareDraft } from '../dist/companion.js';

const base: Prompt = {
  persona: '',
  tone: 'warm',
  input: '我回来啦',
  context: [],
  language: 'zh-CN',
  agent: { name: 'Momo', description: '', style: '' },
  history: [
    { input: '我发烧到39度', reply: '先量一次体温，多喝水。' },
    { input: '好', reply: '嗯。' }
  ]
};
const later = '〔系统附注：和上面的对话隔了 31 天〕';

test('105.8 · 今天的日期写在固定的说明后面，别的内容一字不变', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    const now = nowLine(new Date('2027-01-01T10:00:00Z'), 'Asia/Shanghai', language);
    const before = conversation({ ...base, language });
    const after = conversation({ ...base, language, now });
    // A service reuses a prompt as far as it is the same as the one before.
    expect(after[0]!.content).toBe(`${before[0]!.content}\n${now}`);
    expect(after.slice(1)).toEqual(before.slice(1));
  }
});

test('105.8 · 隔了很久的消息前面有标记，用户的原话和规则读的前文不变', () => {
  const prompt = { ...base, gaps: ['', '', later] };
  const [system, ...messages] = conversation(prompt);
  expect(system!.content).toContain('〔系统附注〕');
  expect(messages.map(({ content }) => content)).toEqual([
    '我发烧到39度',
    '先量一次体温，多喝水。',
    '好',
    '嗯。',
    `${later}\n我回来啦`
  ]);
  expect(prompt.input).toBe('我回来啦');
  expect(JSON.stringify(prompt.history)).not.toContain('附注');
  expect(conversation({ ...base, gaps: ['', later, ''] })[3]!.content).toBe(`${later}\n好`);
  expect(conversation(base)[0]!.content).not.toContain('附注');
  expect(prepareDraft(prompt, `${later}\n好久不见，烧退了吗？`)).toBe('好久不见，烧退了吗？');
  // A small model changes the brackets or drops them.
  for (const copied of ['【系统附注：和上面的对话隔了 31 天】', '系统附注：和上面的对话隔了 31 天。'])
    expect(prepareDraft(prompt, `${copied}好久不见，烧退了吗？`)).toBe('好久不见，烧退了吗？');
});
