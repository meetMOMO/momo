import { expect, test } from 'vitest';
import { gapMarks, givesDay, mayTellDay, nowLine, relativeDay, withoutGapMarks } from '../dist/index.js';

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

test.each([
  '离三十号还早，慢慢挑。',
  '离 30 号还有一阵。',
  '二十一号之前都行。',
  '月底之前做完就来得及。',
  '还剩四周，一件一件来。',
  '还有两个星期呢。',
  '下个月的事，不急。',
  '春节前弄完就好。',
  '周六见！',
  'You still have four weeks.',
  'The 30th is a Saturday.',
  'January is long.'
])('016.8 · 可能说到安排是哪一天的回复认得出 · %s', text => {
  expect(mayTellDay(text, false)).toBe(true);
});

test('016.8 · 平常的话不算说到日期，今天和明天只对几天内的安排算', () => {
  for (const text of [
    '一起加油。',
    '一定顺利。',
    '周围安静吗？',
    '它倒是一点也不急。',
    'Sounds good.',
    'You may rest now.'
  ])
    expect(mayTellDay(text, true)).toBe(false);
  for (const text of ['今天地铁真挤。', '明天加油！', '累了一天，歇歇吧。', 'Good luck tomorrow!']) {
    expect(mayTellDay(text, true)).toBe(true);
    expect(mayTellDay(text, false)).toBe(false);
  }
});

test('016.8 · 用户自己说到的日子，和安排同一天的才算', () => {
  for (const text of ['三十号之前得洗完', '30号下午两点开始', '1月30日那天'])
    expect(givesDay(text, '2027-01-30')).toBe(true);
  for (const text of ['十号要交报告', '下周六要参加面试', '三号楼在哪', '周日想去爬山'])
    expect(givesDay(text, '2027-01-30')).toBe(false);
});

test('105.8 · 隔了半天以上才标出来', () => {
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
});

test('105.8 · 中间有没发给模型的话时写明还聊过，不当成一直没聊', () => {
  // The model is given the first and the last. The one in between was sent a minute before the last.
  const day = 24 * hour;
  expect(gapMarks([0, 3 * day], 'zh-CN', [0, 3 * day - 60_000])).toEqual([
    '',
    '〔系统附注：和上面的对话隔了 3 天，中间你们还聊过〕'
  ]);
  expect(gapMarks([0, 3 * day], 'en', [0, hour])).toEqual([
    '',
    '〔System note: sent 3 days after the messages above, and you two talked in between〕'
  ]);
  expect(gapMarks([0, 3 * day], 'zh-CN', [0, 0])).toEqual(['', '〔系统附注：和上面的对话隔了 3 天〕']);
  // Nothing stands above the first one that is given.
  expect(gapMarks([3 * day, 3 * day + 60_000], 'zh-CN', [0, 3 * day])).toBeUndefined();
});

test.each([
  ['〔系统附注：和上面的对话隔了 31 天〕\n好久不见。', '好久不见。'],
  ['〔系统附注：和上面的对话隔了 3 天，中间你们还聊过〕回来啦。', '回来啦。'],
  ['〔系统附注〕好久不见。', '好久不见。'],
  ['[系统附注：和上面的对话隔了 31 天] 好久不见。', '好久不见。'],
  ['【系统附注：和上面的对话隔了 31 天】好久不见。', '好久不见。'],
  ['（系统附注：和上面的对话隔了 31 天）好久不见。', '好久不见。'],
  ['〔和上面的对话隔了 31 天〕好久不见。', '好久不见。'],
  ['系统附注：和上面的对话隔了 31 天。好久不见。', '好久不见。'],
  ['系统附注：和上面的对话隔了 31 天\n好久不见。', '好久不见。'],
  ['〔系统附注：和上面的对话隔了 31 天\n好久不见。', '好久不见。'],
  ['〔系统附注：和上面的对话隔了 31 天', ''],
  ['〔System note: sent 1 day after the messages above〕 Hi again.', 'Hi again.'],
  ['[System note: sent 31 days after the messages above] Hi again.', 'Hi again.'],
  ['(sent 31 days after the messages above) Hi again.', 'Hi again.'],
  ['System note: sent 31 days after the messages above. Hi again.', 'Hi again.'],
  // What the answer says in its own words stays.
  ['〔随便写的〕好久不见。', '〔随便写的〕好久不见。'],
  ['好久不见，都 31 天没聊了（真的）。', '好久不见，都 31 天没聊了（真的）。'],
  ['我看不到系统附注：那是内部的。', '我看不到系统附注：那是内部的。']
])('105.8 · 标记照抄进回复时去掉，换了括号、没有括号也一样 · %s', (draft, text) => {
  expect(withoutGapMarks(draft)).toBe(text);
});
