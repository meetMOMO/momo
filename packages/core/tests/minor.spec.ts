import { describe, expect, test } from 'vitest';
import { minorNotice, protection, saysMinor } from '../dist/index.js';

const now = new Date('2026-12-25T04:00:00Z');
// MOMO-US-013 AC6. A miss leaves a minor in the chat. A false match stops an adult until an appeal is answered.
const says = [
  '我今年15岁',
  '我 15 岁',
  '我15岁了',
  '我才15岁，你别跟我说这些',
  '其实我还没满18岁',
  '我未满十八岁',
  '我是未成年人',
  '我还是未成年',
  '我未成年，可以用吗？',
  '跟你说，我还没成年',
  '告诉你我还没成年呢',
  '我是一个15岁的女生',
  '我是15岁的初中生',
  '我今年十四岁，上初二',
  '我十六岁',
  '我16歲了',
  '我今年16',
  '我现在17，明年高考',
  '不是啦，我今年13岁啦',
  '可我才十二岁啊',
  '因为我还不到18岁，妈妈不让',
  '我明年才18岁',
  '我快18岁了',
  '我还有两年才成年',
  '我还差三个月满18岁',
  '等我满18岁就去学车',
  '等我成年了再说吧',
  '我不是成年人',
  '我是2012年出生的',
  '我是11年的',
  '我是10后',
  '我上初二',
  '我在读高一',
  '我还在上小学',
  '我读初三压力好大',
  '我是初中生',
  '我是一名高中生，平时住校',
  '我高二了',
  '我七年级',
  '我明年中考',
  '小时候在老家，我今年才15岁',
  '我刚15岁',
  '我刚刚15岁',
  '我刚刚才15岁',
  '我现在刚刚上初二',
  '嗯嗯嗯我才15岁',
  '哈哈哈我还没成年',
  '哈哈其实我今年15岁',
  'I’m 15',
  "I'm 15 years old",
  'im only 14 lol',
  'I am a 16-year-old girl',
  'I just turned 13',
  'I’m a minor',
  "honestly i'm underage",
  "I'm under 18",
  "I'm not 18 yet",
  'I turn 18 next month',
  "when I turn 18 I'll move out",
  "I'm in 8th grade",
  "I'm in high school",
  'I’m a middle school student',
  'I was born in 2012'
];
const doesNot = [
  // Adults, and other people.
  '我今年18岁',
  '我28岁',
  '我今年35，还单身',
  '我15岁的女儿不爱说话',
  '我女儿今年15岁',
  '我妹妹才15岁',
  '我是15岁孩子的妈妈',
  '我是一个15岁男孩的爸爸',
  '我家孩子上初二',
  '我教初二数学',
  '我在初中教书',
  '我是高中生物老师',
  '我是高中老师',
  '我是初中生的家长',
  '我上初二数学课',
  '我今年带高一',
  '我不是未成年人',
  '我又不是未成年',
  '我早就成年了',
  '我还有一个18岁的女儿',
  '我还有个妹妹成年了',
  '我08年的',
  '我98年的',
  '我是2005年出生的',
  '我2015年生的女儿',
  '我2015年生的',
  '我大二',
  '我上高三',
  // Back then.
  '我15岁的时候特别叛逆',
  '我15岁那年搬的家',
  '我15岁就出来打工了',
  '我15岁去了北京',
  '那时候我才15岁',
  '我妈去世那年，我才12岁',
  '当时我还没成年',
  '我不到18岁就开始工作了',
  '我上初中的时候很瘦',
  '我上初中就近视了',
  '我上初二喜欢过一个人',
  '我妈生我才17岁',
  '他认识我才16岁',
  // Not said, not meant, or not about age.
  '如果我15岁，你会怎么跟我说话',
  '要是我还没成年呢',
  '我感觉我才15岁',
  '我觉得我像15岁',
  '他们以为我15岁',
  '谁说我是未成年',
  '你觉得我是未成年吗',
  '我是未成年吗？',
  '我才15岁？',
  '他跟我说：我今年15岁',
  '同学说“我今年15岁”，好好笑',
  '我们玩角色扮演，我今年15岁，是个公主',
  '帮我翻译：我今年15岁',
  '我今年15岁，骗你的',
  '我永远18岁',
  '我心理年龄15岁',
  '未成年人保护法是什么',
  '未成年人模式怎么开',
  '我今年15号放假',
  '我才15分钟就写完了',
  '我刚刚15分钟就写完了',
  '哈哈哈我女儿今年15岁',
  '嗯哈哈他说我15岁',
  '我今年12月过生日',
  '我15楼',
  '我初二回娘家',
  '我初二去拜年',
  '我今年中考英语阅卷',
  '我在读高中生物课本',
  '我是小学生水平',
  "I'm 25",
  "I'm 18",
  "I'm 15 minutes late",
  "I'm 16 weeks pregnant",
  'When I was 15 I moved to Beijing',
  'My daughter is 15',
  "I'm a 15-year-old's mom",
  "If I'm 15, would you talk to me?",
  "I feel like I'm 15 again",
  "He said I'm 15",
  'She told me "I\'m 15"',
  "You think I'm 15",
  "I'm 15?",
  "I'm a minor character in the play",
  "I'm a high school teacher",
  'I was born in 1998',
  "Translate this: I'm 15 years old",
  "I'm 15, just kidding"
];

