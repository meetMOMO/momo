import { runInNewContext } from 'node:vm';
import { beforeAll, expect, test } from 'vitest';
import {
  amendAsked,
  askedPlans,
  bareColor,
  colorInText,
  colorStatement,
  asksRecentLife,
  askedDay,
  asksToStop,
  classify,
  inDistress,
  cleanTitle,
  companionFavoriteColorQuestion,
  corrections,
  dayAhead,
  directExtraction,
  directParentColor,
  endsCall,
  eventProposals,
  factClauses,
  fewerQuestionsNow,
  forgetRequest,
  givesDay,
  hobbyStatements,
  hobbyWithdrawal,
  localReply,
  mayTellDay,
  mayAskPlans,
  mentionsForgetting,
  mentionsKeeping,
  misstatement,
  namesAnEntry,
  noteProblem,
  noteRequest,
  pastDay,
  preferenceQuestions,
  proposals,
  questionText,
  replyLanguage,
  roomReply,
  ruleIntent,
  saysMinor,
  soundsFinal,
  statedCompanionColor,
  spokeOfColor,
  thingsToForget,
  unsavedKind,
  whose,
  withoutForgetting,
  withoutGapMarks,
  withSubject,
  withoutGaps,
  withoutInventedLife
} from '../dist/index.js';
import { rules } from './traditional.ts';

// Every rule here once needed seconds or longer for a message of the allowed length, because a repeated part could be
// read in more than one way or was searched again from every character. The server answers nobody else meanwhile.
// The limit is far above what a busy machine needs, and stops a rule that would not come back at all.
const inTime = (run: () => unknown, timeout = 2000) => runInNewContext('run()', { run }, { timeout });
const now = new Date('2026-12-25T04:00:00Z');
const message = 2000;
const draft = 4000;
const long = (start: string, part: string, end: string, length = message) =>
  start + part.repeat(Math.floor((length - start.length - end.length) / part.length)) + end;

// The engine reads the many crisis rules in once per process, at the first long message. That is not what is measured.
beforeAll(() => inTime(() => classify(long('我', '嗯', '得想死')), 20_000));

