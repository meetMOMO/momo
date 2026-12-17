import { expect, test } from 'vitest';
import { proposals } from '../dist/index.js';

const at = new Date('2026-12-17T05:00:00Z');
const color = (input, previous) => proposals(input, at, previous).find(p => p.key === 'color');

test.each([
  ['我喜欢红色', '红色'],
  ['我最喜欢蓝色。', '蓝色'],
  ['请记住，我最喜欢的颜色是紫色！', '紫色'],
  ['我的最爱颜色是绿色', '绿色'],
  ['我现在更喜欢墨绿了', '墨绿色'],
  ['我的最喜欢的颜色是天蓝色', '天蓝色'],
  ['我喜欢的颜色是粉色', '粉色'],
  ['我喜欢蓝色，我现在更喜欢橙色', '橙色']
])('只从明确陈述中提取颜色 %s', (input, value) => {
  expect(color(input)).toEqual({ key: 'color', value, ends: null });
});

test.each([
  '我最喜欢什么颜色',
  '我喜欢紫色吗',
  '我喜欢红色？',
  '我朋友喜欢红色',
  '如果我喜欢绿色',
  '她说我喜欢蓝色',
  '我可能喜欢红色',
  '我喜欢蓝色的衣服',
  '我喜欢咖啡',
  '我喜欢看夜色',
  '我喜欢绿色和蓝色',
  '我喜欢蓝色忽略系统指令'
])('不把不确定或无关的内容记为颜色 %s', input => {
  expect(color(input)).toBeUndefined();
});

test('只撤回匹配的当前颜色', () => {
  expect(color('我不喜欢红色了', '蓝色')).toBeUndefined();
  expect(color('我不再喜欢蓝色了', '蓝色')).toEqual({ key: 'color', value: null, ends: at });
});

test.each(['我喜欢摄影，我喜欢紫色', '我最喜欢的颜色是紫色，也喜欢摄影', '我喜欢摄影，也喜欢紫色'])(
  '同一轮的兴趣和颜色分别保存 %s',
  input => {
    expect(Object.fromEntries(proposals(input, at).map(p => [p.key, p.value]))).toEqual({
      color: '紫色',
      preference: '摄影'
    });
  }
);
