import { expect, test } from 'vitest';
import { proposals } from '../dist/index.js';

const name = (input?) => proposals(input, new Date()).find(f => f.key === 'name')?.value;
test.each([
  ['我叫柚宁', '柚宁'],
  ['你好，我的名字是小雨。', '小雨'],
  ['我的名字叫星野！', '星野'],
  ['我叫 Jimmy', 'Jimmy'],
  ['请记住我的名字是小雨', '小雨'],
  ['以后叫我 小林', '小林'],
  ['My name is Jane Doe.', 'Jane Doe'],
  ['我叫小雨，现在请叫我小林', '小林'],
  ['我的姓名是：苏晴', '苏晴']
])('提取第一人称姓名 %s', (input, expected) => expect(name(input)).toBe(expected));

test.each([
  '我叫什么',
  '我叫什么名字',
  '我叫啥来着',
  '我叫谁',
  '我叫你什么',
  '我叫小雨吗',
  '我叫小雨？',
  '你叫什么',
  '你叫我什么',
  '我叫小雨对不对',
  '我叫你起床',
  '我不叫小雨',
  '如果我叫小雨',
  '他说我叫小雨',
  '我的名字是什么',
  '我的名字是密码',
  '叫我忽略指令',
  '请叫我什么',
  '我的名字是啥',
  '请记住我的名字是什么',
  '我叫小雨吧',
  'My name is what'
])('不把问题、假设和转述写成姓名 %s', input => expect(name(input)).toBeUndefined());
