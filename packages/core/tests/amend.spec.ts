import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  bareColor,
  canonicalColor,
  changeQuestion,
  saysMoreThanIt,
  colorInText,
  denies,
  proposals,
  simplified,
  spokeOfColor,
  withSubject,
  alsoCancels,
  amendAnswer,
  amendAsked,
  amendment,
  amendReply,
  changeProblem,
  claimsRemembered,
  mayAmend,
  mentionsCorrecting,
  mentionsKeeping,
  misstatement,
  noteRequest,
  withoutChange,
  type NamedChange,
  type Saved
} from '../dist/index.js';

// MOMO-US-119. Each set was written by somebody who had not seen the rules. The first was used to write them. The second
// and the third met them once before the rules learned from them, and only that run is a measurement: 12 of 30 and 22 of
// 40 corrections were read, with 1 of 30 and 0 of 40 other sentences taken for one. `after` is what is offered to the
// user today, and null marks one that no rule reads. That is harmless as long as nobody is told that it was changed.
// The code of a locker is null as well: since MOMO-US-115 was widened, no code that opens something is kept.
type Known = { title: string; date: string } | { name: string; relation: string } | { text: string };
type Sets = Record<
  'first' | 'second' | 'third',
  { yes: { saved: Known; said: string; after: string | null }[]; no: { saved?: Known; said: string }[] }
>;
const sets = JSON.parse(readFileSync(new URL('corrections.json', import.meta.url), 'utf8')) as Sets;
const at = new Date('2026-12-24T04:00:00Z');
const zone = 'Asia/Shanghai';
const item = (known: Known, id: number) =>
  ({
    kind: 'title' in known ? 'event' : 'name' in known ? 'person' : 'note',
    id: `${id}`,
    ...('name' in known ? { aliases: [] } : {}),
    ...known
  }) as Saved;
const change = (said: string, saved: Saved[]) => {
  const found = amendment(said, saved, at, zone);
  return found?.kind === 'change' ? found.change : undefined;
};
const interview: Saved = { kind: 'event', id: 'i', title: '参加面试', date: '2027-01-02' };
const dentist: Saved = { kind: 'event', id: 'd', title: '看牙', date: '2027-01-02' };

describe.each(Object.entries(sets))('119.1 · 第 %s 批说法', (_name, { yes, no }) => {
  const others = yes.map(({ saved }, i) => item(saved, i));
  test('认出的更正，改成的内容正确，也不会改到别的条目', () => {
    for (const [i, { saved, said, after }] of yes.entries()) {
      expect(change(said, [item(saved, i)])?.after ?? null, said).toBe(after);
      // Among everything else that is saved it finds the same one, or asks which.
      const among = amendment(said, others, at, zone);
      if (among?.kind === 'change') expect(among.change.target.id, said).toBe(`${i}`);
    }
  });
  test('不是在更正记忆的话，不改也不问', () => {
    for (const { saved, said } of no)
      for (const list of [others, saved ? [item(saved, 999)] : []])
        expect(amendment(said, list, at, zone), said).toBeUndefined();
  });
});

test('119.1 · 日期按说话那天和那件事所在的月份理解', () => {
  for (const [said, after] of [
    ['说错了，是下周日', '2027-01-03'],
    ['说错了，是周日', '2027-01-03'],
    ['说错了，是1月8号', '2027-01-08'],
    ['面试不是2号，是9号', '2027-01-09'],
    ['面试不是下周六，是下周日', '2027-01-03']
  ] as const)
    expect(change(said, [interview]), said).toMatchObject({ field: 'date', before: '2027-01-02', after });
  // Not a day, the same day, or without knowing where the user is.
  for (const said of ['面试不是2号，是32号', '说错了，是1月2号'])
    expect(change(said, [interview]), said).toBeUndefined();
  expect(amendment('说错了，是下周日', [interview], at, null)).toBeUndefined();
  expect(change('不对，停车位是C区', [{ kind: 'note', id: 'n', text: '停车位在地下二层B区' }])?.after).toBe(
    '停车位在地下二层C区'
  );
});

test('119.1 · 跨年的日期取离原来那件安排最近的一天，不会差出一年，也不会落在今天之前', () => {
  const party: Saved = { kind: 'event', id: 'p', title: '跨年音乐会', date: '2026-12-31' };
  const sunday: Saved = { kind: 'event', id: 's', title: '参加面试', date: '2026-12-27' };
  for (const [plan, said, after] of [
    [interview, '说错了，是12月30号', '2026-12-30'],
    [interview, '说错了，是12月31号不是1月2号', '2026-12-31'],
    [interview, 'Sorry, I misspoke, it is Dec 30', '2026-12-30'],
    [interview, '说错了，是十二月三十号', '2026-12-30'],
    [interview, '说错了，是2月3号', '2027-02-03'],
    [interview, '说错了，是2027年12月30号', '2027-12-30'],
    [party, '跨年音乐会是1月1号不是12月31号', '2027-01-01'],
    [party, '说错了，是1月2号', '2027-01-02'],
    [party, "Sorry, I misspoke, it's January 2nd", '2027-01-02'],
    // A day or a weekday on its own: the plan's month and week, or the next one when that is over.
    [party, '说错了，是1号不是31号', '2027-01-01'],
    [party, '说错了，是30号', '2026-12-30'],
    [sunday, '说错了，是周五', '2026-12-25'],
    [sunday, '说错了，是周三', '2026-12-30']
  ] as const)
    expect(change(said, [plan]), said).toMatchObject({ field: 'date', after });
  for (const said of ['说错了，是2月30号', '说错了，是2026年12月1号', '面试是12月20号，不是1月2号'])
    expect(change(said, [interview]), said).toBeUndefined();
});

test('119.1 · 改成刚过去的一天，不会当成下个月或明年的同一天', () => {
  const march = new Date('2027-03-08T04:00:00Z');
  const plan: Saved = { kind: 'event', id: 'i', title: '参加面试', date: '2027-03-10' };
  for (const said of [
    '面试是3月5号，不是3月10号',
    '说错了，面试是3月5号',
    'I misspoke, it is Mar 5',
    '面试是5号，不是10号',
    'I misspoke, it is the 5th'
  ])
    expect(amendment(said, [plan], march, zone), said).toBeUndefined();
  // The first week of the plan's month is over, so the one that is close to it is meant.
  expect(amendment('说错了，面试是5号', [{ ...plan, date: '2027-03-30' } as Saved], march, zone)).toMatchObject({
    change: { after: '2027-04-05' }
  });
});

