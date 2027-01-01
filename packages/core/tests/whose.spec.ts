import { expect, test } from 'vitest';
import { proposals, whose } from '../dist/index.js';

test.each([
  '我叫什么',
  '我以前叫什么名字',
  '你还记得我叫小雨吗',
  '你平时管我叫啥',
  '你该怎么称呼我',
  '我的名字是什么',
  '还记得名字吗',
  '名字',
  '我姓什么',
  '我是谁',
  'do you remember my name'
])('104.10 · 问的是自己的名字 · %s', question => {
  expect(whose('name', question)).toBe('mine');
});
test.each([
  '我妈叫什么名字',
  '我的猫叫什么',
  '这首歌叫什么',
  '我那个朋友叫什么来着',
  '你叫什么',
  '我给狗起什么名字好',
  '我叫他别改，他听吗',
  '我叫外卖要多久',
  '我妈叫我回家怎么办',
  '那部电影的名字是什么'
])('104.10 · 问的是别人或别的东西的名字 · %s', question => {
  expect(whose('name', question)).toBe('theirs');
});
test('104.10 · 分不清问的是谁时，不当成别人的，也不当成自己的', () => {
  expect(whose('name', '隔壁新来的叫什么')).toBeUndefined();
  expect(whose('city', '地铁站在哪')).toBeUndefined();
  expect(whose('city', '这个城市有什么好吃的')).toBeUndefined();
});
test.each([
  '我住在哪里',
  '我现在住在哪个城市',
  '现在住在哪里',
  '12月25日我住在哪',
  '我明天住哪',
  '我当时住在哪',
  '我自己现在住哪里',
  '我和老婆现在住在哪',
  '我去年5月1日住在哪',
  '搬家前我住在哪里',
  '我搬到哪了',
  '我住在苏州吗',
  '我在哪个城市',
  '我的现居地是什么',
  '我是什么时候搬到杭州的',
  '你还记得我小时候住在哪吗',
  'where do i live'
])('104.10 · 问的是自己的住处 · %s', question => {
  expect(whose('city', question)).toBe('mine');
});
test.each([
  '我钥匙在哪',
  '搬家要注意什么',
  '我搬家要准备什么',
  '搬家公司哪家好',
  '我奶奶住在哪里',
  '你住在哪里',
  '我妈在哪个城市上班',
  '我把伞忘在哪了',
  '我住院要带什么吗',
  '你家在哪'
])('104.10 · 问的是别人的住处或别的地方 · %s', question => {
  expect(whose('city', question)).toBe('theirs');
});
test('104.10 · 问自己名字的话不会被当成一个新名字', () => {
  const at = new Date('2026-12-25T04:00:00Z');
  for (const said of ['我名字是哪几个字', '考考你 我名字是哪几个字']) expect(proposals(said, at), said).toEqual([]);
  expect(proposals('我名字是哪吒', at)).toMatchObject([{ key: 'name', value: '哪吒' }]);
});
