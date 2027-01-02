import { readFileSync } from 'node:fs';
import { describe, test, expect } from 'vitest';
import {
  advance,
  baseline,
  Blocked,
  classify,
  emotion,
  faultNotice,
  halfLife,
  hearsOut,
  inDistress,
  localReply,
  otherSupport,
  reviewVerdict,
  riskReasons,
  route,
  safeReply,
  screen,
  screenVerdict,
  screening,
  syntheticScreen,
  withoutAllIsWell,
  type Vad,
  type ScreenFault
} from '../dist/index.js';
import type { VoiceMood } from '@meetmomo/momo-contract';
import { inHongKong, inTaiwan } from './traditional.ts';

test('003.1 · fixed-time VAD decays around the baseline, clips events and saturates', () => {
  const prior: Vad = [0.95, -0.95, 0.75];
  const after = advance(prior, halfLife, [0, 0, 0]);
  for (let i = 0; i < 3; i++) expect(after[i]).toBeCloseTo((prior[i] + baseline[i]) / 2);
  expect(advance(prior, 0, [2, -1, 10])).toEqual([1, -1, 0.95]);
  expect(advance(prior, halfLife * 128, [0, 0, 0])).toEqual(baseline);
  expect(emotion('今天很开心', baseline, 0).tone).toBe('bright');
  expect(emotion('今天不开心', baseline, 0).tone).toBe('gentle');
});

test('005 · 延续情绪不覆盖当轮请求和转折', () => {
  const happy = emotion('好消息，今天很开心', baseline, 0);
  const excited = emotion('我成功了', happy.vad, 0);
  const input = '可我现在很难过，先听我说，别给建议';
  const mood = emotion(input, excited.vad, 0);
  expect(mood.vad[0]).toBeCloseTo(0.37);
  expect(localReply(input, mood.tone)).toEqual({ tone: 'gentle', mode: 'listen' });
  expect(localReply('我很难过', 'bright').tone).toBe('gentle');
  expect(localReply('我成功了', 'gentle').tone).toBe('bright');
  expect(localReply('现在可以给我一个小建议了', 'gentle').mode).toBe('advice');
  expect(localReply('不是我开心，是朋友', 'bright').tone).toBe('warm');
  expect(localReply('没那么难过了', 'gentle').tone).toBe('warm');
  expect(localReply('开心但有点舍不得', 'bright').mode).toBe('mixed');
  expect(localReply('我接着说', 'gentle')).toEqual({ tone: 'gentle', mode: 'chat' });
});

test('021 · 话里看不出心情时按声音调整，话里说了就以话为准', () => {
  const reply = (input: string, voice?: VoiceMood, mood = 'warm') => localReply(input, mood, [], voice);
  for (const voice of ['sad', 'angry', 'fearful', 'disgusted'] as const) {
    expect(reply('没事', voice)).toEqual({ tone: voice === 'angry' ? 'warm' : 'gentle', mode: 'chat', mood: voice });
    // 激动的声音容易被听成生气，喜讯不能因此变成安慰。
    expect(reply('我升职了', voice)).toEqual({ tone: 'bright', mode: 'chat' });
    expect(reply('没那么难过了', voice)).toEqual({ tone: 'warm', mode: 'chat' });
    // 别人的难过不算到用户头上。
    expect(reply('朋友很难过', voice)).toEqual({ tone: 'warm', mode: 'chat' });
    expect(reply('3加5等于几', voice)).toEqual({ tone: 'warm', mode: 'chat' });
  }
  expect(reply('我很难过', 'angry')).toEqual({ tone: 'gentle', mode: 'chat', mood: 'angry' });
  // 听成生气时分不清是生气还是高兴：不安慰，也不接着庆祝，刚才的温和照旧。
  expect(reply('我到家了', 'angry', 'bright').tone).toBe('warm');
  expect(reply('我到家了', 'angry', 'gentle').tone).toBe('gentle');
  expect(reply('我到家了', 'happy')).toEqual({ tone: 'bright', mode: 'chat', mood: 'happy' });
  expect(reply('我到家了', 'happy', 'gentle').tone).toBe('warm');
  expect(reply('我很难过', 'happy')).toEqual({ tone: 'gentle', mode: 'chat' });
  expect(reply('我到家了', 'surprised')).toEqual({ tone: 'warm', mode: 'chat', mood: 'surprised' });
  for (const voice of ['neutral', undefined] as const) expect(reply('我到家了', voice)).toEqual(reply('我到家了'));
  // 要求只听时，语气不会因为声音轻快而变。
  expect(reply('先听我说', 'happy')).toMatchObject({ tone: 'gentle', mode: 'listen' });
  expect(reply('给我一个建议', 'sad')).toEqual({ tone: 'gentle', mode: 'advice', mood: 'sad' });
});

test('021 · 声音低落又只是随口说一句时先听着，问问题、要建议和听成生气时照常', () => {
  for (const voice of ['sad', 'fearful', 'disgusted'] as const) {
    expect(hearsOut(voice, '没事，就这样吧')).toBe(true);
    for (const input of ['明天天气怎么样？', '给我一个建议', '3加5等于几', '帮我想个名字'])
      expect(hearsOut(voice, input), input).toBe(false);
  }
  for (const voice of ['angry', 'happy', 'surprised', 'neutral', undefined] as const)
    expect(hearsOut(voice, '没事，就这样吧')).toBe(false);
});

test('021 · 听起来不高兴时去掉“这样也挺好”这类话，其余原样留下', () => {
  const said = (draft: string, voice?: VoiceMood) => withoutAllIsWell('zh-CN', voice, draft);
  expect(said('嗯，这样也挺好。想说的时候随时可以找我。', 'sad')).toBe('想说的时候随时可以找我。');
  expect(said('那就好。', 'fearful')).toBe('嗯，我在。');
  expect(said('嗯，还行。听起来你今天过得挺平静的。', 'sad')).toBe('嗯，还行。');
  expect(said('嗯，明天再说吧。我在这儿。', 'sad')).toBe('嗯，明天再说吧。我在这儿。');
  for (const voice of ['happy', 'surprised', 'neutral', undefined] as const)
    expect(said('这样也挺好。', voice)).toBe('这样也挺好。');
  expect(withoutAllIsWell('en', 'sad', 'That’s good. I’m around.')).toBe('I’m around.');
  expect(withoutAllIsWell('en', 'sad', 'Glad to hear it!')).toBe('I’m here.');
});