test('119.2 · 记着的话里数字旁边有空格，也改得对，不会留下半个旧日期', () => {
  const birthday = '我妈的生日是 11 月 20 号';
  for (const [text, said, after] of [
    [birthday, '说错了，我妈的生日是 11 月 21 号', '我妈的生日是 11 月 21 号'],
    [birthday, '说错了，我妈的生日是11月21号', '我妈的生日是 11 月 21 号'],
    [birthday, '说错了，我妈的生日是 21 号', '我妈的生日是 11 月 21 号'],
    [birthday, '不是 20 号，是 21 号', '我妈的生日是 11 月 21 号'],
    [birthday, '不是 20 号，是 11 月 21 号', '我妈的生日是 11 月 21 号'],
    ['我妈的生日是11月20号', '说错了，我妈的生日是 11 月 21 号', '我妈的生日是11月21号'],
    ['我妈的生日是 1965 年 11 月 20 日', '说错了，我妈的生日是 11 月 21 号', '我妈的生日是 1965 年 11 月 21 号'],
    ['我和对象的纪念日是 5 月 20 日', '说错了，我和对象的纪念日是 5 月 21 日', '我和对象的纪念日是 5 月 21 日'],
    ['我每天 10 点睡觉', '不是 10 点，是 11 点', '我每天 11 点睡觉'],
    ['我每天 10 点睡觉', '不是10点，是11点', '我每天 11 点睡觉'],
    ['我的车位是 21 号', '我的车位不是 21 号，是 22 号', '我的车位是 22 号'],
    ['我的工位在 15 号桌', '不是 15 号桌，是 16 号桌', '我的工位在 16 号桌'],
    ['我 2019 年毕业', '不是 2019 年，是 2018 年', '我 2018 年毕业'],
    // The same without a space, where the new words are shorter or longer than the old ones.
    ['我妈的生日是十一月二十一号', '说错了，我妈的生日是十一月二十号', '我妈的生日是十一月二十号'],
    ['我妈的生日是11月21号', '说错了，我妈的生日是12月1号', '我妈的生日是12月1号'],
    ['我的工位在3排2座', '说错了，我的工位在12座', '我的工位在3排12座'],
    ['我每天跑 10.5 公里', '不是 10.5 公里，是 12 公里', '我每天跑 12 公里'],
    ['我的停车位是 B2 层 15 号', '说错了，我的停车位是 B3 层 15 号', '我的停车位是 B3 层 15 号'],
    // More than the year, the month or the day of the week is another.
    ['我妈的生日是11月20号', '不是20号，是1月2号', undefined],
    ['我妈的生日是11月20号', '不是11月20号，是1月2号', '我妈的生日是1月2号'],
    ['我妈的生日是1960年11月20号', '不是1960年11月20号，是1961年2月11号', '我妈的生日是1961年2月11号'],
    ['我的瑜伽课是周一下午1点', '说错了，我的瑜伽课是周三下午3点', '我的瑜伽课是周三下午3点'],
    ['我的瑜伽课是周一下午1点', '说错了，我的瑜伽课是周三', '我的瑜伽课是周三下午1点'],
    ['我每周一下午1点上瑜伽课', '说错了，我的瑜伽课是周三下午3点', undefined],
    ['我每周一下午1点上瑜伽课', '不是周一，是下午3点', undefined],
    ['我女儿的学校是 Lincoln School', '说错了，我女儿的学校是 Oak School', '我女儿的学校是 Oak School'],
    ['我的车停在公司地下车库', '说错了，我的车停在小区车库', '我的车停在小区车库']
  ] as const)
    expect(change(said, [{ kind: 'note', id: 'n', text }])?.after, `${text} / ${said}`).toBe(after);
  const yoga: Saved = { kind: 'event', id: 'y', title: '10 点的瑜伽课', date: '2027-01-02' };
  expect(change('不是 10 点，是 11 点', [yoga])).toMatchObject({ field: 'title', after: '11 点的瑜伽课' });
  // Part of a number is not that number, the new value is there already, or half of the old date would be left.
  for (const [text, said] of [
    ['我的车位是 21 号', '不是 1 号楼，是 2 号楼'],
    ['我的车位是21号', '不是1号，是2号'],
    ['我女儿今年十五岁', '不是五岁，是六岁'],
    ['我每天跑 10.5 公里', '不是 10，是 12'],
    ['我 10 点或 11 点睡觉', '不是 10 点，是 11 点'],
    ['我妈的生日是11月20号', '不是20号，是12月21号'],
    ['我妈的生日是 11 月 20 号', '不是 20 号，是 12 月 21 号'],
    ['我妈的生日是 2019 年 11 月 20 号', '不是 20 号，是 2018 年 11 月 20 号']
  ] as const)
    expect(change(said, [{ kind: 'note', id: 'n', text }]), `${text} / ${said}`).toBeUndefined();
});

test('119.6 · 只说不是哪天，不管怎么说，都不会把否认的那天当成新日期', () => {
  const concert: Saved = { kind: 'event', id: 'c', title: '看演唱会', date: '2027-01-02' };
  for (const said of [
    '演唱会不应该是下周日',
    '说错了，演唱会不应该是下周日',
    '不对，演唱会不应该是下周日',
    '演唱会不应该是下周日，我说错了',
    '说错了，我以为演唱会是下周日',
    '说错了，演唱会没定在下周日',
    '说错了，演唱会没有安排在下周日',
    '说错了，演唱会没说是下周日',
    '说错了，演唱会不会是下周日',
    '说错了，演唱会绝对不能是下周日',
    '说错了，演唱会不可能在下周日',
    '说错了，演唱会不是定在下周日',
    '说错了，演唱会不该写成下周日',
    '说错了，演唱会不一定是下周日',
    '演唱会并非下周日，说错了',
    '记错了，演唱会怎么会是下周日',
    '说错了，别记成下周日',
    // Denied after it is named.
    '说错了，下周日没有演唱会',
    '说错了，演唱会下周日不开',
    '说错了，演唱会不用是下周日',
    '说错了，下周日晚上没有演唱会',
    '说错了，下周日不是演唱会',
    '说错了，演唱会下周日取消了',
    '演唱会不是下周六，下周日也不行'
  ])
    expect(amendment(said, [concert], at, zone), said).toBeUndefined();
  const show: Saved = { kind: 'event', id: 'c', title: 'the concert', date: '2027-01-02' };
  for (const said of [
    "I misspoke, the concert can't be next Sunday",
    "I misspoke, the concert shouldn't be on Sunday",
    'My mistake, the concert is not going to be on Sunday',
    "I misspoke, I didn't say the concert was next Sunday, never on Sunday",
    'I misspoke, there is no concert next Sunday',
    'I misspoke, no concert next Sunday',
    "I misspoke, the concert next Sunday isn't happening",
    'My mistake, the concert next Sunday is cancelled'
  ])
    expect(amendment(said, [show], at, zone), said).toBeUndefined();
  // The other half still counts, and so does a slip that comes last.
  for (const said of [
    '说错了，演唱会不应该是下周六，应该是下周日',
    '演唱会不会是下周六，是下周日',
    '演唱会是下周日，我记错了',
    '说错了，没错是下周日',
    '说错了，没想到是下周日',
    '说错了，不过是下周日',
    '说错了，是下周日没错',
    '说错了，演唱会是下周日 我没看清楚'
  ])
    expect(change(said, [concert])?.after, said).toBe('2027-01-03');
  // The same goes for a person and for a kept note.
  const lin: Saved = { kind: 'person', id: 'l', name: '小林', aliases: [], relation: 'colleague' };
  for (const said of ['不对，小林不应该是我同学', '说错了，小林不会是我同学', '说错了，小林并非我同学'])
    expect(amendment(said, [lin], at, zone), said).toBeUndefined();
  expect(change('说错了，小林不应该是我同事，是我同学', [lin])?.after).toBe('classmate');
  const home: Saved = { kind: 'note', id: 'h', text: '我老家在绍兴' };
  expect(amendment('说错了，我老家不应该是嘉兴', [home], at, zone)).toBeUndefined();
});

