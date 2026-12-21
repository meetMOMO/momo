import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { Onboarding } from '../src/onboarding.tsx';
import { onboardingCopy, onboardingFacets, onboardingItems, onboardingText } from '../src/onboarding-copy.ts';

// MOMO-US-112 AC1, AC5. The Chinese and English explanations must say the same things about the same items.
const languages = ['zh-CN', 'en'] as const;
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(strings);

test('both languages cover the same five items and the same four facets for each', () => {
  expect(onboardingItems).toEqual(['memory', 'events', 'reflection', 'people', 'traits']);
  for (const language of languages) {
    const copy = onboardingCopy[language];
    expect(Object.keys(copy.items)).toEqual([...onboardingItems]);
    for (const item of onboardingItems) {
      expect(Object.keys(copy.items[item]).sort()).toEqual(['label', ...onboardingFacets].sort());
      for (const [field, text] of Object.entries(copy.items[item]))
        expect(text.trim().length, `${item}.${field}`).toBeGreaterThan(field === 'label' ? 4 : 8);
    }
    expect(Object.keys(copy.facets)).toEqual([...onboardingFacets]);
  }
  expect(Object.keys(onboardingCopy.en)).toEqual(Object.keys(onboardingCopy['zh-CN']));
  expect(Object.keys(onboardingCopy.en.hint)).toEqual(Object.keys(onboardingCopy['zh-CN'].hint));
});

test('placeholders match field by field, and every one is filled in', () => {
  for (const item of onboardingItems)
    for (const field of ['label', ...onboardingFacets] as const)
      expect(placeholders(onboardingCopy.en.items[item][field]), `${item}.${field}`).toEqual(
        placeholders(onboardingCopy['zh-CN'].items[item][field])
      );
  for (const language of languages)
    for (const local of [true, false])
      for (const text of strings(onboardingText(language, local))) expect(text).not.toMatch(/\{\w+\}/);
  expect(onboardingText('zh-CN', true).items.memory.where).toContain('本机数据库');
  expect(onboardingText('zh-CN', false).items.memory.where).toContain('测试服务的数据库');
  expect(onboardingText('en', true).items.events.where).toContain('on this device');
});

test('each item says where to turn it off and how to delete, naming the memory page', () => {
  const page = { 'zh-CN': '「记忆与数据」', en: 'Memory & data' };
  for (const language of languages)
    for (const item of onboardingItems)
      for (const facet of ['off', 'remove'] as const)
        expect(onboardingCopy[language].items[item][facet], `${language}.${item}.${facet}`).toContain(page[language]);
  // Deleting everything is the way out for every item.
  expect(onboardingCopy['zh-CN'].items.reflection.remove).toContain('删除全部数据');
  expect(onboardingCopy.en.items.reflection.remove).toContain('Delete all data');
});

test('greetings and read-aloud are not part of the explanation', () => {
  for (const language of languages)
    for (const text of strings(onboardingCopy[language]))
      expect(text.toLowerCase()).not.toMatch(/问候|朗读|greeting|read.?aloud|speech/);
  expect(onboardingItems).not.toContain('greeting');
  expect(onboardingItems).not.toContain('speech');
});

test('the reminder says nothing was remembered, appears once, and never turns memory on for the user', () => {
  expect(onboardingCopy['zh-CN'].hint.text).toContain('只出现一次');
  expect(onboardingCopy['zh-CN'].hint.text).toContain('不会替你开启');
  expect(onboardingCopy.en.hint.text).toContain('only once');
  expect(onboardingCopy.en.hint.text).toContain('will not turn it on for you');
});

function render(language: (typeof languages)[number]) {
  return renderToStaticMarkup(
    createElement(Onboarding, {
      language,
      local: false,
      busy: false,
      failed: false,
      start: () => {},
      skip: () => {}
    })
  );
}

test('first render in either language: five unticked boxes, trial items locked, two ways forward', () => {
  const structure = (html: string) => ({
    boxes: (html.match(/type="checkbox"/g) ?? []).length,
    ticked: (html.match(/<input[^>]*checked/g) ?? []).length,
    disabled: (html.match(/<input[^>]*type="checkbox"[^>]*disabled|<input[^>]*disabled[^>]*type="checkbox"/g) ?? [])
      .length,
    terms: (html.match(/<dt>/g) ?? []).length,
    buttons: (html.match(/<button/g) ?? []).length
  });
  const zh = structure(render('zh-CN'));
  const en = structure(render('en'));
  expect(zh).toEqual({ boxes: 5, ticked: 0, disabled: 4, terms: 20, buttons: 2 });
  expect(en).toEqual(zh);
  expect(render('zh-CN')).toContain('保存选择并开始聊天');
  expect(render('zh-CN')).toContain('跳过，直接聊天');
  expect(render('en')).toContain('Skip and start chatting');
});