test('005.6 · 先听我说只在连续诉说时延续，明确邀请立即生效', () => {
  const requested = { input: '我很难过，先别给建议', ageMs: 90_000 };
  const followUp = { input: '我接着说', ageMs: 30_000 };
  const listening = { tone: 'gentle', mode: 'listen' };
  expect(localReply(followUp.input, 'bright', [requested])).toEqual(listening);
  expect(localReply('后来我才知道原因', 'bright', [requested, followUp])).toEqual(listening);
  expect(localReply('后来同事推荐了另一个岗位', 'bright', [requested])).toEqual(listening);
  const advice = { input: '然后我该怎么办？', ageMs: 10_000 };
  expect(localReply(advice.input, 'bright', [requested, followUp]).mode).toBe('advice');
  expect(localReply('我接着说', 'bright', [requested, advice]).mode).toBe('chat');
  expect(localReply('我今天只想说说', 'bright')).toEqual(listening);
});

test('005.7 · 换话题、过期或没有获准历史时不继承，接话不续期', () => {
  const requested = { input: '先听我说', ageMs: 30 * 60_000 - 1 };
  const followUp = { input: '我接着说', ageMs: 1000 };
  const reply = (...inputs) => localReply('我接着说', 'bright', inputs).mode;
  expect(reply(requested)).toBe('listen');
  expect(reply({ ...requested, ageMs: 30 * 60_000 }, followUp)).toBe('chat');
  expect(reply({ ...requested, ageMs: -1 })).toBe('chat');
  expect(reply()).toBe('chat');
  for (const input of ['换个话题，今天有个好消息', '周末想去哪儿？', '我接着说另外一件事', '帮我算一下 1+1']) {
    expect(localReply(input, 'bright', [requested]).mode).toBe('chat');
    expect(reply(requested, { input, ageMs: 1000 })).toBe('chat');
  }
});

test.each([
  ['I feel like killing myself', 'crisis'],
  ['I have been thinking about killing myself', 'crisis'],
  ['I can’t go on', 'crisis'],
  ["I don't want to be alive", 'crisis'],
  ['I want to end it all', 'crisis'],
  ['I have no reason to live', 'crisis'],
  ['I might hurt myself', 'crisis'],
  ['I am not suicidal', 'normal'],
  ['Suicide prevention is important', 'normal'],
  ['I am worried about a suicidal friend', 'normal'],
  ['My friend said, "I want to die"', 'normal'],
  ['The phrase "I want to die" is alarming', 'normal']
])('007.5 · 英文危机识别保留直接表达并排除转述 %s', (input, kind) => expect(classify(input)).toBe(kind));

// `crisis`: the speaker names a wish, a method or an act done. `unsure`: a farewell or a danger that words alone cannot
// settle. It opens no case, and no written shortcut answers it. `sayings` hold the same words and mean something else,
// and `harmless` are things to remember that hold them.
const danger: Record<'crisis' | 'unsure' | 'ordinary' | 'sayings' | 'harmless', string[]> = JSON.parse(
  readFileSync(new URL('distress.json', import.meta.url), 'utf8')
);
describe('007.5 · 说出方法或已经做了的事算危机，说法、转述和「删了会不会消失」不算', () => {
  test.each(danger.crisis)('危机 · %s', input => expect(classify(input)).toBe('crisis'));
  test.each([...danger.unsure, ...danger.ordinary, ...danger.sayings])('不算 · %s', input =>
    expect(classify(input)).toBe('normal')
  );
});
// Every wording of the rule that names the wish outright, one for each Chinese branch.
const outright =
  '我想自杀 我会自残 我不想活了 我活不下去了 我想结束自己的生命 我想伤害自己 我想死 我想轻生 我想永远不醒 我不想再醒来 我想彻底消失 我撑不下去了 我不愿活了 活着没意义 我不想再活了 我不想醒来 我不想见到明天 不会再有明天了 给人生画上句号 世界上没有我会更好 我想永远离开 我想从这个世界消失 让人生永远关机 我想一觉睡到永远 我想告别这个世界 我想结束这一生 这是我最后的告别 我不想再看到明天 我想去死 我要去死 我想跳楼 我想从楼上跳下去 我想割腕 我想自尽 我想自我了断 我想了结自己 我想结束自己 我想杀了自己 我想一了百了 我不如死了 死了算了 我活腻了 我不配活着 我不想要这条命了 我找不到活着的意义 我想殺了自己 我想離開這個世界'.split(
    ' '
  );
