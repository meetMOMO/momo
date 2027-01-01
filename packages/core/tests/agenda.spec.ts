import { expect, test } from 'vitest';
import { askedPlans, dayAhead } from '../dist/index.js';

// Thursday 2026-12-17, 10:00 in Shanghai.
const at = new Date('2026-12-17T02:00:00Z');
const asked = (input: string) => {
  const days = askedPlans(input, at, 'Asia/Shanghai');
  return days && [days.from, days.to];
};

test.each([
  ['我明天有什么安排', '2026-12-18', '2026-12-18'],
  ['明天有什么安排？', '2026-12-18', '2026-12-18'],
  ['好累。明天下午我还有事吗', '2026-12-18', '2026-12-18'],
  ['告诉我后天的日程', '2026-12-19', '2026-12-19'],
  ['我明天要做什么来着', '2026-12-18', '2026-12-18'],
  ['我周五约了谁来着', '2026-12-18', '2026-12-18'],
  ['我忘了明天几点开会来着', '2026-12-18', '2026-12-18'],
  ['我12月25号有什么安排', '2026-12-25', '2026-12-25'],
  ['3天后我有安排吗', '2026-12-20', '2026-12-20'],
  ['聽日我有咩安排', '2026-12-18', '2026-12-18'],
  // A week ends on Sunday, and what is over of it is not coming.
  ['我这周有什么计划', '2026-12-17', '2026-12-20'],
  ['帮我看一下下周的行程', '2026-12-21', '2026-12-27'],
  ['我下个星期有空吗', '2026-12-21', '2026-12-27'],
  ['下周末我有安排吗', '2026-12-26', '2026-12-27'],
  ['我这个月还有哪些事要办', '2026-12-17', '2026-12-31'],
  ['下个月我有什么计划', '2027-01-01', '2027-01-31'],
  ['我接下来有什么事', '2026-12-17', undefined],
  ['我最近都安排了什么事情', '2026-12-17', undefined],
  ['我有什么安排', '2026-12-17', undefined],
  ['What do I have tomorrow?', '2026-12-18', '2026-12-18'],
  ['Hey Momo, can you remind me what I have planned for tomorrow?', '2026-12-18', '2026-12-18'],
  ['Do I have anything on Friday?', '2026-12-18', '2026-12-18'],
  ['What are my plans for this week?', '2026-12-17', '2026-12-20'],
  ['Am I free next weekend?', '2026-12-26', '2026-12-27'],
  ['What’s on my calendar?', '2026-12-17', undefined]
])('106.7 · 问自己的安排，读出问的是哪几天：%s', (input, from, to) => {
  expect(asked(input)).toEqual([from, to]);
});

test.each([
  '明天有什么好看的电影',
  '你明天有安排吗',
  '你接下来有什么计划',
  '帮我安排一下明天',
  '他明天有事吗',
  '我妈明天有安排吗',
  '明天公司有什么安排',
  '周末有什么活动',
  '最近忙不忙',
  '我明天有事，不能来了',
  '我明天有安排了',
  '我明天该做什么',
  '做完这道菜我接下来要做什么',
  '帮我写一个学习计划',
  'Do you have plans tomorrow?',
  'What should I do tomorrow?',
  'What is on TV tomorrow?',
  'What do I have to do to get a visa?'
])('106.7 · 不是问自己的安排：%s', input => {
  expect(asked(input)).toBeUndefined();
});

test('106.7 · 为哪天紧张或期待，只有说的是自己才算', () => {
  const day = (input: string) => dayAhead(input, at, 'Asia/Shanghai');
  for (const input of ['明天好紧张', '一想到明天就紧张', '我明天有点慌', 'I’m so nervous about tomorrow'])
    expect(day(input), input).toBe('2026-12-18');
  expect(day('好期待周六啊')).toBe('2026-12-19');
  for (const input of ['好紧张', '昨天好紧张', '明天他很紧张', '我闺女明天很紧张', '明天天气让人担心', '下周好紧张'])
    expect(day(input), input).toBeUndefined();
});
