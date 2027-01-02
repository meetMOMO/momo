import { expect, test } from 'vitest';
import { spokenPieces } from '../src/pieces.ts';

const texts = (input: string) => spokenPieces(input).map(({ text }) => text);

test('a space between Chinese words separates like a comma', () => {
  expect(texts('我不吃香菜 今天又给我放了一层')).toEqual(['我不吃香菜', '今天又给我放了一层']);
  expect(texts('行了　睡了  明天还得早起')).toEqual(['行了', '睡了', '明天还得早起']);
  expect(texts('剪了好短😭 明天要带原件！！！记一下')).toEqual(['剪了好短😭', '明天要带原件', '记一下']);
});

test('a space beside a letter or a digit belongs to the writing', () => {
  expect(texts('叫我 Tiff 就好，2026 年 3 月见')).toEqual(['叫我 Tiff 就好', '2026 年 3 月见']);
  expect(texts('iced americano 也 out 了')).toEqual(['iced americano 也 out 了']);
  expect(texts('I am fine. See you at 14:30, ok?')).toEqual(['I am fine', 'See you at 14:30', 'ok']);
  expect(texts('一共1,200.50块，周 四 见')).toEqual(['一共1,200.50块', '周 四 见']);
  expect(texts('周 四 晚 上 见')).toEqual(['周 四 晚 上 见']);
  expect(texts('好 我知道了')).toEqual(['好', '我知道了']);
  expect(texts('晚上跟同学打球 7点 你记一下')).toEqual(['晚上跟同学打球 7点', '你记一下']);
});

test('every piece says where it stands', () => {
  const input = '  对了，叫我阿远就行 远方的远。😀 … 就这样 ';
  for (const { text, start } of spokenPieces(input)) expect(input.slice(start, start + text.length)).toBe(text);
  expect(spokenPieces(' …。 ')).toEqual([]);
  expect(spokenPieces('')).toEqual([]);
});

test('laughter, btw and a clause in English end before the space', () => {
  expect(texts('又是 busy 的一天hhh 叫我 Kiki 就好')).toEqual(['又是 busy 的一天hhh', '叫我 Kiki 就好']);
  expect(texts('逛街去 btw 我的鞋全是黑的')).toEqual(['逛街去 btw', '我的鞋全是黑的']);
  expect(texts('热得 sweating like crazy 搬来半年了')).toEqual(['热得 sweating like crazy', '搬来半年了']);
  expect(texts('他唱歌真的 next level 吧')).toEqual(['他唱歌真的 next level 吧']);
});

test('laughing ends a piece as a mark does', () => {
  expect(texts('好秃hhh 明天要带证件')).toEqual(['好秃hhh', '明天要带证件']);
  expect(texts('今天 bluetooth 连不上')).toEqual(['今天 bluetooth 连不上']);
});