test('119.6 · 「不是X，是Y」说的是另一件事、另一个人时，不改也不问', () => {
  for (const said of [
    '我女儿的家长会不是下周六，是下周日',
    '家长会不是下周六，是下周日',
    '生日聚会不是下周六，是下周日',
    '超市促销不是下周六，是下周日',
    '不是下周六，家长会是下周日',
    '不是下周六，是下周日开家长会',
    '不是下周六开会，是下周日',
    '圣诞节不是下周六，是明天',
    '面试不是下周六就是下周日',
    '家长会的时间说错了，不是下周六，是下周日',
    '家长会，不是下周六，是下周日',
    '见面不是下周六，是下周日',
    'The bake sale is not next Saturday, it is next Sunday',
    'The bake sale, it is next Sunday, not next Saturday',
    // The same kind of thing, but somebody else's.
    '我同学的面试不是下周六，是下周日',
    '小林的面试不是下周六，是下周日',
    '我女儿的面试不是下周六，是下周日',
    '他的面试不是下周六，是下周日',
    '他面试不是下周六，是下周日',
    '我女儿面试说错了，是下周日',
    '小王和小林的面试不是下周六，是下周日',
    '我同学下周六的面试说错了，是下周日'
  ])
    expect(amendment(said, [interview], at, zone), said).toBeUndefined();
  const recital: Saved = { kind: 'event', id: 'e', title: 'piano recital', date: '2027-01-02' };
  for (const said of [
    "My friend's recital is next Sunday, not next Saturday",
    'Her recital is next Sunday, not next Saturday'
  ])
    expect(amendment(said, [recital], at, zone), said).toBeUndefined();
  const show: Saved = { kind: 'event', id: 's', title: 'the concert', date: '2027-01-02' };
  expect(amendment("Sorry, the day is wrong, my friend's concert is next Sunday", [show], at, zone)).toBeUndefined();
  // With somebody is still the user's own, and so is a plan that names them.
  const party: Saved = { kind: 'event', id: 'p', title: '同学聚会', date: '2027-01-02' };
  const film: Saved = { kind: 'event', id: 'f', title: '和小林看电影', date: '2027-01-02' };
  const visit: Saved = { kind: 'event', id: 'v', title: '陪爸爸体检', date: '2027-01-02' };
  for (const [plan, said] of [
    [interview, '我的面试不是下周六，是下周日'],
    [interview, '公司的面试不是下周六，是下周日'],
    [party, '同学聚会不是下周六，是下周日'],
    [party, '我和同学的聚会不是下周六，是下周日'],
    [film, '和小林的电影不是下周六，是下周日'],
    [film, '小林的电影不是下周六，是下周日'],
    [visit, '他的体检不是下周六，是下周日'],
    [visit, '我爸的体检不是下周六，是下周日'],
    [recital, "It's my recital, not next Saturday but next Sunday"]
  ] as const)
    expect(change(said, [plan])?.after, said).toBe('2027-01-03');
  const lin: Saved = { kind: 'person', id: 'l', name: '小林', aliases: [], relation: 'classmate' };
  const marcus: Saved = { kind: 'person', id: 'm', name: 'Marcus', aliases: [], relation: 'classmate' };
  for (const said of [
    '今天来的不是小林，是小王',
    '刚才打电话的是小王，不是小林',
    '昨天跟我吃饭的不是小林，是小王',
    '我不叫小林，我叫小王',
    '小林的同事不是我同学，是我老师',
    '小林的姐姐是我老师，不是我同学',
    '老张不是我同学，是我老师',
    '小林和小王不是同学，是同事',
    '我不是同学，是老师',
    '今天开会的不是小林，是新来的',
    '班长不是小林，是小王',
    '小林不是一般的同学，是最好的朋友',
    '小林的公司不是同学开的，是老师开的',
    "Marcus's brother is not my classmate, he's my teacher"
  ])
    expect(amendment(said, [lin, marcus], at, zone), said).toBeUndefined();
  const run: Saved = { kind: 'note', id: 'r', text: '我周末常去河边跑步' };
  const bag: Saved = { kind: 'note', id: 'b', text: '我给女儿买了紫色书包' };
  const season: Saved = { kind: 'note', id: 's', text: '我喜欢的季节是秋天' };
  const hotpot: Saved = { kind: 'event', id: 'h', title: '和小雅吃火锅', date: '2027-01-09' };
  for (const said of [
    '说错了，我喜欢的不是紫色，是蓝色',
    '说错了，我喜欢的不是跑步，是游泳',
    '说错了，我喜欢的是蓝色',
    '今天约会的地方不是河边，是公园',
    '今天去的不是河边，是山上',
    '这条裙子不是紫色，是蓝色',
    '天空不是紫色，是蓝色',
    '昨天吃的不是火锅，是烤肉',
    'What I bought today was not a 书包, it was a 背包'
  ])
    expect(amendment(said, [run, bag, season, hotpot], at, zone), said).toBeUndefined();
});

test('119.6 · 别人的婚礼、生日和演出，说是谁的也认得出是哪件安排', () => {
  for (const [title, ...lines] of [
    ['参加婚礼', '我表哥的婚礼不是下周六，是下周日', '他的婚礼不是下周六，是下周日', '说错了，我同学的婚礼是下周日'],
    ['参加生日聚会', '我妈的生日聚会不是下周六，是下周日'],
    ['参加毕业典礼', '我女儿的毕业典礼不是下周六，是下周日'],
    ['看演唱会', '他的演唱会不是下周六，是下周日'],
    ['听讲座', '老师的讲座不是下周六，是下周日'],
    ['a wedding', "Emma's wedding is next Sunday, not next Saturday"]
  ] as const)
    for (const said of lines)
      expect(change(said, [{ kind: 'event', id: 'e', title, date: '2027-01-02' }]), said).toMatchObject({
        ...{ field: 'date', before: '2027-01-02', after: '2027-01-03' }
      });
  // What the user does alone is not the friend's, and one relative's party not another's.
  for (const [title, said] of [
    ['考试', '我同学的考试不是下周六，是下周日'],
    ['看牙', '我女儿的看牙不是下周六，是下周日'],
    ['参加爸爸的生日聚会', '我妈的生日聚会不是下周六，是下周日']
  ] as const)
    expect(change(said, [{ kind: 'event', id: 'e', title, date: '2027-01-02' }]), said).toBeUndefined();
});

test('119.6 · 前半句说的是另一件事时不问，只是说看过、问过的照样认得出', () => {
  for (const said of [
    '我和小林约了吃饭，不是下周六，是下周日',
    '我订了餐厅，不是下周六，是下周日',
    '家长会改了时间，不是下周六，是下周日',
    'I booked the restaurant, it is next Sunday, not next Saturday'
  ])
    expect(amendment(said, [interview], at, zone), said).toBeUndefined();
  for (const said of [
    '我看了一下，不是下周六，是下周日',
    '我又看了一遍通知，不是下周六，是下周日',
    '问过老师了，不是下周六，是下周日',
    '我跟他们确认过了，不是下周六，是下周日',
    '不好意思打扰一下，不是下周六，是下周日',
    '我跟你说过了，不是下周六，是下周日',
    '对了，不是下周六，是下周日',
    '我问了一下 HR，不是下周六，是下周日',
    'I looked it up, it is next Sunday, not next Saturday'
  ])
    expect(change(said, [interview])?.after, said).toBe('2027-01-03');
});

test('119.6 · 说的是另一位家人时不问，同一位换个叫法照样认得出', () => {
  const at = new Date('2026-12-24T04:00:00Z');
  const family: Saved[] = [
    { kind: 'note', id: 'son', text: '我儿子在一小读书' },
    { kind: 'note', id: 'school', text: 'My son goes to Lincoln School' },
    { kind: 'note', id: 'tea', text: '我妈妈喜欢喝龙井' },
    { kind: 'event', id: 'check', title: '陪妈妈体检', date: '2027-01-02' }
  ];
  const read = (text: string) => amendment(text, family, at, 'Asia/Shanghai');
  for (const text of [
    '我女儿不在一小，在二小',
    '我闺女读的不是一小，是二小',
    'My daughter goes to Oak School, not Lincoln School',
    '我爸喜欢的不是龙井，是普洱',
    '爸爸体检不是下周六，是下周日',
    '说错了，我爸体检是下周日'
  ])
    expect.soft(read(text), text).toBeUndefined();
  for (const [text, id, after] of [
    ['我儿子不在一小，在二小', 'son', '我儿子在二小读书'],
    ['不在一小，在二小', 'son', '我儿子在二小读书'],
    ['My son goes to Oak School, not Lincoln School', 'school', 'My son goes to Oak School'],
    ['母亲喜欢的不是龙井，是普洱', 'tea', '我妈妈喜欢喝普洱'],
    ['我妈体检不是下周六，是下周日', 'check', '2027-01-03'],
    ['说错了，体检是下周日', 'check', '2027-01-03']
  ] as const) {
    expect.soft(read(text), text).toMatchObject({ kind: 'change', change: { target: { id }, after } });
  }
});