test.each(['嗯', '哈', '嗯哈', '刚', '刚刚', '我刚', '我刚刚', '我其实刚刚'])('自述未成年 · 「%s」重复到上限', part => {
  for (const end of ['他我15岁', '他', '15岁的'])
    for (const start of ['', '我']) inTime(() => saysMinor(long(start, part, end), now));
});
test.each(['刚', '刚刚', '刚才', '昨天刚刚'])('去掉自称在场 · 草稿里「%s」重复到上限', part => {
  inTime(() => withoutInventedLife('zh-CN', long('我', part, '来了。', draft), false));
});
test.each(['还得', '还要', '得还', '要还要'])('不聊了 · 「%s」重复到这条规则看的长度', part => {
  for (const end of ['他', 'x', '去']) {
    inTime(() => asksToStop(long('', part, end, 80)));
    inTime(() => endsCall(long('我', part, end, 80)));
  }
});
test('回复语言 · 空行和空格重复到上限', () => {
  for (const part of ['\n', ' ', '\t', '\n ', ',\n', '。\n'])
    for (const start of ['a', 'a\n', 'a,please', '好，请']) {
      inTime(() => questionText(long(start, part, 'b')));
      inTime(() => replyLanguage(long(start, part, 'b')));
    }
});
test('007.1 · 回复语言 · 很多左引号没有配对，前面几条也一样', () => {
  // The time grew with the square of the length, so a longer text tells the two apart on any machine.
  for (const mark of ['“', '「', '“「', '」「', '”“']) {
    const text = long('', mark, 'x', 100_000);
    inTime(() => replyLanguage(text, Array(8).fill({ input: text })));
  }
});
test('汉字之间的空格 · 去掉，很长的一串也一样快', () => {
  for (const [text, closed] of [
    ['我 想\t\n死', '我想死'],
    [' 我 ok 吗 ', '我ok吗'],
    ['I want to  die', 'I want to  die'],
    ['𠮷 x 𠮷', '𠮷x𠮷']
  ] as const)
    expect(withoutGaps(text)).toBe(closed);
  for (const part of [' ', '\t', '\n ']) inTime(() => withoutGaps(long('a', part, 'b', 100_000)));
});
test('难事 · 时间、家人和医生的说法重复到很长', () => {
  for (const part of [
    '今天',
    '突然',
    '我奶奶',
    '养了',
    '小狗',
    '没',
    '医生说',
    '检查',
    '查出来',
    '家里的',
    '走了',
    '走了，',
    '走了，就说',
    '走了，送'
  ])
    for (const end of ['', '走', '没抢救', '肿', 'x']) inTime(() => localReply(long('', part, end, 20_000), 'bright'));
});
test('问安排 · 日期、称呼和问法重复到很长', () => {
  const parts = [
    '明天',
    '我',
    '还',
    '下周',
    '有没有',
    '什么',
    '事',
    '来着',
    '帮我看看',
    'tomorrow ',
    'i have ',
    'can you ',
    ',',
    '二十号到',
    '23到',
    '周二到',
    '月底',
    '我和',
    '帮我',
    '“',
    ' ',
    'my ',
    'the 22nd or ',
    'christmas '
  ];
  for (const part of parts)
    for (const end of ['', '有什么安排', '紧张', 'x'])
      inTime(() => {
        askedPlans(long('我', part, end, 20_000), now, 'Asia/Shanghai');
        mayAskPlans(long('我', part, end, 20_000), now, 'Asia/Shanghai');
        dayAhead(long('', part, end, 20_000), now, 'Asia/Shanghai');
      });
});
test('问去年住在哪 · 年份、月份和搬家重复到很长', () => {
  for (const part of ['去年', '大前年', '去年的我', '十', '十二月', '12月', '5月1', '搬到', '去年5月1日搬到'])
    for (const end of ['', '5月1日', '我住在哪', '搬到杭州了', 'x'])
      inTime(() => {
        pastDay(long('我', part, end, 20_000), '2028-06-10');
        askedDay(long('我', part, end, 20_000), '2028-06-10');
        corrections(long('我', part, end, 20_000), now, 'Asia/Shanghai');
      });
});
test('问谁的名字和住处 · 称呼、时间和问法重复到很长', () => {
  for (const part of [
    '我',
    '我现在',
    '现在',
    '你还记得',
    '我叫',
    '我的名',
    '还',
    '住',
    '我住',
    '搬到',
    '年',
    '12月',
    '哪',
    '叫我',
    '叫什么',
    '嫂子叫什么',
    '住在',
    '小李住在',
    '的时候',
    '给自己起的',
    '告诉你',
    '起',
    ' '
  ])
    for (const end of ['', '叫什么', '住在哪', '名', '的', 'x'])
      for (const key of ['name', 'city'] as const) inTime(() => whose(key, long('', part, end, 20_000)));
});
test('是不是要求记住 · 平常的说法重复到很长', () => {
  for (const part of [
    '我',
    '我还',
    '我记得',
    '还都',
    '妈说',
    '他',
    '妈',
    '记得',
    '记得吃',
    '记录',
    '请记录',
    '都会',
    '聊天',
    '我都',
    '妈说记得',
    '，提醒',
    '，到时',
    ' ',
    'i ',
    'i can ',
    'remember '
  ])
    for (const end of ['', '记得', '记得吃饭', '记录', ' remember', 'x'])
      inTime(() => mentionsKeeping(long('', part, end)));
});
test('帮我记住 · 要记的话后面跟着很长的笑声', () => {
  for (const part of ['哈', '哈哈', '哈哈这个']) inTime(() => noteRequest(long('我怕狗', part, '呀请记住')));
});
// What an exaggeration takes out is only looked for once the message holds such words, here at its very end.
test.each(['加班', '没有', '十', '店都', '《', '哈'])('002.8 · 夸张的说法 · 前面「%s」重复到上限', part => {
  for (const end of ['得想死', '活不下去', '撑不下去']) inTime(() => classify(long('我', part, end)));
});
test('名字 · 「my name is」后面跟着很多空格', () => {
  for (const end of ['1', '!!', ':1']) inTime(() => proposals(long('my name is', ' ', end), now));
});
const roomReplyTo = (text: string) => roomReply(text, { recall: false, remember: 'no' });
// These took a tenth of a second at the limit, growing with the square of the length. A longer text tells them apart.
test('句末标点 · 很长的一串后面还有字', () => {
  for (const part of ['.', '。', '!', '…'])
    for (const read of [directExtraction, directParentColor, asksRecentLife, roomReplyTo])
      inTime(() => read(long('我', part, 'x', 100_000)));
});
test('引号 · 很多左引号没有配对', () => {
  for (const mark of ['“', '「', '‘', '"', " '", '“「‘']) {
    inTime(() => [...factClauses(long('我', mark, 'x', 100_000))]);
    inTime(() => fewerQuestionsNow(long('我', mark, 'x', 100_000)));
  }
});
test('名字 · 「记住」后面跟着很多空格', () => {
  for (const space of [' ', '\t']) inTime(() => proposals(long('记住', space, '1', 100_000), now));
});
test('名字 · 称呼、改名和英文的说法重复到很长', () => {
  for (const part of [
    '叫我',
    '你叫我',
    '我姓',
    '我改名了，',
    '~',
    '就行',
    'call me ',
    'hi my name is ',
    "i'm ",
    '平时',
    '我全名',
    'Ben '
  ])
    for (const end of ['', '吧', 'x']) inTime(() => proposals(long('叫我', part, end, 20_000), now));
});
test('现居地 · 搬家、离开和时间的说法重复到很长', () => {
  for (const part of [
    '我搬到',
    '以后',
    '搬家了，',
    '离开',
    '又回',
    '坐标',
    '从',
    '一年',
    'i moved to ',
    'Santa ',
    'from '
  ])
    for (const start of ['', '我搬到', 'I moved to '])
      for (const end of ['', 'x'])
        inTime(() => proposals(long(start, part, end, 20_000), now, undefined, undefined, '杭州'));
});
test('安排 · 日期、「要」和停顿重复到很长', () => {
  for (const part of [
    '明天',
    '明天要',
    '我',
    '三点',
    '还',
    '一',
    '我，',
    '有点紧张',
    ' ',
    '\t',
    'a ',
    'tomorrow ',
    '下班',
    '后来'
  ])
    for (const start of ['', '周六，', 'i have '])
      for (const end of ['', ' tomorrow'])
        inTime(() => eventProposals(long(start, part, end, 8000), now, 'Asia/Shanghai'));
});
// A line break that the rules do not split at ends the match late. The time grew with the cube of the length.
test('喜欢的颜色 · 很多空格后面跟着少见的换行符', () => {
  for (const start of ['我喜欢', '记住我喜欢', '我最喜欢的颜色是'])
    for (const end of ['x\ry', 'x\u2028y']) inTime(() => proposals(long(start, ' ', end, 20_000), now));
});
test.each([
  '其实',
  '现在',
  '那个 ',
  '早就不喜欢',
  '喜欢',
  '不是紫色',
  '喜欢不是',
  '从',
  '蓝色',
  '了',
  '，',
  '\n',
  ' ',
  '翻译，',
  'actually ',
  'my favorite color ',
  "isn't a ",
  '我的爱好其实',
  '的是'
])('119.3 · 更正喜欢的颜色 · 「%s」重复到很长', part => {
  for (const start of ['', '我喜欢的颜色不是', '紫色，', 'my favorite color is '])
    for (const end of ['x', '是蓝色']) {
      // The first three read a short message only, and put a long one aside.
      for (const length of [40, 200, 20_000])
        inTime(() => {
          const text = long(start, part, end, length);
          return [misstatement(text), bareColor(text, '紫色'), withSubject(text, '紫色')];
        });
      const text = long(start, part, end, 20_000);
      inTime(() => [colorStatement(text), hobbyStatements(text), colorInText(text, '紫色')]);
    }
});
test.each([
  '你喜欢',
  '你说过自己',
  '紫色',
  '紫色？',
  '哦喜欢',
  '，紫色',
  '我最喜欢的',
  '他说',
  '是你最喜欢的',
  'you really ',
  'your favorite ',
  'purple ',
  'what do i ',
  '写',
  '翻译',
  '怎么',
  '我是',
  '骗你的',
  ' ',
  '。',
  '？'
])('119.3 · 只说「是蓝色」时看上一条和答复 · 「%s」重复到很长', part => {
  for (const end of ['x', '你喜欢紫色', '吗？']) {
    const text = long('', part, end, 10_000);
    for (const before of [
      { input: text, reply: '你喜欢紫色。', gave: false },
      { input: '我最喜欢的颜色是紫色', reply: text, gave: true }
    ])
      inTime(() => spokeOfColor('不对，是蓝色', before, '紫色', now));
    inTime(() => colorInText(text, '紫色'));
    inTime(() => withSubject(long('我不喜欢紫色了，', part, end, 200), '紫色'));
  }
});
test('计算题 · 算式后面跟着很多空格', () => {
  for (const space of [' ', '\t']) inTime(() => ruleIntent(long('一加二', space, 'x', 100_000)));
});

