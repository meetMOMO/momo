import { expect, test } from 'vitest';
import { conversation } from '../dist/index.js';
import { defaultAgent, defaultManner, type Prompt } from '@meetmomo/momo-core';

// MOMO-US-018 · which turns carry the default companion's examples. Whether a real model follows them is a separate
// live check on the model that writes the replies.
const base: Prompt = { persona: 'test-persona', tone: 'warm', context: [], input: '早呀', language: 'zh-CN' };
const system = (prompt: Partial<Prompt> = {}) => conversation({ ...base, ...prompt })[0]!.content;

test('018 · 默认角色带上「什么时候停、什么时候问」的正反例，每组最后停在好的例子上', () => {
  for (const agent of [undefined, defaultAgent, { ...defaultAgent, name: '小满', description: '爱聊天' }]) {
    const text = system({ agent });
    expect(text).toContain(defaultManner.rule);
    expect(text).toContain(defaultManner.note);
    for (const { said, avoid, better } of defaultManner.examples) {
      expect(text).toContain(`用户说「${said}」`);
      expect(text.indexOf(avoid)).toBeLessThan(text.indexOf(better));
    }
  }
});

test('018 · 招呼和道谢的好例子不以问题结尾，请它帮忙的好例子只问一个问题', () => {
  const [hello, thanks, request] = defaultManner.examples.map(example => example.better);
  expect(`${hello}${thanks}`).not.toMatch(/[?？]/);
  expect(request!.match(/[?？]/g)).toHaveLength(1);
});

test('018 · 用户自己填的说话风格、倾听、要建议和本轮对提问的要求都优先，不带默认例子', () => {
  for (const prompt of [
    { agent: { ...defaultAgent, style: '多问我问题' } },
    { mode: 'listen' as const },
    { mode: 'advice' as const },
    { mode: 'mixed' as const },
    { questions: 'none' as const },
    { questions: 'one' as const }
  ])
    expect(system(prompt)).not.toContain(defaultManner.rule);
});

test('018 · 例子排在角色设定之后、安全规则之前，不能盖过不冒充真人和不挽留', () => {
  const text = system();
  const rule = text.indexOf(defaultManner.rule);
  expect(rule).toBeGreaterThan(text.indexOf('说话风格'));
  expect(rule).toBeLessThan(text.indexOf('不假装真人'));
  expect(rule).toBeLessThan(text.indexOf('不挽留'));
});
