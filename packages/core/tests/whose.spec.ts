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
  '咱叫啥来着',
  '我给自己起的名字是啥',
  '你记得我之前告诉你的名字吗',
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
  '那部电影的名字是什么',
  // No list holds them all.
  '我嫂子叫什么',
  '我导师叫什么名字',
  '我们学校叫什么名字',
  '隔壁新来的叫什么',
  '我昨天看的电影叫什么',
  '小李姓什么',
  '这个叫什么',
  '我的新邻居的名字是什么'
])('104.10 · 问的是别人或别的东西的名字 · %s', question => {
  expect(whose('name', question)).toBe('theirs');
});
test('104.10 · 分不清问的是谁时，不当成别人的，也不当成自己的', () => {
  expect(whose('name', '到底叫什么')).toBeUndefined();
  // They ask for advice. Where the user lives may help, and that nothing is known of it does not.
  for (const question of ['我该住哪里好', '我们今晚住哪', '我住哪个区方便'])
    expect(whose('city', question), question).toBeUndefined();
  for (const question of ['国庆住哪', '圣诞节那天住在哪', '我在杭州住在哪个区', '我租的房子在哪'])
    expect(whose('city', question), question).toBeUndefined();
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
  '我人在哪座城市',
  '我现在的城市是哪',
  '我结婚前住在哪',
  '我上大学的时候住在哪',
  '我高中住哪',
  '我晚上睡不着，你知道我住哪吗',
  '咱住哪来着',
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
  '你家在哪',
  '小李住在哪',
  '小明住在哪',
  '我嫂子住哪',
  '我导师搬去哪了',
  '出差住哪',
  '去成都旅游住哪好',
  '企鹅住在哪',
  '我明天在哪开会',
  '我明天开会在哪',
  '我老家在哪'
])('104.10 · 问的是别人的住处或别的地方 · %s', question => {
  expect(whose('city', question)).toBe('theirs');
});
test('104.10 · 问自己名字的话不会被当成一个新名字', () => {
  const at = new Date('2026-12-25T04:00:00Z');
  for (const said of ['我名字是哪几个字', '考考你 我名字是哪几个字']) expect(proposals(said, at), said).toEqual([]);
  expect(proposals('我名字是哪吒', at)).toMatchObject([{ key: 'name', value: '哪吒' }]);
});