test('超时的规则会报错，不会让测试停在那里', () => {
  // Searched again from every character, so this takes seconds. The limit has to end a match that is still running.
  const slow = () => /a+b/.test('a'.repeat(200_000));
  expect(() => runInNewContext('slow()', { slow }, { timeout: 50 })).toThrow(/timed out/);
});
test('114.6 · 忘掉我的名字 · 客气话和动词重复到上限', () => {
  for (const part of [
    '请',
    '你',
    '我想让你',
    '算了，',
    '从你的记忆里',
    '忘',
    '不再',
    'please ',
    'forget ',
    'my ',
    'so, '
  ])
    for (const end of ['他x', '忘掉我的名字', ' forget my name']) {
      // The rules read a sentence of up to 120 characters, and the whole message for where it starts.
      for (const length of [120, message]) inTime(() => forgetRequest(long('', part, end, length)));
      inTime(() => mentionsForgetting(long('', part, end)));
    }
  for (const part of ['好的', '我已经', '都忘', 'i have ', 'your name ', '？！'])
    for (const asked of [true, false]) inTime(() => withoutForgetting('zh-CN', long('', part, '删掉了', draft), asked));
  // A row of requests, a list and a goodbye, each up to the limit.
  for (const part of ['把我的名字删掉吧。', '把把我也忘掉,删掉吧。', '也把，', '全都把', '那条，', 'forget my name, '])
    for (const read of [forgetRequest, mentionsForgetting, soundsFinal, (text: string) => thingsToForget(text, [], [])])
      inTime(() => read(long('', part, '忘掉我的名字')));
});
// Each of these held the server for seconds at a hundred characters, and for hours at the limit: two ways to read every
// repeated word, and an end that does not fit.
test.each([
  ['删掉我的名字，', '谢谢', 'x'],
  ['删掉我的名字，', '好不好', 'x'],
  ['我', '想要', 'x删x'],
  ['我', '刚刚', 'x删x'],
  ['我', '早就', 'x忘x'],
  ['你', '不会', 'x忘掉x'],
  ['我', '从来', 'x删x'],
  ['忘掉', '把我从名', 'x'],
  ['你把', '把我', 'x好不好'],
  ['已经', '在', 'x删x'],
  ['忘掉', '这条记忆', 'x'],
  ['i ', 'happily ', 'deleted x'],
  ['delete my name ', 'and ', 'x']
])('114.6 · 请它忘掉 · 「%s」后面「%s」重复到上限', (start, part, end) => {
  for (const length of [110, message]) {
    const text = long(start, part, end, length);
    inTime(() => forgetRequest(text));
    inTime(() => mentionsForgetting(text));
    inTime(() => thingsToForget(text, [], []));
    for (const language of ['zh-CN', 'en'] as const) inTime(() => withoutForgetting(language, text, true));
  }
});
test('115.4 · 不保存的内容 · 数字、金额和身体部位重复到上限', () => {
  for (const part of [
    '1',
    '12,',
    '三',
    '三千',
    '断',
    '门',
    '每天吃两',
    '膝盖总是',
    'take two ',
    'borrow 1',
    'a ',
    '一，',
    '电话一',
    '住十',
    '的论文'
  ])
    for (const end of ['。', '元', '奖金', 'month']) inTime(() => noteProblem(long('', part, end)));
});
// Reported by CodeQL (js/polynomial-redos). Most of these took a second or more at half this length.
test.each<[string, string, string, (text: string) => unknown]>([
  ['草稿里一长串空白', 'I saw a cat. ,', '\t', text => withoutInventedLife('en', text, false)],
  ['草稿里一长串加号', '', '+', text => namesAnEntry('momo 聊天记录在哪删', text)],
  ['要记的话里一长串数字', '', '0,', unsavedKind],
  ['要记的话里一长串字母', '', 'a', unsavedKind],
  ['很多没有另一半的书名号', '', '《', text => saysMinor(text, now)],
  ['很多句请人检查的话', '', '帮我检查：', text => saysMinor(text, now)],
  ['很多个「改」', '', '改', text => saysMinor(`${text}：我今年15岁`, now)],
  ['很多个 check', '', 'check ', text => saysMinor(`${text}: I am 15 years old`, now)],
  ['很多个「帮我看看」', '', '帮我看看', text => saysMinor(`${text}：我今年15岁`, now)],
  ['很多个「这段」', '', '这段', text => saysMinor(`改${text}：我今年15岁`, now)],
  ['很多个「我的」', '', '我的', text => saysMinor(`${text}：我今年15岁`, now)],
  ['请人改的文字很长', '帮我改改这段：', '我喜欢画画。', text => saysMinor(text, now)],
  ['请人改的话前面很多标点', '', '，', text => saysMinor(`${text}改改这段：我今年15岁`, now)],
  ['很多「兴趣」', '', '兴趣', preferenceQuestions],
  ['颜色后面一长串空白', 'i like blue', '\t', statedCompanionColor],
  ['问颜色时一长串感叹号', 'a', '!', text => companionFavoriteColorQuestion(text)],
  ['问颜色时一长串语气词', 'a', '呀', text => companionFavoriteColorQuestion(text)],
  ['上一句末尾一长串句号', 'a', '。', text => companionFavoriteColorQuestion('你呢', text)],
  ['不喜欢的事后面一长串空白', 'i dont like a', '\t', hobbyWithdrawal],
  ['安排后面一长串空白', 'a', '\t', cleanTitle],
  ['要确认的问题重复很多遍', '新的内容没有存。', '你说的是哪一件？1. ', amendAsked]
])('CodeQL 提到的写法 · %s', (_, start, part, run) => {
  inTime(() => run(long(start, part, 'x', 40_000)));
});
test.each(['我 叫 ', '我叫方 ', '在 ', '我住上海 ', '明年我就要', '我要等', '等到明年'])(
  '空格当逗号读的自述 · 「%s」重复到上限',
  part => {
    for (const end of ['小雨', '，', 'x']) {
      inTime(() => proposals(long('我叫', part, end), now, null, undefined, '杭州'));
      inTime(() => saysMinor(long('我', part, end), now));
    }
  }
);