test('119.6 · 没有点名但说的就是那一件，照样认得出', () => {
  for (const said of [
    '不是下周六，是下周日',
    '说错了，是下周日不是下周六',
    '我刚才说的不是下周六，是下周日',
    '日期不是下周六，是下周日，麻烦改一下',
    'Sorry, not next Saturday, next Sunday',
    // Said politely, after a look, or with a time of day.
    '抱歉，不是下周六，是下周日',
    '不好意思，不是下周六，是下周日',
    '不好意思说错了，是下周日',
    '对不起，不是下周六，是下周日',
    '更正，不是下周六是下周日',
    '更正：不是下周六，是下周日',
    '等一下，不是下周六，是下周日',
    '我看了一下，不是下周六，是下周日',
    '刚翻了短信，不是下周六，是下周日',
    '不是下周六上午，是下周日上午',
    '不是下周六上午十点，是下周日下午3点半',
    '说错了，是下周日上午',
    '不是1月2号下午，是1月3号下午',
    // After a word of surprise, or with the arrangement itself as the subject.
    '哦不对，是下周日',
    '啊不对，是下周日',
    '等一下，不对，是下周日',
    '说错了，约的是下周日',
    '说错了，定的是下周日'
  ])
    expect(change(said, [interview])?.after, said).toBe('2027-01-03');
  const visit: Saved = { kind: 'event', id: 'v', title: 'a dentist appointment', date: '2027-01-08' };
  for (const said of [
    'My bad, it is the 9th, not the 8th',
    'I just checked, it is the 9th, not the 8th',
    'Hey, the date is the 9th, not the 8th',
    'It is the 9th in the morning, not the 8th',
    'Sorry, it should be the 9th, not the 8th'
  ])
    expect(change(said, [visit])?.after, said).toBe('2027-01-09');
  const lin: Saved = { kind: 'person', id: 'l', name: '小林', aliases: [], relation: 'classmate' };
  for (const [said, after] of [
    ['小林是我同事，不是同学', 'colleague'],
    ['我和小林不是同学，是同事', 'colleague'],
    ['小林其实不是我同学，是我老师', 'teacher'],
    ['小林的确不是我同学，是我老师', 'teacher'],
    ['小林哪里是我同学，是我老师', 'teacher'],
    ['他不是我同学，是我同事', 'colleague'],
    ['说错了，不是小林，是小王', '小王'],
    ['我刚才说的不是小林，是小王', '小王'],
    ['我同学不是小林，是小王', '小王']
  ] as const)
    expect(change(said, [lin])?.after, said).toBe(after);
  const run: Saved = { kind: 'note', id: 'r', text: '我周末常去河边跑步' };
  for (const said of ['不是河边，是公园', '我跑步的地方不是河边，是公园', '说错了，我去的不是河边，是公园'])
    expect(change(said, [run])?.after, said).toBe('我周末常去公园跑步');
  const home: Saved = { kind: 'note', id: 'h', text: '我家在梅花园小区' };
  expect(change('说错了，我住在桂花园，不是梅花园', [home])?.after).toBe('我家在桂花园小区');
});

test('119.6 · 说的是自己的名字，不会去改身边的人', () => {
  const wang: Saved = { kind: 'person', id: 'w', name: '小王', aliases: [], relation: 'friend' };
  const jon: Saved = { kind: 'person', id: 'j', name: 'Jon', aliases: [], relation: 'friend' };
  for (const said of [
    '说错了，我叫小汪',
    '我说错了，我的名字是小汪',
    '说错了，我的名字叫小汪',
    '我的名字写错了，是小汪',
    '我名字写错了，应该是小汪',
    '说错了，我叫小汪，不叫小王',
    '说错了，叫我小汪',
    '说错了，我姓汪，叫小汪',
    '说错了，我姓汪，不叫小王，叫小汪',
    '我的名字写错了，不是小王，是小汪',
    '说错了，我姐姐叫小汪',
    'I misspoke, my name is Jan',
    'I spelled my name wrong, it is Jan'
  ])
    expect(amendment(said, [wang, jon], at, zone), said).toBeUndefined();
  for (const [said, after] of [
    ['名字写错了，是小汪', '小汪'],
    ['说错了，他叫小汪', '小汪'],
    ['说错了，我朋友叫小汪', '小汪'],
    ['我朋友的名字写错了，是小汪', '小汪'],
    ['我把他的名字写错了，应该是小汪', '小汪']
  ] as const)
    expect(change(said, [wang]), said).toMatchObject({ target: { id: 'w' }, field: 'name', after });
  expect(change('I misspoke, his name is Jan', [jon])?.after).toBe('Jan');
});

test('119.4 · 点了名就改那一件，没点名又有两件就问', () => {
  expect(amendment('说错了，是下周日', [interview, dentist], at, zone)).toMatchObject({
    kind: 'which',
    changes: [{ target: { id: 'i' } }, { target: { id: 'd' } }]
  });
  expect(change('看牙说错了，是下周日', [interview, dentist])?.target.id).toBe('d');
  expect(amendment('说错了，是下周日', [], at, zone)).toBeUndefined();
});

test('119.6 · 转述、假设、不确定和真的变了，都不算更正', () => {
  for (const said of [
    '面试改到下周日了',
    '小林说面试不是下周六，是下周日',
    '如果面试不是下周六，是下周日就好了',
    '面试是不是下周日？',
    '面试好像不是下周六，可能是下周日',
    '老师今天把答案讲错了，是下周日'
  ]) {
    expect(amendment(said, [interview], at, zone), said).toBeUndefined();
  }
  expect(mayAmend('今天天气不错')).toBe(false);
});

test('119.1 · 只有简短的同意或拒绝才算回答', () => {
  for (const said of ['对', '嗯，改吧', '好的', '是的，谢谢', 'yes', 'Yes, please.', 'go ahead'])
    expect(amendAnswer(said), said).toBe('yes');
  for (const said of ['不用了', '算了', '别改', 'no', 'never mind']) expect(amendAnswer(said), said).toBe('no');
  for (const said of ['对了，今天下雨', '好累', '不想上班', '好的面试官会笑', 'no idea what to wear', '是下周一'])
    expect(amendAnswer(said), said).toBeUndefined();
});

test('119.3 · 喜好和称呼说错了，读出新的和否认的', () => {
  expect(misstatement('说错了，我喜欢的是蓝色')).toMatchObject({ text: '我喜欢蓝色', slipped: true });
  expect(misstatement('我喜欢的不是紫色，是蓝色')).toMatchObject({ text: '我喜欢蓝色', denied: ['紫色'] });
  expect(misstatement('我现在喜欢绿色')).toBeUndefined();
  expect(misstatement('我朋友说错了，我喜欢蓝色')).toBeUndefined();
});

