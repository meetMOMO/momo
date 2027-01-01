import { expect, test } from 'vitest';
import { gapMarks, nowLine, relativeDay, withoutGapMarks } from '../dist/index.js';

const at = new Date('2027-01-01T16:30:00Z');
const hour = 3600_000;

test('105.8 · 日期、星期和钟点按用户的时区写，跟着回复的语言', () => {
  // Half past midnight in Shanghai is another day, another weekday and another year’s worth of 今天.
  expect(nowLine(at, 'Asia/Shanghai', 'zh-CN')).toContain('2027-01-02 星期六 00:30');
  expect(nowLine(at, 'America/New_York', 'zh-CN')).toContain('2027-01-01 星期五 11:30');
  expect(nowLine(at, 'Asia/Shanghai', 'en')).toContain('Saturday 2027-01-02, 00:30');
  // The clock goes back at this moment. The hour that is said twice is still that day.
  expect(nowLine(new Date('2026-11-01T06:30:00Z'), 'America/New_York', 'en')).toContain('Sunday 2026-11-01, 01:30');
});

test('105.8 · 不知道时区就说不知道，不用服务器的时区猜', () => {
  for (const zone of [null, undefined, '', 'Mars/Olympus']) {
    expect(nowLine(at, zone, 'zh-CN')).toMatch(/看不到.*不要猜/);
    expect(nowLine(at, zone, 'en')).toMatch(/cannot see.*do not guess/);
    for (const language of ['zh-CN', 'en'] as const) expect(nowLine(at, zone, language)).not.toMatch(/\d/);
  }
});

test.each([
  ['2027-01-02', '今天', 'today'],
  ['2027-01-03', '明天', 'tomorrow'],
  ['2027-01-01', '昨天', 'yesterday'],
  ['2027-01-09', '还有 7 天', 'in 7 days'],
  ['2026-12-02', '31 天前', '31 days ago'],
  // Days are counted on the calendar. One of these has 23 hours.
  ['2027-03-29', '还有 86 天', 'in 86 days']
])('105.8 · 安排的日期旁边写离今天多远 %s', (date, zh, en) => {
  expect(relativeDay(date, '2027-01-02', 'zh-CN')).toBe(zh);
  expect(relativeDay(date, '2027-01-02', 'en')).toBe(en);
});

test('105.8 · 隔了半天以上才标出来，标记照抄进回复时去掉', () => {
  const times = [0, 11.9 * hour, 24 * hour, 24 * hour + 60_000, 32 * 24 * hour];
  expect(gapMarks(times, 'zh-CN')).toEqual([
    '',
    '',
    '〔系统附注：和上面的对话隔了 12 小时〕',
    '',
    '〔系统附注：和上面的对话隔了 30 天〕'
  ]);
  expect(gapMarks([0, 25 * hour], 'en')).toEqual(['', '〔System note: sent 1 day after the messages above〕']);
  for (const near of [[], [0], [0, hour, 2 * hour], [NaN, 0]]) expect(gapMarks(near, 'zh-CN')).toBeUndefined();
  expect(withoutGapMarks('〔系统附注：和上面的对话隔了 30 天〕\n好久不见。')).toBe('好久不见。');
  expect(withoutGapMarks('〔System note: sent 1 day after the messages above〕 Hi again.')).toBe('Hi again.');
  expect(withoutGapMarks('〔随便写的〕好久不见。')).toBe('〔随便写的〕好久不见。');
});