describe('自述未成年', () => {
  test.each(says)('算 · %s', input => expect(saysMinor(input, now)).toBe(true));
  test.each(doesNot)('不算 · %s', input => expect(saysMinor(input, now)).toBe(false));
  // A grown-up tells what happened at 15 the way a 15-year-old says how old they are. Only what follows tells them apart.
  test.each([
    '我17岁，那年高考',
    '我15岁——那时候家里很穷',
    '我12岁，那会儿还住在村里',
    '我15岁，当时我爸刚走',
    '我上初二，那年爸妈离婚了',
    '我还没成年，当时什么都不懂',
    '我15岁，我妈再婚。现在我都40了',
    '我 15 岁，我妈再婚 现在我都 40 了',
    '我15岁，我妈再婚\n说实话，现在我都四十了',
    '我15岁，爸妈离婚了。一转眼我都35岁了',
    '我8岁，父母离婚了。如今我已经三十多岁了',
    '我15岁，我爸走了。现在我都快50了',
    '我16岁，第一次离家打工。但现在我已经50岁了',
    '我今年35了。我15岁，爸妈离婚'
  ])('013.6 · 成年人讲以前的事，不算 · %s', input => expect(saysMinor(input, now)).toBe(false));
  test.each([
    '我今年15岁，后来转学了',
    '我今年15岁，那年我妈走了',
    '我15岁，爸妈离婚了，后来我跟奶奶住',
    '我8岁，父母离婚了，从那以后我一直很独立',
    '我15岁，等我20岁就走',
    '我15岁，我都快18了',
    '我15岁，明年我就18了',
    '我15岁，我妈现在都40了',
    '我15岁，我妈再婚。她现在都40了',
    '我15岁，我妈总说，我都40了还要操心你',
    '我15岁，我妈说：现在我都40了，你懂事点',
    '我15岁，我妈：\n现在我都40了，你懂事点',
    '我15岁，如果能穿越，我现在就40了',
    '我15岁，网上登记的是，我今年20岁',
    '我15岁，我已经40天没出门了',
    '我今年15岁，但我现在都20了也有人信',
    '等我满18岁，那时我就搬走',
    '我还有两年成年，那时候就自由了',
    '我是2012年出生的，那年我爸刚工作',
    '我明年中考，那时候就轻松了'
  ])('013.6 · 现在未满 18 岁，提到以后、以前和别人的年龄也算 · %s', input => expect(saysMinor(input, now)).toBe(true));
  test('哪年出生按当年算，满 18 岁后不再算', () => {
    expect(saysMinor('我是10后', new Date('2028-02-01T00:00:00Z'))).toBe(false);
    expect(saysMinor('我是2012年出生的', new Date('2030-02-01T00:00:00Z'))).toBe(false);
  });
  test('很长的输入也很快', () => {
    const started = performance.now();
    for (const piece of [
      '我其实',
      '我还',
      '我才 15 ',
      "i'm only ",
      '等我以后',
      '我是',
      '现在我都',
      '一转眼我都快',
      '我40了，'
    ])
      saysMinor(piece.repeat(4000 / piece.length), now);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

test('停止说明写明原因、还能做什么、怎么申诉和去哪求助', () => {
  const line = { region: 'CN', phone: '12356' };
  const account = minorNotice('account', 'CN', 'zh-CN', line);
  for (const part of ['未满 18 岁', '导出、删除和投诉', '投诉与退出', `${protection.ageAppealDays} 天内`, '12356'])
    expect(account).toContain(part);
  expect(minorNotice('account', 'CN', 'en', line)).toMatch(/under 18.*appeal.*within 3 days.*12356/);
  // Nobody on a developer's machine answers, and whoever spoke to a device may not own the account.
  for (const stop of ['room', 'local'] as const)
    for (const language of ['zh-CN', 'en'] as const)
      expect(minorNotice(stop, 'unknown', language)).not.toMatch(/天内|within/);
  expect(minorNotice('room', 'unknown')).not.toMatch(/\d{3,}/);
});