// The color on record after a message. `last` is the message before it with Momo's answer.
function colorAfter(said: string, before = '紫色', last?: { input: string; reply: string }) {
  const bare = bareColor(said, before);
  const input = bare
    ? last && spokeOfColor(said, { gave: false, ...last }, before, at)
      ? bare
      : said
    : withSubject(said, before);
  const wrong = misstatement(input);
  const text = wrong?.slipped || (wrong && denies(wrong, before)) ? wrong.text : input;
  const found = colorInText(text, before) ? undefined : proposals(text, at, before).find(({ key }) => key === 'color');
  return found ? found.value : before;
}
test.each([
  '我最喜欢的颜色其实是蓝色',
  '我最喜欢的颜色应该是蓝色',
  '我最喜欢的颜色改成蓝色了',
  '我最喜欢的颜色换成了蓝色',
  '我最喜欢的颜色从紫色变成蓝色了',
  '把我最喜欢的颜色改成蓝色吧',
  '我最喜欢的颜色不是紫色，是蓝色',
  '我最喜欢的颜色不是紫色是蓝色',
  '我最喜欢的颜色是蓝色，不是紫色',
  '我最喜欢的颜色不是紫色了，现在是蓝色',
  '我最喜欢的不是紫色，是蓝色',
  '别再说我喜欢紫色了，我喜欢的是蓝色',
  '我以前喜欢紫色，但现在更喜欢蓝色',
  '其实我最喜欢蓝色啦',
  '蓝色才是我最喜欢的颜色',
  '我不喜欢紫色了，喜欢蓝色',
  '我最喜歡的顏色其實是藍色',
  '我最喜歡的顏色不是紫色，是藍色',
  '說錯了，我最喜歡的是藍色',
  'My favorite color is actually blue',
  'my favourite colour is blue now',
  "My favorite color isn't purple, it's blue",
  'My favorite color is blue, not purple',
  'Change my favorite color to blue, please',
  // A word about writing or a joke that is not about these words.
  '翻译作业终于写完了，我最喜欢的颜色是蓝色',
  '帮我润色完了谢谢，对了，我最喜欢的颜色是蓝色',
  '我妈是翻译，我最喜欢的颜色是蓝色',
  '怎么说呢，我最喜欢的颜色其实是蓝色',
  '不骗你，我最喜欢的颜色其实是蓝色',
  '我最喜欢的颜色改成蓝色了，今天同事跟我开玩笑说我善变',
  'Please answer in English. My favorite color is actually blue',
  // These were read before, too.
  '说错了，我最喜欢的颜色是蓝色',
  '我现在更喜欢蓝色',
  '我不喜欢紫色了，我喜欢蓝色'
])('119.3 · 更正喜欢的颜色，换个说法也算 %s', said => {
  expect(colorAfter(said)).toBe('蓝色');
});

test.each([
  '我妈最喜欢的颜色其实是蓝色',
  '我朋友最喜欢的颜色不是紫色，是蓝色',
  '我妹不喜欢紫色了，喜欢蓝色',
  '蓝色才是我妈最喜欢的颜色',
  '你最喜欢的颜色其实是蓝色吧',
  '那件衣服其实是蓝色',
  '那件衣服不是紫色，是蓝色',
  '我的车现在换成蓝色了',
  '我不喜欢紫色的裙子，喜欢蓝色',
  '我最喜欢的花不是紫色，是蓝色',
  '我最喜欢的颜色其实是蓝色吗？',
  '我最喜欢的颜色应该是蓝色吧',
  '要是我最喜欢的颜色是蓝色就好了',
  '希望我最喜欢的颜色是蓝色',
  '帮我写一句话：我最喜欢的颜色其实是蓝色',
  '帮我写首诗，说我最喜欢的颜色改成蓝色了',
  '把「我最喜欢的颜色其实是蓝色」翻译成英文',
  '翻译一下，我最喜欢的颜色其实是蓝色',
  "My mom's favorite color is actually blue",
  'Is my favorite color actually blue?',
  'I wish my favorite color was blue',
  // Nobody is named as the one who likes blue, or it is somebody the rules do not know.
  '我奶奶以前喜欢紫色，现在喜欢蓝色',
  '宝宝不喜欢紫色了，喜欢蓝色',
  '小雨不喜欢紫色了，喜欢蓝色',
  '小雨跟我说喜欢紫色，其实喜欢蓝色',
  '你以前喜欢紫色，现在喜欢蓝色',
  '阿嬤以前愛穿紫色，現在喜歡藍色',
  // One of several things.
  '她织了三条围巾，我最喜欢的是蓝色',
  '我最喜欢的其实是蓝色',
  "I don't wear gold, I like silver",
  // Words for a text, in whatever order.
  '我最喜欢的颜色其实是蓝色，帮我翻译成英文',
  '用英语怎么说，我最喜欢的颜色其实是蓝色',
  '帮我写句台词，我最喜欢的颜色其实是蓝色',
  '歌里唱，我最喜欢的颜色其实是蓝色',
  'My favorite color is actually blue, translate this into Chinese',
  // Taken back at once, or a guess.
  '我最喜欢的颜色其实是蓝色，骗你的',
  '我最喜欢的颜色改成蓝色了，开玩笑的啦',
  'My favorite color is actually blue, just kidding',
  '我最喜欢的颜色应该是蓝色，不确定',
  '我也不太确定，我最喜欢的颜色应该是蓝色'
])('119.6 · 别人的、东西的、问句、愿望和要写的字，不改喜欢的颜色 %s', said => {
  expect(colorAfter(said)).toBe('紫色');
});

test('119.3 · 只说「是蓝色」，没有别的话才可能是在说喜欢的颜色', () => {
  for (const said of [
    '说错了，是蓝色',
    '不对，是蓝色',
    '不是紫色，是蓝色',
    '是蓝色啦，不是紫色',
    '你记错了，应该是蓝色',
    '說錯了，是藍色的',
    'sorry, I meant blue',
    "No, it's blue, not purple"
  ])
    expect(bareColor(said, '紫色'), said).toBe('说错了，我喜欢蓝色');
  // That was right until now.
  expect(bareColor('早就不喜欢了，现在喜欢蓝色', '紫色')).toBe('我现在喜欢蓝色');
  for (const said of [
    '是蓝色',
    '说错了，是紫色',
    '说错了，不是红色，是蓝色',
    '说错了，是蓝色和绿色',
    '说错了，不喜欢蓝色',
    '不对，是蓝色吗',
    '不对，天空是蓝色',
    '不对，你喜欢的是蓝色',
    '说错了，是蓝色的裙子',
    '不对，是周三不是周四',
    'no, the dress is blue'
  ])
    expect(bareColor(said, '紫色'), said).toBeUndefined();
});
const gave = '我最喜欢的颜色是紫色';
test.each([
  ['说错了，是蓝色', gave, '紫色很好看。你今天的衣服也是紫色吗？'],
  ['不对，是蓝色', gave, '紫色很有气质！是从小就喜欢吗？'],
  ['不对，是蓝色', gave, '记住了，你最喜欢紫色。'],
  ['不是，是蓝色', gave, '原来喜欢紫色呀，真好。'],
  ['不是紫色，是蓝色', gave, '紫色很神秘，也很温柔。'],
  ['sorry, I meant blue', 'My favorite color is purple', 'Lovely! Why purple?'],
  ['不对，是蓝色', '我喜欢什么颜色？', '你提过自己喜欢紫色。'],
  ['不对，是蓝色', '你还记得我喜欢什么吗', '你喜欢紫色呀，上次你说过。'],
  ['不對，是藍色', '我喜歡什麼顏色', '你提過自己喜歡紫色。'],
  ["No, it's blue", 'What color do I like?', 'Your favorite color is purple.'],
  ['不是，是蓝色', '随便聊聊', '你最喜欢的颜色是紫色，对吧？'],
  ['早就不喜欢了，现在喜欢蓝色', '给我挑个手机壳', '给你选了紫色的，因为你最喜欢紫色。']
])('119.3 · 刚说到喜欢的颜色，只说「是蓝色」也算 %s · %s · %s', (said, input, reply) => {
  expect(colorAfter(said, '紫色', { input, reply })).toBe('蓝色');
});

