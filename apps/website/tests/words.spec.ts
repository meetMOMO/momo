import { expect, test } from 'vitest';
import { fill, languages, speak } from '../src/install/words/index.ts';

test('每种语言的占位符都和英文一样，没有漏译', () => {
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).toSorted();
  const { en, ...others } = languages;
  // Names and the like, which may well be the same.
  const same = new Set(['firmware', 'board']);
  for (const [language, { words }] of Object.entries(others))
    for (const [name, text] of Object.entries(en.words)) {
      expect(blanks(words[name]), `${language} ${name}`).toEqual(blanks(text));
      if (!same.has(name)) expect(words[name], `${language} ${name}`).not.toBe(text);
    }
});
test('按地址、上次的选择和浏览器的顺序选语言', () => {
  expect(speak([null, null, 'pt-BR', 'de-AT', 'en'])).toBe('de');
  expect(speak(['zh-TW'])).toBe('zh');
  expect(speak(['constructor', '', 'pt'])).toBe('en');
});
test('填空', () => {
  expect(fill('{version} · {mail}', { version: '0.10.0' })).toBe('0.10.0 · {mail}');
});
