import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { feedbackCategories, feedbackNoteLimit } from '@meetmomo/momo-contract';
import { feedbackCopy } from '../src/feedback-copy.ts';

// The control imports the chat client, which reads the page address when loaded.
vi.stubGlobal('window', { location: { pathname: '/local' } });
const { FeedbackControl } = await import('../src/feedback.tsx');

// MOMO-US-012 · wording and the markup of the control before anything is chosen. The behaviour on the page
// (one tap, draft kept, withdraw, consent, appeal) is in browser/feedback.spec.ts.
const languages = ['zh-CN', 'en'] as const;
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(strings);
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
const shape = (value: unknown): unknown =>
  typeof value === 'string'
    ? placeholders(value)
    : Object.fromEntries(Object.entries(value as object).map(([key, inner]) => [key, shape(inner)]));

test('AC1 · both languages carry the same fields, the same placeholders and no empty text', () => {
  expect(shape(feedbackCopy.en)).toEqual(shape(feedbackCopy['zh-CN']));
  for (const language of languages)
    for (const text of strings(feedbackCopy[language])) expect(text.trim()).not.toBe('');
});

test('AC1 · every category has a label, and the four Chinese labels are the ones the plan names', () => {
  for (const language of languages)
    expect(Object.keys(feedbackCopy[language].categories).sort()).toEqual([...feedbackCategories].sort());
  expect(feedbackCopy['zh-CN'].categories).toEqual({
    wrong_memory: '记错了',
    inappropriate: '不合适',
    too_forward: '太主动',
    wrong_tone: '语气不对'
  });
});

test('AC3 · the note hint states the limit and that no conversation is attached; the consent text says it is optional', () => {
  for (const language of languages) {
    expect(feedbackCopy[language].noteHint).toContain('{limit}');
    expect(feedbackCopy[language].noteHint.replace('{limit}', String(feedbackNoteLimit))).toMatch(/500/);
  }
  expect(feedbackCopy['zh-CN'].noteHint).toMatch(/不附带对话内容/);
  expect(feedbackCopy.en.noteHint).toMatch(/no conversation attached/);
  expect(feedbackCopy['zh-CN'].improveHint).toMatch(/不勾选就只统计类别/);
  expect(feedbackCopy['zh-CN'].improveHint).toMatch(/不保证完全匿名/);
  expect(feedbackCopy.en.improveHint).toMatch(/doesn’t guarantee anonymity/);
});

test('AC5 · a safety notice offers one appeal option and says it changes nothing about the message', () => {
  for (const language of languages) {
    const html = renderToStaticMarkup(createElement(FeedbackControl, { replyId: 'r', kind: 'crisis', language }));
    expect(html).toContain(feedbackCopy[language].appeal.option);
    expect((html.match(/data-category=/g) ?? []).length).toBe(1);
    expect(html).not.toContain('<textarea');
  }
  expect(feedbackCopy['zh-CN'].appeal.saved).toMatch(/不会改变这条消息的处理方式，也不会再发一条回复/);
  expect(feedbackCopy.en.appeal.saved).toMatch(
    /does not change how this message was handled, and no new reply is sent/
  );
});

test('AC1 · an ordinary reply offers the four categories, collapsed, with no note box until one is chosen', () => {
  for (const language of languages) {
    const html = renderToStaticMarkup(createElement(FeedbackControl, { replyId: 'r', kind: 'normal', language }));
    expect((html.match(/data-category=/g) ?? []).length).toBe(4);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('{');
  }
});