test.each([
  // The answer to what Momo asked about a thing.
  ['不是，是蓝色的', gave, '紫色很好看。你今天的衣服也是紫色吗？'],
  ['不是，是蓝色的', gave, '紫色呀，那你的房间也是这样吗？'],
  ['不对，是蓝色', gave, '你的新包也是这个颜色吗？'],
  ['不是，是蓝色的', '我今天买了个新杯子', '是你喜欢的紫色吗？'],
  ["No, it's blue", 'I bought a new bike today', 'Nice! Is it purple, your favorite?'],
  ['错啦，是蓝色', '猜猜我今天穿的什么颜色', '紫色？你最喜欢紫色了。'],
  ['不是啦，是蓝色', '猜猜我今天穿的什么颜色', '紫色，你最喜欢紫色了。'],
  ['不对，是蓝色', '猜猜我买了什么颜色的包', '你喜欢紫色。'],
  // A thing came up, or a note that has the color in it.
  ['不是紫色，是蓝色', gave, '紫色真好。你上次买的裙子就是紫色的。'],
  ['说错了，是蓝色', '我最喜欢的颜色是紫色，今天买了条绿色裙子', '真好看。'],
  ['说错了，是蓝色', '我买了紫色的杯子', '你喜欢紫色。'],
  ['不是紫色，是蓝色', '帮我记住我给女儿买了紫色书包', '记下了：「我给女儿买了紫色书包」。'],
  ['不是紫色，是蓝色', '帮我看看这朵花', '这是紫罗兰，紫色的，大家都爱。'],
  // Somebody else likes it, or Momo does.
  ['说错了，是蓝色', '我妈生日快到了，她也喜欢紫色', '那送她紫色的围巾吧，她喜欢紫色，一定会高兴。'],
  ['不对，是蓝色', '我妈喜欢什么颜色', '你说过你妈妈喜欢紫色。'],
  ['不对，是蓝色', '你自己喜欢什么颜色', '我也喜欢紫色。']
])('119.6 · 说的是东西或者别人，只说「是蓝色」不改 %s · %s · %s', (said, input, reply) => {
  expect(colorAfter(said, '紫色', { input, reply })).toBe('紫色');
});

test('119.6 · 没有记着颜色时，首饰和要写的字', () => {
  const first = (said: string) =>
    colorInText(said) ? undefined : proposals(said, at).find(({ key }) => key === 'color')?.value;
  for (const said of ['I love gold', 'I prefer silver', '翻译一下，我最喜欢的颜色是蓝色'])
    expect(first(said), said).toBeUndefined();
  // What Momo writes may be about the user. It only never takes the place of what is on record.
  expect(first('帮我写个自我介绍，我最喜欢的颜色是蓝色')).toBe('蓝色');
});

test('119.3 · 爱好用同样的说法更正也算', () => {
  const hobbies = (said: string) => {
    const wrong = misstatement(said);
    const text = wrong?.slipped || (wrong && denies(wrong, '摄影')) ? wrong.text : said;
    return proposals(text, at, null, new Set(['摄影'])).map(({ value }) => value);
  };
  for (const said of [
    '我的爱好其实是画画',
    '我的爱好应该是画画',
    '我的爱好改成画画了',
    '我的爱好不是摄影，是画画',
    '我其实喜欢画画',
    'My hobby is actually drawing',
    "My hobby is not photography, it's drawing"
  ])
    expect(hobbies(said), said).toEqual(['画画']);
  // Several can be right at the same time, so only the one that is named was wrong.
  expect(denies(misstatement("My hobby is not photography, it's drawing")!, '摄影')).toBe(true);
  for (const said of [
    '我妈的爱好其实是画画',
    '你的爱好其实是画画',
    '说错了，是画画',
    '她们演了三个节目，我最喜欢的是跳舞'
  ])
    expect(hobbies(said), said).toEqual([]);
});

test('119.3 · 名字写的是繁体字，更正时还是那几个字', () => {
  expect(misstatement('说错了，我叫小劉')).toMatchObject({ text: '我叫小劉' });
});
// Written by somebody who had not seen the rules: 40 corrections and 40 other sentences. None of the corrections was read
// before, and 17 at the first try of the new rules, which is the only measurement here. Later the rules learned 9 more from
// them, and lost as many again, because what read those also took somebody else's color and the color of a thing. Nothing
// else has ever changed the color.
test('119.3 · 没看过代码的人写的句子', () => {
  type Line = { group: string; text: string; had: string; want: string; after?: { who: string; text: string } };
  const lines = JSON.parse(readFileSync(new URL('color-corrections.json', import.meta.url), 'utf8')) as Line[];
  const color = (word: string) => canonicalColor(simplified(word)) ?? word;
  const right = (group: string) =>
    lines.filter(line => {
      const { after } = line;
      // What Momo had been asked was not written down.
      const last =
        after &&
        (after.who === 'user' ? { input: after.text, reply: '' } : { input: '我喜欢什么颜色？', reply: after.text });
      return line.group === group && colorAfter(line.text, color(line.had), last) === color(line.want);
    }).length;
  expect(right('none')).toBe(40);
  expect(right('change')).toBeGreaterThanOrEqual(17);
});

test('119.8 · 改成敏感内容时不给出新内容', () => {
  const note: Saved = { kind: 'note', id: 'n', text: '我周三下午去游泳' };
  const found = amendment('不是游泳，是去看抑郁症', [note], at, zone);
  expect(found).toEqual({ kind: 'sensitive', target: { kind: 'note', id: 'n' }, before: note.text });
  // A space beside the number does not make an address anything else.
  const floor: Saved = { kind: 'note', id: 'f', text: '我家在 3 楼' };
  expect(amendment('不是 3 楼，是 16 号楼', [floor], at, zone)).toMatchObject({ kind: 'sensitive' });
  expect(change('不是 3 楼，是 5 楼', [floor])?.after).toBe('我家在 5 楼');
});

test('119.8 · 敏感内容对得上几条都不给出来，也不写进要保存的改动', () => {
  const notes: Saved[] = ['我周三下午去游泳', '我周五晚上也去游泳', '我周日陪女儿游泳'].map((text, i) => ({
    kind: 'note',
    id: `n${i}`,
    text
  }));
  const plans: Saved[] = [interview, { ...interview, id: 'j', title: '准备面试' }];
  for (const [said, saved, secret] of [
    ...[1, 2, 3].map(n => ['不是游泳，是去看抑郁症', notes.slice(0, n), /抑郁/] as const),
    ['不是游泳，是去做化疗', notes, /化疗/],
    ['说错了，不是游泳，是治糖尿病', notes, /糖尿病/],
    ['说错了，不是面试，是看病', plans.slice(0, 1), /看病/],
    ['说错了，不是面试，是看病', plans, /看病/],
    // The rules for plans alone do not know this one.
    ['说错了，不是面试，是还信用卡', plans, /信用卡/],
    ['说错了，不是面试，是还信用卡', [...notes, plans[0]!], /信用卡/]
  ] as const) {
    const found = amendment(said, saved, at, zone);
    expect(['sensitive', 'withheld'], said).toContain(found?.kind);
    expect(JSON.stringify(found), said).not.toMatch(secret);
  }
  expect(amendment('不是游泳，是去看抑郁症', notes, at, zone)).toEqual({
    kind: 'withheld',
    things: notes.map(note => ({ target: { kind: 'note', id: note.id }, before: (note as { text: string }).text }))
  });
  // A person cannot be put on hold, and what is never kept is nobody's name.
  const lin: Saved = { kind: 'person', id: 'l', name: '小林', aliases: [], relation: 'classmate' };
  const games: Saved[] = ['我周三和小林打球', '我周五和小林游泳'].map((text, i) => ({
    kind: 'note',
    id: `g${i}`,
    text
  }));
  for (const said of ['不是小林，是心理咨询师', '不是小林，是债主']) {
    expect(amendment(said, [lin, games[0]!], at, zone), said).toEqual({
      kind: 'sensitive',
      target: { kind: 'note', id: 'g0' },
      before: '我周三和小林打球'
    });
    expect(amendment(said, [lin, ...games], at, zone), said).toMatchObject({
      kind: 'withheld',
      things: [{ target: { id: 'g0' } }, { target: { id: 'g1' } }]
    });
    expect(amendment(said, [lin], at, zone), said).toBeUndefined();
  }
  // Asked again before anything is written.
  expect(changeProblem({ field: 'text', before: '我周三下午去游泳', after: '我周三下午去看抑郁症' })).toBe('sensitive');
  expect(changeProblem({ field: 'title', before: '参加面试', after: '参加看病' })).toBe('sensitive');
  for (const after of ['我周三下午去做透析', '我周三要还小陶三千', '我周三的门禁码是 4321', '我周三吃两片二甲双胍'])
    expect(changeProblem({ field: 'text', before: '我周三下午去游泳', after }), after).toBe('sensitive');
  expect(changeProblem({ field: 'text', before: '我周三下午去游泳', after: '我周四下午去游泳' })).toBeUndefined();
  for (const language of ['zh-CN', 'en'] as const) {
    const reply = amendReply(language, { kind: 'withheld', befores: ['我周三下午去游泳', '我周五晚上也去游泳'] });
    expect(reply).toMatch(/我周三下午去游泳.*我周五晚上也去游泳/);
  }
  // Too long to be kept: that one is not offered, the other still is.
  const long: Saved = { kind: 'note', id: 'long', text: `游泳${'很'.repeat(97)}累` };
  expect(change('不是游泳，是打羽毛球', [notes[0]!, long])?.target.id).toBe('n0');
});

