import { runInNewContext } from 'node:vm';
import { beforeAll, expect, test } from 'vitest';
import {
  amendAsked,
  askedPlans,
  bareColor,
  colorInText,
  colorStatement,
  asksBesides,
  asksFor,
  asksIfCalledOff,
  asksIfRemembered,
  asksRecentLife,
  asksWhatBecame,
  asksWhatIsSaved,
  besideQuestion,
  askedDay,
  asksToStop,
  classify,
  inDistress,
  cleanTitle,
  companionFavoriteColorQuestion,
  corrections,
  dayAhead,
  claimsRemembered,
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
  inDoubt,
  likelyFacts,
  localReply,
  mayTellDay,
  mayAskPlans,
  mayChangePlan,
  mentionsForgetting,
  mentionsKeeping,
  misstatement,
  namesAnEntry,
  noteIsOver,
  noteProblem,
  noteRequest,
  notToKeep,
  pastDay,
  planChange,
  plansSaid,
  preferenceQuestions,
  productQuestion,
  proposals,
  questionText,
  rememberedAnswer,
  replyLanguage,
  respelled,
  roomReply,
  reminding,
  ruleIntent,
  saysMinor,
  saysMoreThanIt,
  saysNote,
  saysOffAgain,
  soundsFinal,
  spokenExtraction,
  statedCompanionColor,
  spokeOfColor,
  thingsToForget,
  truthfully,
  turnsRound,
  unchangedNote,
  unsavedKind,
  wantsQuiet,
  whose,
  withName,
  withoutChange,
  withoutErrand,
  withoutForgetting,
  withoutInventedRecall,
  withoutMadeUpPlan,
  withoutGapMarks,
  withSubject,
  withoutGaps,
  withoutInventedLife,
  withoutNoteClaims,
  amendment,
  movedNote,
  noteInList,
  noteLine,
  offered,
  planOfNote,
  speaksOf,
  takesOffer,
  thingsSaid,
  validateExtraction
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

test.each([
  '我已经',
  '好的，',
  '刚刚',
  '嗯嗯',
  '这就',
  '帮你记下了',
  '记住你了',
  '放进待确认',
  '我给你加了一条',
  '点一下“确认”',
  '你的名字已经',
  '那条改到',
  '先也都就',
  '每句话都存',
  '“「',
  '：\n',
  '\n ',
  '那条新闻删了',
  '第一句改成',
  '记住了很久',
  '改好了就',
  '订单里点确认',
  ' just already',
  "I've added the "
])('114.9 · 回复说自己做了什么 · 「%s」重复到上限', part => {
  const happened = {
    kept: false,
    waits: false,
    changed: false,
    gone: false,
    plans: [{ title: '爬山', date: '2026-12-20' }]
  };
  for (const end of ['了。', '', 'x', '，划掉了。', ' it to your list'])
    for (const start of ['', '我', 'I ']) {
      const text = long(start, part, end, draft);
      inTime(() => truthfully('zh-CN', text, happened, { input: text }));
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

test('114 · 「我跟你说过吗」和对不上记录的回答 · 各重复到上限', () => {
  for (const part of ['我跟你说过', '哪', '最怕哪', '，', '12', 'do you remember my ', 'what '])
    for (const said of ['说过', '对，', '你', '最怕', '12', 'yes ', 'you told me '])
      inTime(() =>
        withoutInventedRecall('zh-CN', long('', part, '我最怕哪一章没'), long('说过的，', said, '。', draft), [
          long('', said, '。')
        ])
      );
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
// MOMO-US-106: days, times and short words of a plan, each any number of times.
test.each([
  '今天',
  '周四 ',
  '20号',
  '晚上',
  '12点',
  '对了 ',
  '老',
  '公司要',
  '叫我',
  '一起吃',
  '收',
  '会',
  '不',
  '改到周四 ',
  '是周四 ',
  '记错了 ',
  '取消了 我 ',
  '啊',
  '(',
  'a ',
  ' ',
  '睡了啊明天',
  '还是',
  '改回',
  '再说吧 ',
  '换成',
  '账号 62170012345 ',
  '提醒我',
  '让我去',
  '出差让我去',
  '他说 ',
  '自我介绍 我',
  '小李感冒了 来不了 ',
  '今天 来不了 '
])('顺口说的安排和改期 · 「%s」重复到上限', part => {
  const plans = [
    { id: 'a', title: '跟老同学去公司吃饭', date: '2026-12-31' },
    { id: 'b', title: '去爬山', date: '2027-01-02' }
  ];
  for (const start of ['', '周四跟'])
    for (const end of ['', '改到周五了', '不去了'])
      inTime(() => {
        const text = long(start, part, end);
        plansSaid(text, now, 'Asia/Shanghai');
        mayChangePlan(text, now, 'Asia/Shanghai');
        planChange(text, plans, now, 'Asia/Shanghai', 'b');
        askedPlans(text, now, 'Asia/Shanghai');
        mayAskPlans(text, now, 'Asia/Shanghai');
        noteIsOver(text, now, new Date('2027-02-01T00:00:00Z'), 'Asia/Shanghai');
      });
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

// The rules for what is said in passing (MOMO-US-102, 110 and 111) read every piece of a message with every pattern.
test.each([
  '我',
  '我叫',
  '叫我小满',
  '对了',
  '对了 ',
  '在',
  '在兰州',
  '来兰州',
  '我们大连这边',
  '最喜欢',
  '我最爱',
  '雾蓝',
  '色的',
  '最喜欢的颜色',
  '不吃',
  '我不爱吃',
  '不吃葱 ',
  '葱我不吃',
  '戒了 改喝',
  '现在',
  '以前不爱吃',
  '的',
  '的的禾 ',
  '同事',
  '同事小唐',
  '我同事 ',
  '我们组长',
  '新来的同事叫',
  '小禾是我闺女',
  '她喜欢',
  '打错了 是',
  '是乔然 不是',
  '他说',
  '男主说 ',
  '我跟你说',
  '哈',
  '帮我写',
  '骗你',
  'hhh ',
  'ha',
  'a ',
  'ab c ',
  "a' ",
  '☕',
  '，',
  ' ',
  '自我介绍 ',
  '说了一遍 ',
  '上面写着 ',
  '我叫圆圆 ',
  '圆',
  '我不吃虾 起疹子 ',
  '住半个月'
])('102、110、111 · 顺口说的话里「%s」重复到上限', part => {
  const waiting = [{ id: '1', name: '小唐', relation: 'colleague' as const }];
  for (const start of ['', '我同事', '打错了 '])
    for (const end of ['', '了x']) {
      const text = long(start, part, end);
      inTime(() => likelyFacts(text, now, { name: '小唐', city: '兰州', color: '紫色' }));
      inTime(() => spokenExtraction(text));
      inTime(() => respelled(text, waiting));
      inTime(() => inDoubt({ key: 'name', value: '林夏', ends: null }, text, { name: '小唐' }));
      inTime(() => turnsRound(text, '不吃葱'));
    }
});

// What the rules about keeping, asking and being left alone repeat themselves.
test.each([
  '别',
  '别记',
  '不用',
  '你',
  '也',
  '哎呀',
  '哎',
  '先',
  '都',
  '刚才',
  '这个',
  '问',
  '听我',
  '听着就',
  '就好',
  '你都知道',
  '我跟你说过',
  '记一下',
  '记一下 ',
  '那条',
  '那条删了 ',
  '那段',
  '那个也去了吧',
  ' 来 ',
  '会不会',
  '我存着',
  '她',
  '我妈',
  '不是',
  '不是 ',
  '是 ',
  '高兴了',
  '高兴了十',
  '本来很高兴 ',
  '三千 ',
  '周五 ',
  '记得住',
  '叫 记得我 ',
  '他喊 记住 ',
  '你给我记好了 ',
  '直接说',
  'h',
  ' ',
  '，'
])('问记着什么、别记和别问 · 「%s」重复到上限', part => {
  for (const start of ['', '你', '帮我记一下'])
    for (const end of ['', '吗？', '我', '别记了', 'x']) {
      const text = long(start, part, end);
      for (const rule of [notToKeep, asksWhatIsSaved, asksIfRemembered, asksBesides, wantsQuiet, noteRequest])
        inTime(() => rule(text));
      for (const rule of [forgetRequest, mentionsForgetting, productQuestion, claimsRemembered])
        inTime(() => rule(text));
      inTime(() => withoutForgetting('zh-CN', long('好，', part, end, draft), true));
      inTime(() => localReply(text, 'bright', [{ input: text, ageMs: 1 }]));
      inTime(() => withName(text.slice(0, 100), [text, text]));
      inTime(() => withoutChange('zh-CN', long('改好了，', part, end, draft), text));
    }
});

// What the rules repeat that say whether a thing was kept, and what may stay of a reply that said more than is true.
test.each([
  '记',
  '记了',
  '记下了',
  '帮我',
  '帮我记',
  '帮我把',
  '给我加',
  '把',
  '也都',
  '加到',
  '挪到',
  '改到周五',
  '挪到周五了',
  '取消',
  '取消安排',
  '日程里',
  '那条',
  '是不是',
  '你记',
  '你都',
  '点一下',
  '确认',
  '我就记着',
  '待确认了，',
  '就',
  '以后',
  '因为',
  '的话',
  '好的',
  '好的，',
  '好。',
  '嗯',
  '没有',
  '手指自己',
  '都记住',
  '周五',
  '周五，',
  '十点',
  '7',
  '跟阿宁',
  '每天跑步这个习惯',
  '你告诉我',
  '要取消吗？',
  'move my ',
  'move my yoga to ',
  'add it to ',
  'did you ',
  'did you add ',
  'sure ',
  'noted. ',
  ' ',
  '，',
  '多几遍',
  '把我的',
  '记没',
  '老板',
  'b2-',
  '取消',
  'cancel',
  'cancell'
])('114、119 · 说记没记下的话里「%s」重复到上限', part => {
  const plan = { title: '跟阿宁吃火锅', date: '2027-01-01' };
  const none = { kept: false, waits: false, changed: false, gone: false };
  for (const start of ['', '帮我', '我记下了，'])
    for (const end of ['', '吗？', '了', '到周五x']) {
      const text = long(start, part, end);
      const reply = long(start, part, end, draft);
      for (const rule of [asksFor, asksWhatBecame, asksIfCalledOff]) inTime(() => rule(text));
      for (const rule of [besideQuestion, withoutNoteClaims]) inTime(() => rule(reply));
      inTime(() => unchangedNote('zh-CN', text));
      inTime(() => saysNote('zh-CN', reply, [text, plan.title], now, 'Asia/Shanghai'));
      inTime(() => rememberedAnswer('zh-CN', '我跟你说过我姐叫什么吗', reply, [text]));
      inTime(() => planChange(text, [{ id: 'a', ...plan }], now, 'Asia/Shanghai', 'a'));
      for (const state of [
        none,
        { ...none, waits: true, waiting: [plan] },
        { ...none, asked: true, keeping: [plan] },
        { ...none, asked: true, gone: true, off: [plan] }
      ])
        inTime(() => truthfully('zh-CN', reply, { ...state, plans: [plan] }, { input: text }));
    }
});

// One thing told as a plan and as a note, who and when in the sentences before, and what stands around the thing to keep.
test.each([
  '我姐',
  '她周六来找我 ',
  '国庆回来 ',
  '票买的是三十号 ',
  '也就还又要会',
  '还得',
  '先在做了',
  '酒吧',
  '明天下午交表 ',
  '牙疼 ',
  '周五看牙医 ',
  '烦死了 ',
  '一天到晚',
  '好了 ',
  '我去',
  '要不要把',
  '谢',
  '彬的',
  '不是彬 ',
  '以后换成',
  '我孩子',
  '和小唐',
  'ok ',
  'h'
])('安排和记着的原话对得上、前一句说的是谁 · 「%s」重复到上限', part => {
  const at = new Date('2027-01-12T02:00:00Z');
  const zone = 'Asia/Shanghai';
  const claim = {
    mention: '小唐',
    name: '小唐',
    relation: 'child',
    polarity: 'affirm',
    speaker: 'self',
    confidence: 1
  };
  for (const start of ['', '周五'])
    for (const end of ['', '小唐', '！x']) {
      const text = long(start, part, end);
      inTime(() => plansSaid(text, at, zone));
      inTime(() => plansSaid('她周六来找我', at, zone, [], [text, text, text]));
      inTime(() => planOfNote(text, at, at, zone));
      inTime(() => movedNote(text, at, '2027-01-16', zone));
      inTime(() => [speaksOf(text, '和同事爬山'), speaksOf('和同事爬山', text)]);
      inTime(() => [noteLine('zh-CN', { text, at }, zone), noteInList('zh-CN', { text, at }, zone)]);
      inTime(() => [thingsSaid(text), offered(text, text)]);
      inTime(() => [takesOffer(text, '好啊'), takesOffer('要我记下来吗？', text)]);
      inTime(() => respelled(text, [{ id: '1', name: '韩彬', relation: 'colleague' }]));
      inTime(() =>
        amendment(text, [{ kind: 'person', id: '1', name: '韩彬', aliases: [], relation: 'colleague' }], at, zone)
      );
      inTime(() => [likelyFacts(text, at, { color: '紫色' }), spokenExtraction(text)]);
      inTime(() => validateExtraction(text, { people: [{ ...claim, evidence: text }], traits: [] }));
    }
});

// Said once more that it is off, put right with something beside it, a colour they are tired of, and what Momo cannot do.
test.each([
  '早就说了',
  '他不来了',
  'i told you ',
  'it is ',
  '是晓云',
  '哈哈',
  '要把',
  '要把这个改成那个吗？回「对」我就改',
  'Should I change ',
  '我跟',
  '我这就帮你',
  '给他发',
  '通知',
  '你今天还',
  '你要',
  '不是还已经',
  '五号房',
  '二十',
  '“',
  'i will tell ',
  'you are ',
  '么',
  '冇得',
  '恁白记 ',
  '这个你帮我记下 ',
  '喊我一哈 ',
  '昨天下班路上',
  '往后我',
  '我现在看',
  '还是米白顺眼 ',
  '我女儿叫今年才',
  '二十岁',
  '改十八了 ',
  '不等周五了 后天就去 ',
  '晚上那顿饭取消了 ',
  '来不了 改到周六 ',
  '唉一边是'
])('这一轮新加的规则 · 「%s」重复到上限', part => {
  const plans = [{ id: 'a', title: '体检', date: '2027-01-01' }];
  for (const [start, end] of [
    ['', '说一声'],
    ['我', '！x']
  ] as const) {
    const text = long(start, part, end);
    const reply = long(start, part, end, draft);
    for (const rule of [saysOffAgain, saysMoreThanIt, notToKeep, reminding, noteRequest, asksIfRemembered, asksFor])
      inTime(() => rule(text));
    inTime(() => amendAsked(reply));
    inTime(() => withoutErrand('zh-CN', reply));
    inTime(() => withoutMadeUpPlan('zh-CN', reply, [text]));
    inTime(() => withoutInventedRecall('zh-CN', text, reply, []));
    inTime(() => saysNote('zh-CN', reply, [text], now, 'Asia/Shanghai', [], text));
    inTime(() => [likelyFacts(text, now, { color: '紫色' }), proposals(text, now, '紫色'), spokenExtraction(text)]);
    inTime(() => [plansSaid(text, now, 'Asia/Shanghai'), planChange(text, plans, now, 'Asia/Shanghai', 'a')]);
    inTime(() =>
      truthfully('zh-CN', reply, { kept: false, waits: false, changed: false, gone: false }, { input: text })
    );
  }
});