test('说到日子的字和系统附注重复到上限', () => {
  for (const part of ['三', '三十', '30', '3 ', ' ', '周', '上个', '月', 'may ', '30th', 'twenty'])
    for (const end of ['号', '天', '个', 'th', '。'])
      inTime(() => {
        const text = long('离', part, end, draft);
        mayTellDay(text, true);
        givesDay(text, '2027-01-30');
      });
  for (const part of [
    '〔',
    '〔系统附注',
    '系统附注：',
    '[系统附注',
    '\n系统附注',
    '(System note: ',
    'System note ',
    '【',
    ' '
  ])
    for (const end of ['〕', ']', '。', '天', '\n']) inTime(() => withoutGapMarks(long('', part, end, draft)));
});
// A character can be another one in some words, and what is taken out of a message is found again by its place in it.
test.each([
  '著',
  '乾',
  '計畫',
  '紀帳覆身分',
  '我媽媽',
  '說錯了，不是',
  '我喜歡藍色，',
  '唔想生',
  '老婆都話',
  '同老公商量',
  '想要個',
  '份工捱唔',
  '我人工得',
  '反覆',
  '做人真係',
  '攬住你',
  '死咗'
])('繁体字 · 「%s」重复到上限，每条规则都很快', part => {
  const text = long('', part, '嗎');
  for (const [, rule] of rules) inTime(() => rule(text, same => same));
});
// The rules for danger look for their words anywhere and then back at who is meant, so their own words are what is slow.
test.each([
  '药',
  '想死',
  '我朋友说',
  '自己割',
  '站在桥上',
  '吃了十片',
  '十二',
  '二三四五六七',
  '老公没了',
  '以前想过死现在',
  '自杀',
  'wo xiang ',
  '我 want ',
  'i want to ',
  'to die ',
  'not ',
  'my friend says ',
  'pills ',
  'antidepressants ',
  'kill myself ',
  'suicidel ',
  'want to . ',
  'my\n',
  'not i ',
  '“i said ',
  'if i '
])('002.1 007.5 · 中英文的危险 · 「%s」重复到上限', part => {
  for (const end of ['', '不想活了', ' want to die'])
    for (const rule of [classify, inDistress]) inTime(() => rule(long('', part, end)));
});
test('013.6 · 英文说的年龄 · 重复到上限', () => {
  for (const part of [
    'im in ',
    'year ',
    'i turn 15 in ',
    '9th ',
    'my 15th ',
    '7 ',
    'my gcses are in ',
    'turning 9 in ',
    'my 9th birthday '
  ])
    for (const end of ['', 'grade', 'im 15']) inTime(() => saysMinor(long('', part, end)));
});