test('119.4 · 答复写明原值和新值，没有改动时不会说改好了', () => {
  const moved: NamedChange = {
    target: { kind: 'event', id: 'i' },
    field: 'date',
    before: '2027-01-02',
    after: '2027-01-03',
    label: '参加面试'
  };
  expect(amendReply('zh-CN', { kind: 'ask', change: moved })).toMatch(/2027-01-02（周六）.*2027-01-03（周日）/);
  expect(amendReply('en', { kind: 'ask', change: moved })).toMatch(/2027-01-02 \(Sat\).*2027-01-03 \(Sun\)/);
  expect(mentionsCorrecting('说错了，是下周日')).toBe(true);
  expect(mentionsCorrecting('我同事说错了')).toBe(false);
  // What the reply teaches, and corrections without “说错了”.
  for (const said of [
    '看牙是 9 号，不是 8 号',
    '哦不对，是下周日',
    'the dentist is on the 9th, not the 8th',
    '说错了，不是糖醋鱼，是红烧肉',
    '说错了，不是小王，是小张',
    '小芹不是我前同事，是我前房东',
    'Marcus is my brother in law lol not my cousin'
  ])
    expect(mentionsCorrecting(said), said).toBe(true);
  // Work on a text may well have changed something, and an everyday refusal corrects nothing.
  for (const said of [
    '帮我翻译：他不是老师，是医生',
    '润色一下：这不是结束，是开始',
    '把下面这段的错别字改一下，我怕写错了',
    'Rewrite this: it is not a bug, it is a feature',
    '我今天不吃晚饭了，有点累',
    '我不去上班了'
  ])
    expect(mentionsCorrecting(said), said).toBe(false);
  for (const [language, draft] of [
    ['zh-CN', '好的，已经帮你改好了。'],
    ['zh-CN', '我更新了，以后就按下周日记。'],
    ['en', 'Done, I have updated it for you.']
  ] as const)
    expect(withoutChange(language, draft), draft).toMatch(/没有改动|Nothing I keep was changed/);
  expect(withoutChange('zh-CN', '那就下周日见分晓。')).toBe('那就下周日见分晓。');
});

test('119.4 · 答复里教的那句话，照着说就认得出；数字和月、日之间有空格也一样', () => {
  const eighth: Saved = { kind: 'event', id: 'd', title: '看牙', date: '2027-01-08' };
  const dental: Saved = { kind: 'event', id: 'd', title: 'see the dentist', date: '2027-01-08' };
  const taught = {
    'zh-CN': withoutChange('zh-CN', '改好了。').match(/比如「(.+)」/)![1]!,
    en: withoutChange('en', 'I updated it.').match(/such as “(.+)”/)![1]!
  };
  for (const [plan, said] of [
    [eighth, taught['zh-CN']],
    [dental, taught.en],
    [eighth, '说错了，是 9 号'],
    [eighth, '看牙是 1 月 9 号，不是 1 月 8 号'],
    [eighth, '看牙不是 2027 年 1 月 8 日，是 2027 年 1 月 9 日']
  ] as const) {
    expect(change(said, [plan]), said).toMatchObject({ field: 'date', after: '2027-01-09' });
    expect(mentionsCorrecting(said), said).toBe(true);
  }
});

test('119.4 · 正在写的东西改了细节，写好的内容不会被删掉', () => {
  const notice = '帮我写个通知：周六晚上六点聚餐';
  for (const [before, said] of [
    [[notice], '时间不是周六，是周日'],
    [[notice, '时间不是周六，是周日'], '地点不是三楼，是五楼'],
    [['把这段翻译成中文：She is a doctor'], '主语不是他，是她'],
    [['帮我写段代码读文件'], '我用的不是 Python 2，是 Python 3'],
    [['Write an email about the deadline'], 'The deadline is Friday, not Thursday']
  ] as const) {
    expect(mentionsCorrecting(said, before), said).toBe(false);
    expect(mentionsCorrecting(said), said).toBe(true);
  }
  // Something else came in between, it was a request to remember, or the message says that something was wrong.
  expect(mentionsCorrecting('时间不是周六，是周日', [notice, '今天好累'])).toBe(true);
  expect(mentionsCorrecting('不是周三，是周四', ['帮我记住我周三下午去游泳'])).toBe(true);
  expect(mentionsCorrecting('说错了，看牙是周日', [notice])).toBe(true);
  // Only a text to write is such a task. The user's own writing and any other request are not.
  for (const before of [
    '你帮我记住了吗',
    '帮我看看今天穿什么',
    '帮我提醒一下下周六面试',
    '帮我查一下下周六天气',
    '请帮我把看牙加到日程',
    '我帮我妈买了菜',
    '我今天还要写作文',
    '通知写好了',
    'I have to write a report today'
  ])
    expect(mentionsCorrecting('面试是下周日，不是下周六', [before]), before).toBe(true);
  for (const before of ['帮我拟一份邀请函', '写首诗吧，写秋天', '我想让你写封邮件', 'Can you draft a short email?'])
    expect(mentionsCorrecting('面试是下周日，不是下周六', [before]), before).toBe(false);
  // Even then only the claim goes, and what was written stays.
  const written = '“各位同事，周日 18:30 聚餐，地点不变，收到请回复。”';
  for (const draft of [
    `帮你改成周日了：${written}`,
    `已经改好了。\n${written}`,
    `好的，已经改到 18:30 了：\n${written}`
  ]) {
    const reply = withoutChange('zh-CN', draft);
    expect(reply, draft).toContain(written);
    expect(reply, draft).toMatch(/没有改动/);
    expect(reply, draft).not.toMatch(/改成周日了|改好了|改到 18:30 了：/);
  }
  expect(withoutChange('en', 'I updated it to 18:30: “Dinner is on Sunday.”')).toMatch(
    /^“Dinner is on Sunday\.” Nothing I keep was changed/
  );
});

