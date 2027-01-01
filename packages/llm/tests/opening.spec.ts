import { expect, test } from 'vitest';
import { conversation } from '../dist/index.js';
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
test('308.8 · 怎么接这句回答是指令，写在系统消息最后，不混在资料里', () => {
  const [system] = conversation({ ...base, context: ['资料'], opening: '用户这句话就是回答。' });
  expect(system!.content.endsWith('\n用户这句话就是回答。')).toBe(true);
});