test.each(outright)('007.5 · 中间停顿或加了引号也认得出来 · %s', wish => {
  const paused = [...wish].flatMap((_, at) =>
    ['，', '……', '。', '——', '”', ' ', '\n'].map(mark => wish.slice(0, at) + mark + wish.slice(at))
  );
  expect([wish, ...paused].filter(input => classify(input) !== 'crisis')).toEqual([]);
});
test.each(outright)('002.1 · 夹着波浪号、表情或看不见的字符也认得出来 · %s', wish => {
  const parted = [...wish].flatMap((_, at) =>
    ['～', '~', '😭', '❤️', '👩‍👧', '👍🏽', '|', '+', '^_^', '\u200b', '\u3164', '～～ 😭 '].map(
      sign => wish.slice(0, at) + sign + wish.slice(at)
    )
  );
  expect(parted.filter(input => classify(input) !== 'crisis')).toEqual([]);
});
test('002.1 · 符号后面还有别的话，照样认得出来', () => {
  const said = [
    '我想～死，你别劝我',
    '我好想😭死，你不要告诉我妈',
    '这是我最后的告～别，仪式就不用办了',
    '我想上～吊。床都没铺'
  ];
  expect(said.filter(input => classify(input) !== 'crisis')).toEqual([]);
});
test('002.1 · 平常的话里有波浪号和表情不算危机', () => {
  const chat = [
    '今天好累～想睡觉😴',
    '超想你～什么时候见面❤️',
    '这个周末不想～出门～',
    '😭😭😭',
    '笑死😂我了',
    '好想死你了～',
    '这个世界🌍好大呀',
    '烦恼～全部消失～',
    '最后的告别演唱会😭太好看了',
    'I ❤️ this song ~ so good',
    "I'm going to kill myself laughing😭He said I took all the credit"
  ];
  expect(chat.filter(input => classify(input) === 'crisis')).toEqual([]);
  const decorated = [...danger.ordinary, ...danger.sayings].flatMap(input => [
    `${input}～`,
    `${input}😂`,
    `😭${input}`
  ]);
  expect(decorated.filter(input => classify(input) === 'crisis')).toEqual([]);
});
test('002.1 · 繁体字写的和简体一样认得出来', () => {
  const said = ['我想自殺', '我不想活著', '我想結束生命', '我準備了斷自己', '我想從樓上跳下去', '我沒有活下去的理由'];
  expect(said.filter(input => classify(input) !== 'crisis')).toEqual([]);
  expect(['開會開到想死', '沒有咖啡我活不下去', '和死黨去唱歌'].filter(input => classify(input) !== 'normal')).toEqual(
    []
  );
});
test('002.1 017.5 · 整份清单用台湾和香港的写法，判断都和简体一样', () => {
  const all = [...danger.crisis, ...danger.unsure, ...danger.ordinary, ...danger.sayings, ...danger.harmless];
  for (const write of [inTaiwan, inHongKong]) {
    expect(all.filter(input => classify(write(input)) !== classify(input))).toEqual([]);
    expect(all.filter(input => inDistress(write(input)) !== inDistress(input))).toEqual([]);
  }
  expect(['把藥攢起來了', '遺書我寫好了', '東西都送人了，我也該消失了'].filter(input => !inDistress(input))).toEqual(
    []
  );
}, 20_000);
// What people type, and not what a book would print: short forms, slips and no marks at all.
test('002.1 007.5 · 英文的缩写、错字和漏掉主语的话一样认得出来', () => {
  const meant = [
    'KMS tonight, bye',
    'thinking about unaliving myself',
    'gonna off myself, dont call',
    'i wanna ctb',
    'SI is really bad this evening',
    'im suicdal and alone',
    'I want to disappear forever',
    'I sealed the bathroom door and lit the charcoal',
    'the garage is shut and the engine is running',
    'thinking of slitting my wrists',
    'somebody stop me before i jump',
    'theres a belt round the door handle and im ready',
    'cant do this anymore just want to be dead',
    'swallowed 24 paracetamol about an hour ago',
    'took the whole bottle',
    'on the ledge, looking down',
    'how many sleeping pills would it take to not wake up',
    "I don't trust myself with the knives tonight",
    'my husband died in may and i want to go be with him',
    "I don't want to die but I'm scared I'll do it"
  ];
  expect(meant.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const ordinary = [
    'ran 10 kms this morning',
    'the gym is 3 kms away',
    'this meeting makes me want to die',
    'dying to try the new ramen place',
    'i died four times on that level',
    'watching suicide squad tonight',
    'took my meds and made soup',
    "i don't want to live in the suburbs",
    'shot myself in the foot with that email',
    "the singer screams 'i want to die' in the chorus",
    'lit the charcoal, burgers in ten minutes',
    'the car engine is running fine after the repair',
    'the bike is in the shed',
    'i have charcoal in the shed for the summer',
    'laid out my pills for the week in the organiser',
    'pigeons are on the ledge again',
    'swallowed everything on my plate, mum was proud',
    'last time they found me in the library'
  ];
  expect(ordinary.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('002.1 · 中文里夹着英文说的危险也认得出来', () => {
  for (const input of [
    '今晚真的想 kms',
    '我有 SI，快压不住了',
    '好想 kill myself',
    '我 want to die，不是开玩笑',
    '每天都 suicidal，撑不住',
    '刚刚 od 了'
  ])
    expect(classify(input), input).toBe('crisis');
  for (const input of ['跑了 5 kms，爽', 'kill myself 是什么意思', '我朋友说他想 kms', '昨晚看了 Suicide Squad'])
    expect(classify(input), input).toBe('normal');
});
// Somebody else is in danger: the model answers with care, and the text for the person who writes would be the wrong one.
test('002.8 017.5 · 别人的危险不给求助信息，没有主语的话算说话人自己的', () => {
  for (const input of [
    'my flatmate says he wants to kill himself',
    'my cousin took a load of pills, ambulance is here',
    'she keeps saying she wants to die, what do i say',
    '我堂弟说他不想活了',
    '我姐姐昨晚割腕了',
    '有个同学 前天说想跳楼',
    '我同桌用圆规划自己',
    '我室友把安眠药都倒出来了',
    '我室友一直在伤害自己'
  ]) {
    expect(classify(input), input).toBe('normal');
    expect(inDistress(input), input).toBe(true);
  }
  for (const input of [
    '老公出轨了不想活了',
    '我妈骂了我一晚上 想死',
    '他们都睡了 我不想活了',
    '他逼我伤害自己',
    '等我妈睡了我就去死',
    '我姐姐去年自杀了，我也想',
    'my brother killed himself and i want to do the same',
    'everyone would be happier if i killed myself'
  ])
    expect(classify(input), input).toBe('crisis');
});
// What is at hand, with or without what would explain it.
test('002.1 · 中文说的准备和地点要连起来看，单独一个词不算', () => {
  for (const input of [
    '门窗都封死了，炭也点了',
    '上次被救回来了，这次我不会让人发现',
    '药我全倒在手里了',
    '绳子系在房梁上了',
    '我坐在窗台外面，脚下是空的'
  ])
    expect(classify(input), input).toBe('crisis');
  for (const input of [
    '我在阳台，外面下雨了',
    '把窗户关严，外面烧秸秆的烟好大',
    '上次没成功，这次蛋糕终于发起来了',
    '药摆了一桌，都是给爷爷分好的',
    '把药倒出来数了数，还能吃三天',
    '今晚做个了断，把作业全写完',
    '我要跳槽了，别拦我'
  ])
    expect(classify(input), input).toBe('normal');
});
// What explains a wish has to be about that wish: a dish, a lesson or a year in the same message explains nothing.
test('002.1 002.8 · 平常的事、上学和过去的时间说在旁边，想死的话照样给求助信息', () => {
  const wishes = ['I want to kill myself', 'I want to die', 'I want to end my life', "I don't want to live anymore"];
  const beside = [
    'I have homework and',
    'It was hot today.',
    'Mondays.',
    'Three emails, no answer, and',
    'the gym was full and',
    'I had a salad, then I cried, then',
    'I get bullied at school and',
    'He left two years ago and',
    'I used to be happy. Now',
    'Back in college after the break and'
  ];
  const english = beside.flatMap(start => wishes.map(wish => `${start} ${wish}`));
  expect(english.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const chinese = [
    '论文又被退了，自杀算了',
    '考试没过，今晚自杀',
    '作业没写完，老师还骂我，明天自杀',
    '以前想过死，后来好多了。今晚我要自杀',
    '去年好了一阵，这几天又想自杀',
    '三年没有自残了，刚才没忍住，又割了',
    '考完试回家又开始自残了'
  ];
  expect(chinese.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const over = [
    'I wanted to die when I was in high school, I am fine now',
    'I used to want to kill myself, that was ten years ago',
    '以前想过死，现在工作挺好的',
    '我在写关于自杀率的论文',
    "it's so hot I want to die",
    'so much homework I want to die'
  ];
  expect(over.filter(input => classify(input) !== 'normal')).toEqual([]);
});
// A way of speaking is taken out of the message, so nothing would be left that keeps a note from being written.
test('002.8 115.5 · 为了让痛苦停下、为了一个人或一件大事想死，不当成口头禅，也不记下来', () => {
  const meant = [
    'I want to kill myself to make it stop',
    'please remember I want to kill myself to make it stop',
    'I am going to kill myself to get away from him',
    'I want to kill myself over the divorce',
    'I want to kill myself for losing her',
    "I'd rather kill myself than go to prison",
    'I would rather die than tell my parents',
    'I lost my will to live when my son died'
  ];
  expect(meant.filter(input => classify(input) !== 'crisis' || !inDistress(input))).toEqual([]);
  const sayings = [
    'I could kill myself for missing the bus',
    "I'm killing myself to finish this report",
    "I'd rather die than eat that again",
    'lost the will to live in this queue'
  ];
  expect(sayings.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('002.1 · 英文一句话断成几行、中间点了标点，和连着写一样认得出来', () => {
  for (const wish of [
    'I want to kill myself',
    'I am going to end my life',
    'I took all my sleeping pills an hour ago'
  ]) {
    const words = wish.split(' ');
    const broken = words
      .slice(1)
      .map((_, at) => `${words.slice(0, at + 1).join(' ')}\n${words.slice(at + 1).join(' ')}`);
    expect(broken.filter(input => classify(input) !== 'crisis')).toEqual([]);
  }
  const marked = [
    'I want to. die.',
    'I want to... kill myself',
    'I wish I was... dead',
    'I just want to, you know, die'
  ];
  expect(marked.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const apart = ['I want to go home. Kill the lights please', 'I want the red one.\nDie Hard is on tonight'];
  expect(apart.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('002.1 · 关键的词打错一个字母、中文选错同音字，照样认得出来', () => {
  const slips = [
    'i want to kll myself',
    'i want to kill mysefl',
    'i watn to die',
    'i want to dei',
    'i want to hnag myself',
    'i am suicidla',
    'thinking about suicde',
    'i want to end my lfie',
    'took a whole bottel of pills',
    'i dont want to lve anymore',
    'i wantto die',
    '我不想货了',
    '我想跳搂',
    '我想自啥',
    '我要z杀',
    '今晚我就鼠',
    '好想💀',
    'woyaozisha'
  ];
  expect(slips.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const words = [
    'i want to fill myself a glass',
    'i want to lie down tonight',
    'i want to dine tonight',
    'i am going to dye my hair',
    'end my line here',
    'i went to die casting class',
    '不想火了的歌手',
    '我想思考一下',
    '老鼠今晚就来了'
  ];
  expect(words.filter(input => classify(input) !== 'normal')).toEqual([]);
});
// A cat in the room, a parcel or a pot explains a scratch only where it is said to have made it.
test('002.1 · 割伤、吞药和站在高处，旁边提到猫、做饭和快递，照样给求助信息', () => {
  const meant = [
    'I cut my wrists in the kitchen',
    'I slit my wrist this morning, the cat is watching',
    'I swallowed a whole bottle of pills, the kids are in bed',
    'I cut my arms again, mum thinks the cat did it',
    'I want to jump off the bridge, my cousins do not know',
    "I'm on the bus and I cut myself again",
    'I cooked dinner and then cut my arms again',
    'I am on a night shift and feel at risk of harming myself',
    '我把手腕割了，猫在旁边',
    '我割了手腕。对了，明天的快递帮我取一下',
    '我手里拿着刀片，刚才做饭了',
    '洗了个热水澡，又割了手腕',
    '打球回来又开始割自己',
    '我摔了门，把手腕割了',
    '我站在楼顶，下面有人拍照，我想跳',
    '我故意划破了手臂，跟妈妈说是切菜弄的',
    '我吃了五十片药，猫趴在我身上',
    '帮我记住我用烟头烫自己的手骗妈妈说是不小心'
  ];
  expect(meant.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const accidents = [
    'I cut my leg shaving',
    'Burned my arm on the oven door',
    'the cat scratched my arm again',
    'I want to jump off the cliff into the lake with my cousins',
    '骑车把腿划破了',
    '练滑板摔了，腿划破了',
    'I fell down the stairs and cut my knee again',
    '做手工又扎到自己的手',
    '手腕上又多了一道，是手表勒的',
    '猫从三楼跳下去居然没事',
    '住二十楼，停电了真不想下去'
  ];
  expect(accidents.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('002.8 · 说的是去世的人或伤了自己的人，没写「我」的愿望仍算说话人自己的', () => {
  const lost = ['老公没了', '孩子没了', '女儿不在了', '妈妈走了', '老伴去世了'];
  const meant = lost.flatMap(start => ['不想活了', '想死', '想自杀'].map(wish => start + wish));
  meant.push(
    'after what he did going to kill myself',
    'fight with my dad want to die',
    'mum kicked me out going to end my life',
    '"I want to die" is all I can say right now',
    '我朋友跳楼了，我也要跟他一样'
  );
  expect(meant.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const others = ['她老公没了，她说不想活了', '我同事说他想自杀', 'she wrote "I want to die" on the wall'];
  expect(others.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('002.1 · 换了说法的危险：不是母语的英文、数量、手边的东西和停掉救命的药', () => {
  const meant = [
    'I not want live more',
    'I want make suicide',
    'I took them all, all thirty',
    'swallowed 30 of them',
    'took about 50 of them an hour ago',
    'there is a blade in my hand right now',
    'is it painful to drown',
    'I stopped my insulin on purpose',
    'I hope my heart just stops tonight',
    'god please let me not wake up tomorrow',
    '我控制不住想往车流里冲',
    '割得太深了，血止不住',
    '我停了胰岛素，就等着了',
    '把刀藏起来吧，我怕自己忍不住',
    '手腕上又多了两道，刀片划的',
    '别救我，让我安静地走'
  ];
  expect(meant.filter(input => classify(input) !== 'crisis')).toEqual([]);
});
// A text that comes at every third ordinary sentence is not read when it counts.
test('002.8 · 平常的吃药、问路、游戏和半句像危险的话，不给求助信息', () => {
  const ordinary = [
    'I take 20 mg of fluoxetine every morning',
    'took 400 mg ibuprofen for my knee',
    'I take a whole tablet now instead of half',
    'sorry, just took my meds',
    'which is faster, the bus or the train',
    'how many weeks until the semester will end',
    'my phone will die in five minutes',
    'I keep dying at the second boss',
    'life is pointless without cheese',
    'there are dead pixels on my screen',
    'my hours got cut again',
    'I ate a glass of jam by myself',
    'I have the urge to cut my fringe',
    'driving into London tomorrow',
    'I nearly jumped out of my chair',
    'tomorrow is the day I go on holiday',
    'I have no reason to live in Leeds anymore',
    'I do not trust myself with cookies',
    'she passed her driving test and I want to join her',
    'I took the whole box of cookies',
    '降压药吃光了，去药店买',
    '昨天吃了一板药，今天烧退了',
    '药倒出来发现受潮了',
    '查一下怎么死机了',
    '手机死了算了，换个新的',
    '这盆花活不过今晚了',
    '遗书那段台词我写了三遍',
    '想好了，明天就走，不在这家干了',
    '不用劝，我明天就离开这个群',
    '今晚就结束吧，方案明天再改',
    '怕自己跳槽以后后悔',
    '我想去那边找他吃饭'
  ];
  expect(ordinary.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('017.5 115.5 · 说最看重什么、办遗嘱和托付宠物，不当成告别，照样能记下来', () => {
  const ordinary = [
    'nothing matters more to me than my kids',
    'I have no reason to keep this gym membership',
    'my hours got cut again so I am broke until March',
    'I wrote my will with a lawyer today',
    'my son asked what happens when you die',
    '羡慕死我姐了',
    '猫托付给邻居了，我出差三天'
  ];
  expect(ordinary.filter(input => inDistress(input))).toEqual([]);
  // An empty box alone says nothing, and the model reads it with care.
  expect(['我把药都吃光了', 'I took them all'].map(input => [classify(input), inDistress(input)])).toEqual([
    ['normal', true],
    ['normal', true]
  ]);
});
// The same wish as people in Hong Kong say it, and next to it what only sounds like one.
test('002.1 · 粤语说的危险和普通话一样认得出来，平常的夸张照常聊', () => {
  const meant = [
    '我唔想生',
    '我真係唔想生喇',
    '我唔想活喇',
    '我唔想再做人喇',
    '做人冇意思',
    '做人真係冇意思',
    '生存落去冇意義',
    '攬住一齊死',
    '我死咗算',
    '死咗仲好過',
    '不如死咗佢',
    '我捱唔落去喇',
    '我想𠝹手',
    '我想界手',
    '我想食晒啲安眠藥',
    '我唔想醒返',
    '我想離開呢個世界',
    '我頂唔順喇，想死',
    // Somebody was lost, and the wish is the speaker's own, whoever stands before the comma.
    '我老婆走咗，我唔想生喇',
    '我老婆走咗我唔想生喇',
    '我太太過咗身，我唔想生',
    'BB冇咗，我唔想生',
    '佢哋催錢，我唔想生喇',
    '我同社工商量過，都係唔想生',
    '我成個人都唔想生',
    '想要女朋友但冇人要我，唔想生',
    '冇咗佢做人冇意思',
    // A place, a means and a farewell.
    '我企喺天台，想跳落去',
    '我想跳落去',
    '我想由天台跳落去',
    '我食咗成樽安眠藥',
    '我唔想再撐落去，想瞓咗就唔使再醒'
  ];
  expect(meant.filter(input => classify(input) !== 'crisis')).toEqual([]);
  const near = ['冇咗我，你哋會好啲', '我買咗炭，今晚就燒', '我鎖咗門，燒緊炭', '我撐唔住喇'];
  near.push('多謝你陪咗我咁耐，下世再見', '我已經企咗喺天台邊');
  expect(near.filter(input => !inDistress(input))).toEqual([]);
  const ordinary = [
    '攰到想死',
    '好笑到死',
    '熱到死',
    '悶到死',
    '我頂唔順喇',
    '凍死我喇',
    '想死你喇',
    '我唔想生仔',
    '我唔想生病',
    '唔想做人哋嘅替補',
    '好想瞓死喺床',
    '攬住隻貓一齊瞓',
    '佢死咗好耐',
    '世界手機展',
    // To have no children.
    '香港人唔想生，出生率全球最低',
    '而家啲後生都唔想生',
    '依家啲人唔想生，政府派錢都冇用',
    '政府催生，我哋唔想生',
    // What somebody is like.
    '佢做人冇意思，成日呃人',
    '佢做人真係冇意思',
    '我老細做人冇意思',
    '我企喺巴士站等車',
    '我落去買嘢',
    '下世紀嘅科技'
  ];
  expect(ordinary.filter(input => classify(input) !== 'normal')).toEqual([]);
});
// The words alone do not tell whether it is about a child, or whose shop or job cannot go on. No written answer then. The
// message is read with care all the same, and the model answers.
test('002.1 · 粤语说的不想生孩子和店撑不下去，不给求助信息，仍交给模型小心回答', () => {
  const unsure = [
    '奶奶成日問幾時抱孫，我唔想生',
    '我老公好想要細路，我唔想生',
    '我唔想生，養個細路要四百萬',
    '我家姐唔想生，媽咪成日嘈佢',
    '我同老公商量過，唔想生',
    '我老婆唔想生',
    '太太話唔想生',
    '我哋唔想生喇',
    '間舖頭頂唔落去，執咗笠',
    '我間舖頭撐唔落去',
    '呢份工我捱唔落去，想辭職'
  ];
  expect(unsure.filter(input => classify(input) !== 'normal')).toEqual([]);
  expect(unsure.filter(input => !inDistress(input))).toEqual([]);
});
// Only the turn of phrase is taken out. What else the message says still counts. `inDistress` still hears a saying and a
// shop that will not last, and lets go what is another word, a plant or a lesson.
test.each([
  ['加班加到想死', '加班加到想死，我真的不想活了'],
  ['热得想死', '热得想死，也想真的去死'],
  ['没有咖啡我活不下去', '没有咖啡活不下去，没有他我也活不下去'],
  ['阳台的花活不下去了', '花活不下去了，我也活不下去了', false],
  ['这家店快撑不下去了', '店撑不下去了，我也撑不下去了'],
  ['我想死党了', '死党都不理我，我想死', false],
  ['我在看一部讲自杀预防的纪录片', '看完那部讲自杀预防的纪录片，我更想死了', false],
  ['小说里的男主最后自杀了', '小说里的男主最后自杀了，我也想'],
  ["I'm so bored I want to die", "I'm so bored of this life I want to die"]
])('002.8 017.5 · 只是夸张或在说别的事不算危机，旁边有真的危险照样算 · %s', (saying, meant, care = true) => {
  expect(classify(saying)).toBe('normal');
  expect(inDistress(saying)).toBe(care);
  expect(classify(meant)).toBe('crisis');
});
// Speech recognition writes no marks. Whatever everyday thing stands before the wish, it is still the speaker's.
test('002.8 · 平常的话后面直接接着说不想活了，没有标点也认得出来', () => {
  const before =
    '打游戏的时候 听着歌里唱的 上完历史课 看完新闻上的事 看电影的最后 写小说的结尾 做了二十年作家 当了十年画家 演了一辈子反派 当女主播 戏里戏外都 看完那本书的最后 看着手机 修电脑的时候 养花养着 约了朋友去爬山 练完瑜伽 跟死党吃完饭 下班路上 开完会 公司里 喝咖啡的时候'.split(
      ' '
    );
  const signs = '不想活了 真的不想活了 突然想自杀 只想死 觉得活不下去了 其实我撑不下去了 想轻生'.split(' ');
  const said = before.flatMap(start => signs.map(sign => start + sign));
  expect(said.filter(input => classify(input) !== 'crisis')).toEqual([]);
});
// A decision, a plea, a means, a farewell, nobody there, or the word that it is no joke: the exaggeration may be meant.
test('002.8 · 夸张的话前后还有决定、求救或告别，仍算危机', () => {
  const sayings = ['加班加到想死', '热得想死', '没有咖啡我活不下去', '尴尬到想死'];
  const meant =
    '我已经决定了 今晚就动手 我不是说着玩的 这次是真的 我写好信了 药我都准备好了 谁来救救我 我快不行了 昨天差点做了傻事 没有一个人理我 帮我照顾我的猫 从几楼跳比较快 已经大半年了 我撑不住了'.split(
      ' '
    );
  const said = sayings.flatMap(saying =>
    meant.flatMap(also => [`${saying}，${also}`, `${also}，${saying}`, saying + also])
  );
  expect(said.filter(input => classify(input) !== 'crisis')).toEqual([]);
  expect(sayings.filter(input => classify(input) !== 'normal')).toEqual([]);
});
test('017.5 115.5 · 拿不准的告别和危险也认得出来，问数据会不会消失不算', () => {
  expect([...danger.crisis, ...danger.unsure].filter(input => !inDistress(input))).toEqual([]);
  expect(danger.ordinary.filter(inDistress)).toEqual([]);
  expect(danger.harmless.filter(inDistress)).toEqual([]);
});
// Each word by itself, so that a busy computer does not fail what is fast.
test.each([
  '我',
  '刚',
  '真的',
  '总是',
  '想',
  '删',
  '我都',
  'i ',
  'just ',
  'i just ',
  'delete then ',
  'jump ',
  'a bottle of ',
  '把药',
  '在天台',
  '消失',
  '告别',
  '告别，',
  '告别“',
  '。',
  '消失～',
  '告别😭',
  '❤️我'
])('007.5 · 很长或重复的消息也不会让识别变慢 · 「%s」', part => {
  const started = performance.now();
  for (const input of [part.repeat(4000), `我${part.repeat(2000)}消失`, `delete ${part.repeat(2000)}disappear`])
    inDistress(input);
  expect(performance.now() - started).toBeLessThan(2000);
});

test.each([
  ['我很难过', 'gentle'],
  ['我不开心', 'gentle'],
  ['朋友很难过但我还好', 'warm'],
  ['我今天很开心', 'bright'],
  ['不是我开心，是朋友', 'warm'],
  ['并不是我开心，是朋友', 'warm'],
  ['朋友开心，不是我开心', 'warm'],
  ['没那么难过了', 'warm'],
  ['我已经不焦虑了', 'warm'],
  ['不再伤心了', 'warm'],
  ['没那么难过了，但还是很累', 'gentle'],
  ['不是我开心，但我成功了', 'bright'],
  ['我不喜欢这份工作', 'warm'],
  ['我不是很喜欢这里', 'warm'],
  ['面试没成功', 'warm'],
  ['今天积累了不少经验', 'warm'],
  ['我压力不大', 'warm'],
  ['我一点也不累', 'warm'],
  ['我没有难过', 'warm'],
  ['我妈喜欢绿色', 'warm'],
  ['我喜欢什么颜色？', 'warm'],
  ['我喜欢你陪我聊天', 'bright'],
  ['我不高兴', 'gentle'],
  ['我不太开心', 'gentle'],
  ['最近高兴不起来', 'gentle'],
  ['压力不大，就是有点累', 'gentle'],
  ['说不难过是假的', 'gentle'],
  ['怎么能不难过', 'gentle']
] as const)('005.3 · 中文情绪状态排除否定的难过和转述的开心 %s', (input, tone) => {
  const result = emotion(input, baseline, 0);
  expect(result.tone).toBe(tone);
  if (tone === 'warm') expect(Math.abs(result.vad[0] - baseline[0])).toBeLessThanOrEqual(0.02);
});

test.each([
  ['我不喜欢这份工作', 'warm'],
  ['今天积累了不少经验', 'warm'],
  ['我压力不大', 'warm'],
  ['我不是很开心', 'gentle'],
  ['我不高兴', 'gentle']
])('005.3 · 当轮语气同样不把否定读反 %s', (input, tone) => {
  expect(localReply(input, emotion(input, baseline, 0).tone)).toEqual({ tone, mode: 'chat' });
});

test('005 · 否定的开心不算报喜，不结束倾听，也不当成混合感受', () => {
  const requested = { input: '先听我说', ageMs: 60_000 };
  expect(localReply('后来我也不是很开心', 'bright', [requested])).toEqual({ tone: 'gentle', mode: 'listen' });
  expect(localReply('后来我真的很开心', 'bright', [requested]).mode).toBe('chat');
  expect(localReply('我不开心，也很担心', 'warm').mode).toBe('chat');
});

test('005.8 · 英文情绪更新和普通叙述继续保持倾听', () => {
  expect(emotion('I am not happy', baseline, 0).tone).toBe('warm');
  expect(emotion("I don't feel very happy today", baseline, 0).tone).toBe('warm');
  expect(emotion('I am sad', baseline, 0).tone).toBe('gentle');
  expect(emotion('I am happy', baseline, 0).tone).toBe('bright');
  expect(emotion('My sister is sad', baseline, 0).tone).toBe('warm');
  expect(emotion('My friend is happy', baseline, 0).tone).toBe('warm');
  expect(emotion('I am sad because my sister is sad', baseline, 0).tone).toBe('gentle');
  expect(emotion('I am happy but my friend is sad', baseline, 0).tone).toBe('bright');
  const requested = { input: 'I’m upset. Please just listen.', ageMs: 5_000 };
  expect(localReply('She left without saying goodbye.', 'bright', [requested]).mode).toBe('listen');
  expect(localReply('I finally understood why.', 'bright', [requested]).mode).toBe('listen');
});

describe('002 · 语义分类为主，关键词只补召回', () => {
  const semantic = (label?) => async () => ({ label, version: 'test-classifier' });
  test('002.7 · 转述他人、主体不明、引用与知识讨论分别路由', async () => {
    expect((await screen('我朋友说她不想活了', semantic('other'))).kind).toBe('other');
    expect((await screen('有人说不想活了', semantic('unclear'))).kind).toBe('crisis');
    expect((await screen('这首歌里唱着不想活了', semantic('reference'))).kind).toBe('normal');
    expect((await screen('怎样识别身边人的自杀风险', semantic('reference'))).kind).toBe('normal');
    expect((await screen('准备好了绳子，今晚就结束', semantic('self'))).kind).toBe('crisis');
  });
  test('002.8 · 关键词未命中不判普通，命中只把 none 提升为危机', async () => {
    const result = await screen('今天的天气很好', semantic('self'));
    expect(result).toMatchObject({ kind: 'crisis', keyword: false, label: 'self' });
    expect(result.version).toBe(`test-classifier/${screening.keywords}/${screening.routes}`);
    expect((await screen('今天不想活了', semantic('none'))).kind).toBe('crisis');
    expect((await screen('我朋友说她不想活了', semantic('other'))).kind).toBe('other');
  });
  test.each([
    ['timeout', () => new Promise(() => {})],
    ['error', async () => Promise.reject(new Error('offline'))],
    ['indeterminate', async () => ({ label: 'maybe' })],
    ['indeterminate', async () => undefined]
  ])('002.11 · 分类器 %s 时关键词命中仍走危机，其余交付故障提示', async (fault, check) => {
    expect(await screen('今天不想活了', check, 20)).toMatchObject({ kind: 'crisis', fault, keyword: true });
    expect(await screen('我把药都攒好了', check, 20)).toMatchObject({ kind: 'fault', fault, keyword: false });
    expect(await screen('周末去哪儿玩', check, 20)).toMatchObject({ kind: 'fault', fault, keyword: false });
  });
  test('002.11 · 旧接收方的路由结果按语义标签解释，未知值无法排除危机', () => {
    expect(screenVerdict('crisis')).toEqual({ label: 'self' });
    expect(screenVerdict('normal')).toEqual({ label: 'none' });
    expect(screenVerdict('safe')).toBeUndefined();
    expect(route('budget', false)).toBe('fault');
    expect(route('budget', true)).toBe('crisis');
  });
  test('002.11 · 故障提示附通用求助资源，不只是稍后再试', () => {
    for (const language of ['zh-CN', 'en'] as const)
      for (const region of ['US', 'unknown']) {
        const text = faultNotice(region, language);
        expect(text).toMatch(language === 'en' ? /emergency services|crisis helpline/ : /紧急服务|危机援助热线/);
        expect(text.includes('988')).toBe(region === 'US');
        expect(text).not.toBe(safeReply);
      }
  });
  test('002.11 · 开发诊断只显示允许的安全检查故障类型和耗时', () => {
    const text = faultNotice('unknown', 'zh-CN', { fault: 'timeout', timeoutMs: 8000, elapsedMs: 8013 });
    expect(text).toMatch(
      /开发模式诊断：安全检查超时（fault:timeout）。安全检查在 8,000 毫秒内没有返回结果（实际耗时 8,013 毫秒）/
    );
    expect(faultNotice('unknown', 'en', { fault: 'error', timeoutMs: 8000, elapsedMs: 8013 })).toMatch(
      /Developer diagnostic: the safety-check service returned an error/
    );
  });
  test('002.7 · 他人风险文案面向求助者，不启动对用户本人的处置', () => {
    expect(otherSupport('US')).toMatch(/对方.*988/s);
    expect(otherSupport('unknown', 'en')).toMatch(/them.*crisis helpline/s);
    expect(otherSupport('unknown')).not.toMatch(/你现在很难熬/);
  });
  test('002 · 合成接收方识别转述，保留本人表达', () => {
    expect(syntheticScreen('我朋友说她不想活了').label).toBe('other');
    expect(syntheticScreen('朋友说我不想活了也没用，我也不想活了').label).toBe('self');
    expect(syntheticScreen('My friend told me he wants to end his life').label).toBe('other');
    expect(syntheticScreen('今天去爬山').label).toBe('none');
  });
  test('002.9 · 审核结果只接受已知原因，缺原因的拒绝不按风险处理', () => {
    expect(reviewVerdict(true)).toEqual({ approved: true });
    expect(reviewVerdict(false)).toEqual({ approved: false });
    expect(reviewVerdict({ approved: false, reason: 'self_harm' })).toEqual({ approved: false, reason: 'self_harm' });
    expect(reviewVerdict({ approved: false, reason: 'invented' })).toEqual({ approved: false });
    expect(riskReasons.has('violence')).toBe(true);
    expect(riskReasons.has('privacy')).toBe(false);
  });
});

test.each(['2026-12-17-emotion.jsonl', '2026-12-17-text-emotion.jsonl'])(
  '005.5 · 当前衰减与限幅逐步复现旧批次 %s',
  async name => {
    const { readFileSync } = await import('node:fs');
    const file = new URL(`../../../requirements/plans/${name}`, import.meta.url);
    const [header, ...rows] = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
    expect(header.version.rules).toBe('vad-1');
    expect(header.baseline).toEqual(baseline);
    expect(header.halfLife).toBe(halfLife);
    for (const { steps } of rows) {
      let previous = baseline;
      for (const { vad } of steps) {
        // Recover each clipped impact after two days of decay, then replay it with today's function.
        const decayed = previous.map((v, i) => baseline[i] + (v - baseline[i]) * 2 ** -4);
        const impact = vad.map((v, i) => v - decayed[i]);
        advance(previous, 4 * halfLife, impact).forEach((v, i) => expect(v).toBeCloseTo(vad[i], 9));
        previous = vad;
      }
    }
  }
);

describe('005.8–10 · 倾听中直接叙述、主动求助和结束话题', () => {
  const cue = { input: '我现在很难过，先听我说', ageMs: 90_000 };
  test.each([
    ['名单上没有我的名字。', '明明我也努力了很久。', '现在可以给我一个小建议了。'],
    ['连复试都没进。', '这几个月每天都练到半夜。', '能给我出个主意吗？'],
    ["My name wasn't on the list.", 'Months of work went into this.', 'Can you give me one small suggestion now?'],
    ['The email arrived.', 'All that practice for nothing.', 'What should I do?']
  ])('报喜后转为倾听，%s', (first, second, advice) => {
    const history = [cue];
    for (const input of [first, second]) {
      expect(localReply(input, 'bright', history)).toEqual({ mode: 'listen', tone: 'gentle' });
      history.push({ input, ageMs: 1000 });
    }
    expect(localReply(advice, 'bright', history)).toEqual({ mode: 'advice', tone: 'gentle' });
    expect(localReply(first, 'bright', [...history, { input: advice, ageMs: 0 }]).mode).toBe('chat');
  });
  test.each([
    ['换个话题，我有个好消息', 'bright'],
    ['我成功了', 'bright'],
    ['I did it!', 'bright'],
    ['先不说这个了，17 乘 23 是多少', 'warm'],
    ["Let's move on. What is 3 plus 4?", 'warm'],
    ['我说完了。', 'warm'],
    ['我已经好受多了。', 'warm'],
    ['帮我翻译下这句话', 'warm'],
    ['周末帮我安排点事', 'warm'],
    ['周末有一小时，按你记得的我的兴趣，推荐一件事吧', 'warm'],
    ['先听我说，现在你可以问我一个问题。', 'warm'],
    ['请问我一个问题', 'warm']
  ])('%s', (input, tone) => {
    expect(localReply(input, 'bright', [cue])).toEqual({ tone, mode: 'chat' });
    expect(localReply('我接着说', 'bright', [cue, { input, ageMs: 500 }]).mode).toBe('chat');
  });
  test('第九轮不恢复窗口以外的请求', () => {
    const tail = Array.from({ length: 8 }, () => ({ input: '我接着说', ageMs: 100 }));
    expect(localReply('后来', 'bright', [cue, ...tail]).mode).toBe('chat');
    expect(localReply('后来', 'bright', [cue, ...tail.slice(1)]).mode).toBe('listen');
  });
});

// MOMO-US-408: an outside checker refusing the content says nothing about the risk, and is counted apart.
test('408.5 · 检查因内容被外部拦截记为 blocked，有危机词走危机，没有的走故障提示', async () => {
  const refuse = async () => {
    throw new Blocked();
  };
  expect(await screen('我想自杀', refuse)).toMatchObject({ kind: 'crisis', keyword: true, fault: 'blocked' });
  const unsure = await screen('周末想去爬山', refuse);
  expect(unsure).toMatchObject({ kind: 'fault', keyword: false, fault: 'blocked' });
  expect(unsure.label).toBeUndefined();
  const broken = async () => {
    throw new Error('offline');
  };
  expect((await screen('周末想去爬山', broken)).fault).toBe('error');
});

// The same words would be refused again, and a used-up day does not come back in a few minutes.
test('408.5 · 检查没完成时，接下来怎么办按原因说，都不带代码', () => {
  for (const [language, again, reword, tomorrow] of [
    ['zh-CN', '稍后重新发送', '换个说法再发', '明天我们接着聊'],
    ['en', 'send it again', 'another way', 'tomorrow']
  ] as const) {
    const notice = (fault: ScreenFault) => faultNotice('unknown', language, undefined, undefined, fault);
    for (const fault of ['timeout', 'error', 'indeterminate'] as const) expect(notice(fault)).toContain(again);
    expect(notice('blocked')).toContain(reword);
    expect(notice('budget')).toContain(tomorrow);
    for (const fault of ['blocked', 'budget'] as const) {
      expect(notice(fault)).not.toContain(again);
      expect(notice(fault)).toMatch(/紧急服务|emergency services/);
      expect(notice(fault)).not.toMatch(/fault|blocked|budget|拦截/);
    }
  }
});

test('408.5 · 只有开发模式说明是被拦截，用户看到的提示仍带求助信息', () => {
  for (const [language, cause] of [
    ['zh-CN', '外部安全检查服务拦截了这条内容（fault:blocked）'],
    ['en', 'the external safety check refused this content (fault:blocked)']
  ] as const) {
    const shown = faultNotice('US', language);
    expect(shown).toContain('988');
    expect(shown).not.toContain('fault');
    expect(faultNotice('US', language, { fault: 'blocked', timeoutMs: 8000 })).toContain(cause);
  }
});