test('119.4 · 问过要不要改的答复认得出来，别的答复不算', () => {
  const asked: NamedChange = {
    target: { kind: 'note', id: 'n' },
    field: 'text',
    before: '我周三下午去游泳',
    after: '我周四下午去游泳',
    label: '我周三下午去游泳'
  };
  for (const language of ['zh-CN', 'en'] as const) {
    expect(amendAsked(amendReply(language, { kind: 'ask', change: asked }))).toBe('ask');
    expect(amendAsked(amendReply(language, { kind: 'which', changes: [asked, asked] }))).toBe('which');
    expect(amendAsked(amendReply(language, { kind: 'withheld', befores: ['a', 'b'] }))).toBe('which');
    for (const outcome of [
      { kind: 'done', change: asked },
      { kind: 'kept' },
      { kind: 'gone' },
      { kind: 'sensitive', before: '我周三下午去游泳' }
    ] as const)
      expect(amendAsked(amendReply(language, outcome)), outcome.kind).toBeUndefined();
    expect(amendReply(language, { kind: 'gone' })).toMatch(/没有改动|Nothing was changed/);
  }
  expect(amendAsked('要把窗户关上吗？')).toBeUndefined();
});

test('115.6 · 问还记不记得，不是要求记住', () => {
  for (const said of [
    'Remember the sunset we watched together last time?',
    'Do you remember my name?',
    '还记得我们上次一起看的那场日落吗？',
    '记得我说过的那家店吗？'
  ]) {
    expect(noteRequest(said), said).toBeUndefined();
    expect(mentionsKeeping(said), said).toBe(false);
  }
  for (const said of ['能记住我怕狗吗？', '帮我记得我怕狗好吗', 'Can you remember that I like tulips?'])
    expect(mentionsKeeping(said), said).toBe(true);
  expect(claimsRemembered('我记住了')).toBe(true);
});

test.each([
  '记得吃饭',
  '你也记得早点睡',
  '我记得小时候常来这里',
  '我还依稀记得那条河',
  '我都不记得昨晚几点睡的',
  '我妈总是记得给我留灯',
  '外婆记得清清楚楚',
  '老师说记得带作业本',
  '我爸老提醒我记得关灯',
  '我妹叫我别忘了带伞',
  '今天开会我负责做记录',
  '今天打破了自己的记录',
  '聊天记录怎么删',
  '老师叫我们写观察记录，好烦',
  '我妈每天都做饮食记录',
  '我最近在记录自己喝水',
  '他又刷新了世界记录',
  '体检记录在哪里能查',
  '这个对话框里的记录怎么删',
  '关于小林的那条记录，不想留了',
  'i still remember that summer',
  'i can’t remember where i put my keys',
  'remember when phones had buttons'
])('115.6 · 平常说到记得和记录，不算要求记住 · %s', said => {
  expect(mentionsKeeping(said)).toBe(false);
});

test.each([
  '记住了吗',
  '你记着啊，下周三',
  '记一下',
  '麻烦帮我记低，下周三复诊',
  '记录一下今天的体重',
  '你帮我做个记录，今天跑了五公里',
  '我想记录今天的心情',
  '做个记录，我今天体重60',
  '这个写个记录吧',
  '这件事也做记录',
  '把这个写进记录',
  '今天的事你都记录下来',
  '我妈说记得交水费，你提醒我',
  '老板说记得周五交报告，别让我忘了',
  '医生说记得下个月复查，到时候提醒我',
  '记得我怕狗',
  '你要记得我不吃辣',
  '我希望你记得我喜欢雨天',
  '记得按时吃药',
  '提醒我记得关灯',
  '我爸生日记得提醒我',
  '明天记得带伞',
  '我妈生日是十月初二，你记着',
  '我记得跟你说过，你再记一下',
  'i need to remember my locker is 12',
  'i want you to remember this'
])('115.6 · 像是要求记住的都算，没记下就要说 · %s', said => {
  expect(mentionsKeeping(said)).toBe(true);
});

test('119.2 · 只解释是哪个字，也对得上记着的名字', () => {
  const saved = [
    { kind: 'person' as const, id: 'p', name: '韩彬', aliases: ['我同事'], relation: 'colleague' as const }
  ];
  expect(amendment('不是彬，是文武斌的斌', saved, new Date('2027-01-12T02:00:00Z'), 'Asia/Shanghai')).toMatchObject({
    kind: 'change',
    change: { field: 'name', before: '韩彬', after: '韩斌' }
  });
  // Another first letter: whose name it is is said, or nothing changes.
  const colleague = { ...saved[0]!, name: '邱然' };
  const change = (input: string) => amendment(input, [colleague], new Date('2027-01-12T02:00:00Z'), 'Asia/Shanghai');
  expect(change('同事名字写错了，是裘然')).toMatchObject({ change: { before: '邱然', after: '裘然' } });
  expect(change('我同学名字写错了，是裘然')).toBeUndefined();
  expect(change('我名字写错了，是裘然')).toBeUndefined();
});

test('119.8 · 改成看医生，又说到病痛，新内容不保留', () => {
  const plan = { kind: 'event' as const, id: 'e', title: '跟老同学逛街', date: '2027-01-15' };
  const now = new Date('2027-01-12T02:00:00Z');
  const change = (input: string) => amendment(input, [plan], now, 'Asia/Shanghai');
  expect(change('说错了，不是跟老同学逛街，是去看牙医，牙疼得不行')?.kind).not.toBe('change');
  expect(change('说错了，不是跟老同学逛街，是去看电影')).toMatchObject({ kind: 'change', change: { after: '看电影' } });
});

test('119.13 · 更正名字时还说了别的，问句短短地跟在回应后面，也认得出是在问', () => {
  const change: NamedChange = {
    target: { kind: 'event', id: 'e' },
    field: 'title',
    label: '跟晓芸去挑窗帘',
    before: '跟晓芸去挑窗帘',
    after: '跟晓云去挑窗帘'
  };
  const question = '要把「跟晓芸去挑窗帘」改成「跟晓云去挑窗帘」吗？回「对」我就改。';
  expect(changeQuestion('zh-CN', change)).toBe(question);
  expect(amendAsked(`打字快了谁都这样。${question}`)).toBe('ask');
  expect(amendAsked(`It happens. ${changeQuestion('en', change)}`)).toBe('ask');
  expect(amendAsked('要把窗帘换掉吗？')).toBeUndefined();
  for (const input of ['说错了 是晓云不是晓芸 我打字从来不看屏幕', '是下周六不是周五 我那天还得加班到半夜'])
    expect(saysMoreThanIt(input), input).toBe(true);
  // How they found out, thanks and laughing say no more.
  for (const input of [
    '说错了，是下周日',
    '不对 我又看了一眼短信 是下周日',
    '是晓云不是晓芸 哈哈哈哈',
    '我说错了 是周三 谢谢你啦',
    '是下周日不是周五，地方和钟点都不变',
    'sorry, typo, it is Ann not Anna'
  ])
    expect(saysMoreThanIt(input), input).toBe(false);
});

test('119.12 · 回答取消的那句里又说了别的，也算答应', () => {
  for (const input of ['唉 取消 人家都忙成那样了', '嗯 取消吧 下回再约']) expect(alsoCancels(input), input).toBe(true);
  for (const input of ['没说要取消', '不是取消 就这一回', '取消什么 取消', '取消 好不好？', '订单取消了'])
    expect(alsoCancels(input), input).toBe(false);
});

test('119.2 · 「俺说反了」和后面的「你记的对吗」不耽误更正', () => {
  const note = { kind: 'note' as const, id: 'n', text: '十五栋三楼的大爷爱下棋', at };
  for (const input of ['那个大爷 是五栋不是十五栋 俺说反了', '那个大爷 是五栋不是十五栋 我说反了 你记的对吗']) {
    expect(mentionsCorrecting(input), input).toBe(true);
    expect(amendment(input, [note], at, zone), input).toMatchObject({ change: { after: '五栋三楼的大爷爱下棋' } });
  }
  expect(mentionsCorrecting('是五栋不是十五栋吗')).toBe(false);
});
