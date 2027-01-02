import { expect, test } from 'vitest';
import { askedPlans, dayAhead, mayAskPlans } from '../dist/index.js';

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
  ['What’s on my calendar?', '2026-12-17', undefined],
  // A space often stands for a comma, and the day may come on its own before the question.
  ['我周六有空吗 同事喊我打球', '2026-12-19', '2026-12-19'],
  ['我 明天 有 什么 安排', '2026-12-18', '2026-12-18'],
  ['下周三，我有事吗', '2026-12-23', '2026-12-23'],
  ['这个月剩下的日子，我还有哪些说好的事', '2026-12-17', '2026-12-31'],
  ['给我理一理明天的事', '2026-12-18', '2026-12-18'],
  ['whats on my schedule tomorrow', '2026-12-18', '2026-12-18'],
  ['am i busy on friday or do i have time for a movie', '2026-12-18', '2026-12-18']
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
  '明天，你有事吗',
  '明天 帮我安排一下',
  '周六，我妈有什么安排',
  '明天的事明天再说',
  'What should I do tomorrow?',
  'What is on TV tomorrow?',
  'What do I have to do to get a visa?'
])('106.7 · 不是问自己的安排：%s', input => {
  expect(asked(input)).toBeUndefined();
});

// Nobody asks only in whole sentences. These only sound like it, and the model is told so.
const perhaps = (input: string) => {
  const days = mayAskPlans(input, at, 'Asia/Shanghai');
  return days && [days.from, days.to];
};
test.each([
  ['你帮我瞅瞅 周六我是不是跟人约好了 有人找我打牌', '2026-12-19', '2026-12-19'],
  ['这周五到下周一我都定了什么，别撞上', '2026-12-18', '2026-12-21'],
  ['我二十号到二十三号中间有没有什么事来着', '2026-12-20', '2026-12-23'],
  ['帮我查下日程，礼拜天', '2026-12-20', '2026-12-20'],
  ['下周二到周四我都排了些什么', '2026-12-22', '2026-12-24'],
  ['下周二到四我有什么事吗', '2026-12-22', '2026-12-24'],
  ['元旦三天我有事没', '2027-01-01', '2027-01-03'],
  ['23到25号，我约人了吗', '2026-12-23', '2026-12-25'],
  ['帮我看看一月初我闲不闲', '2027-01-01', '2027-01-10'],
  ['从现在开始我手头还有哪几件事', '2026-12-17', undefined],
  ['月底之前还有什么事没办', '2026-12-17', '2026-12-31'],
  ['我跨年那两天有空没', '2026-12-31', '2027-01-01'],
  ['一月份我都有哪些行程', '2027-01-01', '2027-01-31'],
  ['我和朋友周六是不是约好了', '2026-12-19', '2026-12-19'],
  ['平安夜我係咪約咗人', '2026-12-24', '2026-12-24'],
  ['what do i have on tmrw', '2026-12-18', '2026-12-18'],
  ['so whats my week looking like', '2026-12-17', '2026-12-20'],
  ['do i have anything the 22nd or 23rd', '2026-12-22', '2026-12-23'],
  ['did i promise someone something for christmas eve', '2026-12-24', '2026-12-24'],
  // Without the word for a plan.
  ['我下周还有些什么 帮我捋捋', '2026-12-21', '2026-12-27'],
  ['我明天是不是就这两件事', '2026-12-18', '2026-12-18'],
  ['我后天总共几件事', '2026-12-19', '2026-12-19'],
  ['下周三我是不是还有点什么', '2026-12-23', '2026-12-23'],
  ['我冬至那天排了什么', '2026-12-22', '2026-12-22']
])('106.7 · 像是在问自己的安排，读出问的是哪几天：%s', (input, from, to) => {
  expect(perhaps(input)).toEqual([from, to]);
});

test.each([
  '你明天有安排吗',
  '我妈明天有没有事',
  '老板问我周六有没有空',
  '他说“你明天有安排吗”',
  '帮我排个下周的健身计划',
  '圣诞节一般都怎么安排',
  '要是下周五我有空就好了',
  '今天什么安排都没有',
  '我周末做什么好呢',
  '周六没事干',
  '明天我要去开会，几点睡比较好',
  '明天那家店几点关门，满不满',
  '周末你闲不闲',
  '这周都有什么新电影',
  '我今天做了三件事',
  '明天这家店几点开门',
  'can you make me a schedule for next week',
  'should i stay home this weekend',
  'is your weekend free',
  'if i had a free friday i would sleep all day',
  'whats good to do on a sunday'
])('106.7 · 提到哪天，但不是在问自己的安排：%s', input => {
  expect(perhaps(input)).toBeUndefined();
});

test('106.7 · 为哪天紧张或期待，只有说的是自己才算', () => {
  const day = (input: string) => dayAhead(input, at, 'Asia/Shanghai');
  for (const input of ['明天好紧张', '一想到明天就紧张', '我明天有点慌', 'I’m so nervous about tomorrow'])
    expect(day(input), input).toBe('2026-12-18');
  expect(day('好期待周六啊')).toBe('2026-12-19');
  for (const input of ['好紧张', '昨天好紧张', '明天他很紧张', '我闺女明天很紧张', '明天天气让人担心', '下周好紧张'])
    expect(day(input), input).toBeUndefined();
});
