import { expect, test } from 'vitest';
import { factClauses, fewerQuestionsNow, invitesQuestion } from '../dist/index.js';

// Whatever stands between quotation marks was said by somebody else. Marks that nothing closes quote nothing.
const clauses = (input: string) => [...factClauses(input)].filter(Boolean);
test.each([
  ['他说“我住在苏州。”我叫小雨', ['我叫小雨']],
  ['“我住在苏州。我喜欢摄影。”我叫小雨', ['我叫小雨']],
  // The first end closes it, whatever was opened in between.
  ['“甲“乙”，我叫小雨', []],
  ['“甲「乙”丙」。我叫小雨', ['我叫小雨']],
  // Without an end the mark stays where it is, and later quotations are still found.
  ['我叫小雨。“甲「乙。丙」丁', ['我叫小雨']],
  ['我叫小雨。”我喜欢爬山', ['我叫小雨', '”我喜欢爬山']],
  // Two sentences inside one pair of straight marks, also across lines.
  ['"One. Two." I like tea', ['I like tea']],
  ["'One.\nTwo.' I like tea", ['I like tea']],
  // The apostrophe of a word opens nothing.
  ["I don't mind. I'm fine", ["I don't mind", "I'm fine"]]
])('引号里的话不算自己说的：%s', (input, expected) => expect(clauses(input)).toEqual(expected));

test.each([
  ['「别问我问题」', false, false],
  ['『别问我问题』', false, false],
  ['‘Ask me something.’', false, false],
  ["'Ask me something.'", false, false],
  // One in single marks stays on its line, and the apostrophe in “don't” does not end it.
  ["'\nDon't ask me a question.\n'", true, false],
  ["She wrote 'don't ask me anything'. Ask me something.", false, true],
  ['“别问我问题', true, false],
  ['“\n别问我问题', true, false],
  ['“「‘\n别问我问题', true, false],
  ['「你好」。你可以问我一个问题', false, true]
])('引号里的请求不改变提问方式：%s', (input, fewer, invited) => {
  expect(fewerQuestionsNow(input)).toBe(fewer);
  expect(invitesQuestion(input)).toBe(invited);
});
