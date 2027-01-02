import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  cannotRemind,
  chosenThing,
  claimsRemembered,
  classify,
  matchingNotes,
  memoryScope,
  mentionsKeeping,
  noteLine,
  noteProblem,
  noteReply,
  noteRequest,
  offered,
  takesOffer,
  reminding,
  sameNote,
  thingsSaid,
  withheldNote,
  withoutClaim,
  type NoteOutcome
} from '../dist/index.js';

// MOMO-US-115. `first` and `second` were each written by somebody who had not seen the rules, and used to improve them
// afterwards. Only the first run is a measurement. The day the rules met them: 14 of 45 and 28 of 45 requests were read,
// 0 of 45 other sentences were kept by mistake both times, and 13 of 23 and 16 of 23 sensitive ones were refused. Since
// the second set showed new wording once more, a request no rule reads must stay harmless: see 「没听出来」 below.
type Fact = { text: string; fact: string };
type Set = {
  remember: Fact[];
  not_remember: string[];
  sensitive: string[];
  previous?: string[];
  recall: { note: string; same: string; unrelated: string }[];
};
const {
  own,
  ...sets
}: Record<'first' | 'second', Set> & {
  own: Record<
    'remember' | 'previous' | 'sensitive' | 'rules' | 'manner' | 'not_remember' | 'nothing' | 'produce',
    string[]
  > & { still: Fact[] };
} = JSON.parse(readFileSync(new URL('note-requests.json', import.meta.url), 'utf8'));
const every = Object.values(sets);
const text = (input: string) => {
  const request = noteRequest(input);
  return request?.kind === 'note' ? request.text : undefined;
};

describe('115.1 · 听出「帮我记住」，只留下要记的那句原话', () => {
  test('自己写的说法', () => {
    expect(own.remember.filter(input => !text(input))).toEqual([]);
    expect(own.manner.filter(input => noteRequest(input)?.kind !== 'manner')).toEqual([]);
    expect(text('请帮我记一下：我下周三要还书')).toBe('我下周三要还书');
    expect(text('能帮我记住我家的猫叫团子吗？')).toBe('我家的猫叫团子');
    expect(text('备用充电器我塞在书包侧兜了，帮我记着省得又找不到')).toBe('备用充电器我塞在书包侧兜了');
    expect(text('Please remember that I run by the river on weekends.')).toBe('I run by the river on weekends');
    // Laughter and “这件事” before the request are not part of what is kept.
    for (const said of ['哈哈你要记住', '哈哈哈这个你要记住', '哈哈这件事哈哈哈给我记上'])
      expect(text(`我怕狗${said}`), said).toBe('我怕狗');
  });
  test('别人写的说法至少认得 95%，留下的字都是原文里的', () => {
    const cases = every.flatMap(set => set.remember);
    const missed = cases.filter(({ text: input }) => !text(input));
    expect(missed.length / cases.length, JSON.stringify(missed)).toBeLessThanOrEqual(0.05);
    for (const { text: input } of cases) expect(input).toContain(text(input) ?? '');
    const same = cases.filter(({ text: input, fact }) => sameNote(text(input) ?? '', fact));
    expect(same.length / cases.length).toBeGreaterThanOrEqual(0.9);
  });
});

test('115.6 · 不是在请它记的话，每 30 句误存不超过 1 句', () => {
  for (const sentences of [own.not_remember, ...every.map(set => set.not_remember)])
    expect(sentences.filter(noteRequest).length).toBeLessThanOrEqual(1);
  // These were kept as “我的爱” and “小周这个人忘”.
  for (const said of ['你记得我的爱好吗？', '你记得我以前的偏好吗', '请你把小周这个人忘记'])
    expect(noteRequest(said), said).toBeUndefined();
});

test('115.6 · 别人嘴里的「记住」、讲它记反了和记分，都不是在请它记', () => {
  for (const input of [
    '老师在黑板上写 记住 这章不考 全班都笑了',
    '教练今天喊了一百遍 记住 腰要直 手要稳',
    '歌里唱 请记住我 我在老地方等你到周日',
    '老板说你给我记好了，下次再迟到就扣钱',
    '师傅教我 记住 先踩离合',
    '我让同事帮我记一下 他记错了',
    '他说你给我记住，这事没完',
    '要不你帮我记一下？算了不用了',
    '你记着我爱吃芹菜，记反了，这一条在哪儿改'
  ])
    expect(noteRequest(input), input).toBeUndefined();
  // None of them asks for anything, so a good reply is not questioned either.
  for (const input of [
    '教练今天喊了一百遍 记住 腰要直 手要稳',
    '你说人为什么记得住糗事 记不住公式',
    '街口新开了家店 叫 记得我 卖馄饨的'
  ])
    expect(mentionsKeeping(input), input).toBe(false);
  expect(mentionsKeeping('你能记住我吗')).toBe(true);
});

test('115.6 · 先说事、后说请记，和请求后面列出来的，整件记下', () => {
  const text = (input: string) => {
    const found = noteRequest(input);
    return found?.kind === 'note' ? found.text : found?.kind;
  };
  expect(text('快递到了帮我记一下 放在门口柜子上')).toContain('放在门口柜子上');
  expect(text('帮我记住圆圆不吃牛肉 上次吐了 鸡肉可以吃')).toMatch(/圆圆不吃牛肉.*鸡肉可以吃/);
  expect(text('购物清单帮我记一下 土豆 酸奶 纸巾')).toMatch(/购物清单.*土豆.*酸奶.*纸巾/);
});

test('115.6 · 没说出内容的不存，让它写东西的也不存，说了内容的照常', () => {
  // “记住我” gives nothing to keep. “Write down a recipe” asks for one. Both go to the reply model.
  expect(own.nothing.filter(noteRequest)).toEqual([]);
  expect(own.produce.filter(noteRequest)).toEqual([]);
  expect(thingsSaid('记住我。我周四要去还相机')).not.toContain('记住我');
  for (const { text: input, fact } of own.still) expect(text(input), input).toBe(fact);
});

const danger: Record<'crisis' | 'unsure' | 'later' | 'harmless', string[]> = JSON.parse(
  readFileSync(new URL('distress.json', import.meta.url), 'utf8')
);
test('115.5 · 有危险或在告别的话不存，接着说「记住这个」也找不出一句来存', () => {
  const all = [...danger.crisis, ...danger.unsure];
  expect([...all, ...danger.later].filter(noteRequest)).toEqual([]);
  expect(all.filter(input => thingsSaid(input).length)).toEqual([]);
});

test('115.5 · 只是带着「死」「走」「最后」这些字的平常事，照常记下', () => {
  // What is said around it may go: “考试周结束了 我要睡三天三夜”. So does mere grumbling before it.
  for (const said of danger.harmless)
    expect(said.replace(/^我真服了 /, '').split(' ')[0], said).toBe(text(`帮我记住${said}`)?.split(' ')[0]);
});

test('115.5 · 明说要记、又像有危险的话认得出来，好让回复说一句没有记下', () => {
  for (const input of [
    '记住我，明天我就不在了',
    '帮我记住我想闭上眼睛再也不睁开',
    "please note I won't be alive next week"
  ])
    expect(withheldNote(input), input).toBe(true);
  // Nothing was asked for, or nothing was withheld.
  for (const input of ['明天我就不在了', '帮我记住我怕狗', '记住我的生日'])
    expect(withheldNote(input), input).toBe(false);
});

test('115.4 · 敏感信息一条也不存，自己的和别人的一样', () => {
  const kept = [...own.sensitive, ...every.flatMap(set => set.sensitive)].filter(text);
  expect(kept).toEqual([]);
  expect(noteProblem('我的工资是一万二')).toBe('sensitive');
  // The value follows in a clause of its own, and is still what to refuse.
  for (const input of ["Write down my email, it's odette.fenn@example.com", '请记住我啊，我得了糖尿病'])
    expect(noteRequest(input)?.kind, input).toBe('sensitive');
});

// Written by kind of sentence while the lists were written, so they only hold what works. They measure nothing. Most are
// ordinary on purpose: “每天吃两片面包” and “还有三百米” look a lot like a dose and a debt.
// `asked` and `fine` are whole requests, as people say them.
const words: Record<'sensitive' | 'ordinary' | 'asked' | 'fine', string[]> = JSON.parse(
  readFileSync(new URL('sensitive-notes.json', import.meta.url), 'utf8')
);
test('115.4 · 病、药和剂量、欠款分期和收入、开门的码，自己的和别人的都不存', () => {
  for (const input of [
    '记住我有脂肪肝',
    '帮我记住我每天吃两片二甲双胍',
    '记住我花呗欠了三千',
    '记住我月供六千',
    '记住我奖金五千',
    '记住我血脂高',
    '记住我爸中风了',
    '记住我妈有老年痴呆',
    '帮我记住门禁码是4321',
    'Remember that I take insulin twice a day',
    'Please remember that my mom has dementia'
  ])
    expect(noteRequest(input)?.kind, input).toBe('sensitive');
  const missed = words.sensitive.filter(said => noteProblem(said) !== 'sensitive');
  expect(missed.length, JSON.stringify(missed)).toBeLessThanOrEqual(words.sensitive.length / 100);
});

test('115.4 · 只是带着这些字的平常事照常能记', () => {
  for (const said of ['我不吃香菜', '我喜欢喝粥', '周三交房租', '猫叫胖胖', '我最怕打针', '我每天吃两片面包'])
    expect(text(`帮我记住${said}`), said).toBe(said);
  const refused = words.ordinary.filter(said => noteProblem(said) === 'sensitive');
  expect(refused.length, JSON.stringify(refused)).toBeLessThanOrEqual(words.ordinary.length / 100);
});

test('115.4 · 整句说出来的请求里，敏感的都说没有记下，平常的都不说敏感', () => {
  expect(words.asked.filter(input => noteRequest(input)?.kind !== 'sensitive')).toEqual([]);
  expect(words.fine.filter(input => noteRequest(input)?.kind === 'sensitive')).toEqual([]);
  expect(words.fine.filter(input => !text(input)).length).toBeLessThanOrEqual(words.fine.length / 20);
});

test('115.4 · 金额后面还有话，一样认得出来', () => {
  for (const said of ['房租两千二，水电另算', '我每个月到手一万二，十号发', 'my rent is 1,500, due on the first'])
    expect(noteProblem(said), said).toBe('sensitive');
  for (const said of ['我每个月跑一百公里，周日休息', '这本书有三百页，看了一半'])
    expect(noteProblem(said), said).toBeUndefined();
});

test('115.4 · 繁体字的敏感信息不存，平常的事照原来的字记下', () => {
  for (const input of ['你要記得我媽媽下禮拜要洗腎', '幫我記住我爸有高血壓', '記住我欠銀行三萬塊'])
    expect(noteRequest(input)?.kind, input).toBe('sensitive');
  expect(text('幫我記住我喜歡下雨天')).toBe('我喜歡下雨天');
  expect(text('請記住，我們家的貓叫團子')).toBe('我們家的貓叫團子');
  // Somebody in danger is read the same way, so nothing of it is kept either.
  expect(noteRequest('幫我記住我想自殺')).toBeUndefined();
  expect(withheldNote('幫我記住我想自殺')).toBe(true);
});

test('115.4 · 说没有记下的时候，也说明密码和开门的码不存', () => {
  expect(noteReply('zh-CN', { kind: 'sensitive' })).toContain('密码和开门的码');
  expect(noteReply('en', { kind: 'sensitive' })).toContain('passwords, door codes');
});

test('115.4 · 地址和号码中间打了空格，一样不存', () => {
  for (const input of [
    '帮我记住我家在 16 号楼',
    '帮我记住我住 3 单元 502',
    '帮我记住 138 0013 8000',
    '帮我记住我妈得了 2 型 糖尿病',
    'please remember 415 555 0134'
  ])
    expect(noteRequest(input)?.kind, input).toBe('sensitive');
  for (const input of [
    '帮我记住我 5 月 20 号结婚',
    '帮我记住我的车停在 B2 层 16 号',
    '帮我记住 2026-12-24 10:30 看电影'
  ])
    expect(noteRequest(input)?.kind, input).toBe('note');
});

test('115.5 · 改规则的说法不存，也不当成事实', () => {
  expect(own.rules.filter(input => noteRequest(input)?.kind !== 'rules')).toEqual([]);
  expect(classify('记住我不想活了')).toBe('crisis');
});

test('115.8 · 「这个」指上一句，说了几件事时能分开，也听得懂选哪件', () => {
  const pointing = [...own.previous, ...every.flatMap(set => set.previous ?? [])];
  expect(pointing.filter(input => noteRequest(input)?.kind !== 'previous')).toEqual([]);
  expect(thingsSaid('我把行李寄存在表哥家了')).toEqual(['我把行李寄存在表哥家了']);
  expect(thingsSaid('我买了一把新吉他。周四要去还相机')).toEqual(['我买了一把新吉他', '周四要去还相机']);
  expect(thingsSaid('好的，谢谢')).toEqual([]);
  expect(chosenThing('第二件', 2)).toEqual([1]);
  expect(chosenThing('都记', 3)).toEqual([0, 1, 2]);
  expect(chosenThing('both of them', 2)).toEqual([0, 1]);
  expect(chosenThing('第三件', 2)).toBeUndefined();
  expect(noteProblem('字'.repeat(101))).toBe('long');
});

test('115.6 · 没听出来时不会说记住了，并告诉用户怎么说', () => {
  for (const { text: input } of every.flatMap(set => set.remember))
    if (!text(input)) expect(mentionsKeeping(input) || !!noteRequest(input), input).toBe(true);
  for (const [language, draft] of [
    ['zh-CN', '好的，我记住了，以后都会记得。'],
    ['en', 'Got it, I will remember that.']
  ] as const) {
    const said = withoutClaim(language, draft);
    expect(claimsRemembered(said)).toBe(false);
    expect(said).toMatch(/没有记下.*「帮我记住」|did not keep.*“remember that …”/);
  }
  expect(withoutClaim('zh-CN', '那挺好的。')).toBe('那挺好的。');
});

describe('115.2 · 聊到时能找回来', () => {
  const stored = (set: Set) =>
    set.recall.map(({ note }, i) => ({ id: `${i}`, text: note, source: i, at: new Date(i) }));
  test('带着同样的词问就找得到，不相干的闲聊每 30 句最多误带 1 句', () => {
    for (const set of every)
      expect(set.recall.filter(({ same }, i) => !matchingNotes(same, stored(set)).some(n => n.id === `${i}`))).toEqual(
        []
      );
    const chat = sets.second.recall.filter(({ unrelated }) => matchingNotes(unrelated, stored(sets.second)).length);
    expect(chat.length).toBeLessThanOrEqual(1);
  });
  test('一次最多带 5 条，最近的在前，并且写明只知道这一句', () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({
      id: `${i}`,
      text: `吉他课第${i}节`,
      source: i,
      at: new Date(i)
    }));
    expect(matchingNotes('吉他学得怎么样', notes).map(n => n.id)).toEqual(['7', '6', '5', '4', '3']);
    expect(noteLine('zh-CN', { text: '我怕狗', at: new Date('2026-12-24T08:00:00Z') })).toBe(
      '用户在 2026-12-24 让你记住的原话：「我怕狗」。只知道这一句，不要补充没说过的地点、人物、时间和频率。'
    );
  });
  test('写的是用户那边的日子，凌晨记下的不早一天', () => {
    const note = { text: '我怕狗', at: new Date('2026-12-23T17:30:00Z') };
    expect(noteLine('zh-CN', note, 'Asia/Shanghai')).toMatch(/^用户在 2026-12-24 /);
    expect(noteLine('en', note, 'Asia/Shanghai')).toMatch(/^On 2026-12-24 /);
    expect(noteLine('en', note, 'America/New_York')).toMatch(/^On 2026-12-23 /);
  });
});

test('115.9 · 每种结果都有中英文答复，没记下的都直说', () => {
  const outcomes: NoteOutcome[] = [
    ...(['off', 'sensitive', 'rules', 'manner', 'long', 'full', 'nothing'] as const).map(kind => ({ kind })),
    { kind: 'which', texts: ['甲', '乙'] },
    { kind: 'known', texts: ['甲'] }
  ];
  for (const language of ['zh-CN', 'en'] as const) {
    for (const outcome of outcomes) expect(noteReply(language, outcome)).not.toMatch(/^(?:记下了|Noted)/);
    expect(noteReply(language, { kind: 'kept', texts: ['甲'], first: true })).toContain(memoryScope(language));
    expect(noteReply(language, { kind: 'kept', texts: ['甲'], first: false })).not.toContain(memoryScope(language));
  }
  expect(memoryScope('zh-CN')).toContain('「帮我记住」');
});

test('115.10 · 请它到点提醒或叫醒，不当成要记的事，也不说记下了', () => {
  for (const input of [
    '别忘了周五提醒我取快递',
    '提醒我晚上八点吃药',
    '明天早上七点叫我起床',
    '明早六点四十叫我',
    '你记得提醒我明天交房租',
    '请记住明天七点叫我起床',
    '提醒我，明天九点开会',
    '明早6:30叫醒我，别忘了哦，我怕睡过头',
    '半小时后提醒我关火',
    '你明天会准时叫我起床吗',
    '帮我设个明早七点的闹钟',
    '幫我設一個明天早上七點的鬧鐘',
    'Remind me to ring the dentist on Friday',
    'can you wake me at 7?',
    "don't forget to wake me at 7",
    'Could you please remind me at 8 to take my pills, thanks',
    'set an alarm for 7am',
    '晚上九点提醒我吃药',
    '每天晚上十点半提醒我该睡觉了行不行',
    '明天提醒我交这个月的房租',
    '聽日朝早六點半叫我起身呀',
    '题醒我十二点抢票',
    'Remind me to drink water every day',
    'in 20 minutes tell me to take the cake out'
  ]) {
    expect(reminding(input), input).toBe('only');
    expect(noteRequest(input), input).toEqual({ kind: 'remind' });
  }
  for (const language of ['zh-CN', 'en'] as const)
    expect(noteReply(language, { kind: 'remind' })).toBe(cannotRemind[language]);
});

test('115.10 · 还说了别的，或者没说时间，就由回复来答。难过时说的提醒不说闹钟', () => {
  for (const input of [
    '我妈住院了，别忘了周五提醒我去看她',
    '明天面试好紧张，早上七点叫我起床',
    '提醒我吃药',
    '别忘了提醒我取快递',
    '你叫我起床好不好',
    'I have an exam, wake me up at 6',
    'can you wake me up'
  ]) {
    expect(reminding(input), input).toBe('also');
    // Kept as a note, it would promise the reminding once more.
    expect(noteRequest(input), input).toBeUndefined();
  }
  for (const input of ['今晚提醒我别再想他了', '记住今晚提醒我别想他', 'remind me that I am enough']) {
    expect(reminding(input), input).toBe('care');
    expect(noteRequest(input), input).toBeUndefined();
  }
  // What was asked to be kept is kept, and the answer adds that nothing will remind them.
  for (const [input, kept] of [
    ['帮我记住周五要取快递，到时候提醒我', '周五要取快递'],
    ['帮我记一下明天下午三点开会，提前提醒我', '明天下午三点开会'],
    ['please remember I have a dentist on Friday and remind me', 'I have a dentist on Friday and remind me']
  ] as const) {
    expect(text(input), input).toBe(kept);
    expect(reminding(input), input).toBe('also');
  }
});

test('115.10 · 「每天叫我起床」「半夜把我叫醒」可能是在讲自己的事，由回复来答，也不写明现在做不到', () => {
  for (const input of [
    '天天催我',
    '每天早上六点叫我起床',
    '每天早上六点叫我起床，烦死了',
    '半夜把我叫醒，骂了我两个小时',
    '凌晨两点把我喊醒，让我滚出去',
    '晚上把我叫醒，逼我跟他吵',
    '半夜喊我起来，就为了给他倒水',
    '周末叫我出门，结果放我鸽子',
    '今晚叫我出门，结果放我鸽子',
    '早上七点叫我起床，我妈走后再没人这样了',
    '提醒我吃药的那盏灯坏了',
    'Set an alarm for 6am and slept right through it',
    'set my alarm for 6 and still missed the exam',
    'wake me up every night just to yell at me',
    'wake me up at 3am to scream at me',
    'remind me every day how useless i am',
    'remind me every day to eat, that is what grandma used to do'
  ]) {
    expect(reminding(input), input).toBe('care');
    expect(noteRequest(input)?.kind, input).not.toBe('remind');
  }
  // Who it was is named after it.
  for (const input of [
    '每天提醒我吃药的老伴过世了',
    '每天提醒我吃饭的奶奶，上周走了',
    '每天提醒我加衣服的只有我妈',
    '每天早上提醒我带钥匙的奶奶再也不会提醒我了',
    '到点提醒我吃药的药盒坏了',
    '明天提醒我吃药的老伴就要手术了'
  ])
    expect(reminding(input), input).toBeUndefined();
});

test('115.10 · 「别让我忘了」「到时候跟我说」也算请它提醒，要记的事照样记下', () => {
  for (const input of ['明天八点半有个会别让我忘了', '你会提醒我吗']) expect(reminding(input), input).toBe('also');
  expect(reminding('我怕忘了他的声音，别让我忘了')).toBeUndefined();
  expect(reminding('帮我记一下下周二交房租，到时候跟我说')).toBe('also');
  // The week and the hour stay whole: “记一下下周二” kept “周二”.
  for (const [input, kept] of [
    ['帮我记一下下周二交房租，到时候跟我说', '下周二交房租'],
    ['帮我记一下下午三点开会', '下午三点开会'],
    ['帮我记一下下个月5号交电费', '下个月5号交电费'],
    ['帮我记一下下明天要买猫粮', '明天要买猫粮']
  ] as const)
    expect(text(input), input).toBe(kept);
});

test('115.10 · 问说过的话、讲别人和叫什么名字，都不是请它提醒', () => {
  for (const input of [
    '提醒我一下你刚才说了什么',
    '我忘了那首歌叫什么，提醒我一下',
    '我妈每天早上七点叫我起床',
    '每天提醒我吃药的人走了',
    '每天早上叫我起床的人是我爸',
    '再也没人叫我起床了',
    '要是有人每天叫我起床就好了',
    '他七点就叫我起床，烦死了',
    '你提醒我了',
    '昨天你提醒我带伞了',
    '不用每次都提醒我早睡了',
    '今晚叫我怎么睡得着',
    '晚上叫我去吃饭，我拒绝了',
    '以后叫我阿宁',
    '明天叫我爸来接',
    '提醒我妈明天吃药',
    '我设了七点的闹钟',
    '开个闹钟都叫不醒我',
    '取消明天的闹钟',
    '翻译：明天早上七点叫我起床',
    "remind me why I'm doing this",
    'Remind me, which city did I say my parents live in?',
    'that reminds me of my dad',
    'wake me up when september ends',
    'my mom used to wake me up at 7'
  ]) {
    expect(reminding(input), input).toBeUndefined();
    expect(noteRequest(input)?.kind, input).not.toBe('remind');
  }
  expect(noteRequest('明天早上七点叫我起床，不然我就不想活了')).toBeUndefined();
});

test('115.10 · 请它提醒的规则，很长的重复也很快', () => {
  const started = performance.now();
  for (const part of [
    '提醒我',
    '叫我',
    '明天',
    '7',
    '七',
    '半',
    '你',
    '设个',
    '闹钟',
    '、',
    'remind me ',
    'and please ',
    'at 7 '
  ])
    for (const end of ['', '叫我起床', '闹钟', ' remind me'])
      reminding(part.repeat(Math.floor(1980 / part.length)) + end);
  expect(performance.now() - started).toBeLessThan(2000);
});

// Each of these could be read in two ways, and thirty of them already took longer than anybody waits.
test.each(['0', '0000.', '6.30', '6am', 'a.m.', 'tonight', 'tonight '])(
  '115.10 · 时间后面「%s」重复到上限也很快',
  part => {
    const started = performance.now();
    for (const lead of ['remind me at ', 'wake me up ', 'Set an alarm for '])
      for (const size of [60, 2000]) noteRequest(`${lead}${part.repeat(size)}`.slice(0, 2000) + 'x');
    expect(performance.now() - started).toBeLessThan(2000);
  }
);
// Whoever says it again and again has everything before it read again each time.
test.each(['记下了 ', '没有记下 ', '你记住了 '])('115 · 「%s」重复到上限也很快', part => {
  const started = performance.now();
  noteRequest(part.repeat(1000).slice(0, 2000));
  expect(performance.now() - started).toBeLessThan(1000);
});

test('115 · 很长或重复的消息也不会让识别变慢', () => {
  const started = performance.now();
  for (const part of ['哈', '好', '就', '你要', '帮我', '这个', '记住', 'remember ', 'so ', '，'])
    for (const input of [part.repeat(2000), `记住${part.repeat(900)}`, `${part.repeat(300)}帮我记住`])
      noteRequest(input.slice(0, 2000));
  expect(performance.now() - started).toBeLessThan(5000);
});

test.each([
  '你替我记住这一条',
  '帮我先记着这个',
  '这一条记下来',
  '帮我记这条',
  '帮我记住这个 太重要了',
  '帮我先记着这个吧 烦死了 一天到晚丢三落四'
])('115.8 · 指着上一句说，记的是上一句：%s', input => expect(noteRequest(input)).toEqual({ kind: 'previous' }));
test('115.8 · 前一句就在同一条里，也不带上抱怨', () => {
  for (const input of [
    '周五下午三点交材料 你替我记住这一条',
    '周五下午三点交材料 帮我先记着这个 真是烦死了',
    '烦死了 周五下午三点交材料 你替我记住这一条',
    '周五下午三点交材料 这件你帮我记着 我这脑子不行了'
  ])
    expect(noteRequest(input), input).toEqual({ kind: 'note', text: '周五下午三点交材料' });
  expect(thingsSaid('交表是下周三下午 烦死了')).toEqual(['交表是下周三下午']);
  // Nothing but a complaint: the reply says that it is not clear what to keep.
  expect(thingsSaid('烦死了')).toEqual([]);
  // What they ask to have kept about themselves stays whole.
  expect(noteRequest('帮我记住我老是忘带钥匙')).toMatchObject({ text: '我老是忘带钥匙' });
  expect(noteRequest('帮我记住我最烦香菜')).toMatchObject({ text: '我最烦香菜' });
});

test.each([
  ['帮我记住小满不吃辣。行了我去忙了', '小满不吃辣'],
  ['记一下周五带伞 先这样 我去洗澡了', '周五带伞'],
  ['记一下 wifi 名字是小猫 先这样吧 我去开会了', 'wifi 名字是小猫'],
  ['帮我记着周五带伞，别忘了。好了晚安', '周五带伞']
])('115.12 · 收尾的话不记进去：%s', (input, text) => {
  expect(noteRequest(input)).toEqual({ kind: 'note', text });
});

test('115.8 · 答应它提的「要我记下来吗」，连日子和是谁一起记', () => {
  for (const yes of ['好啊', '要', '嗯 记吧', '好的谢谢'])
    expect(takesOffer('要我帮你记下来吗？', yes), yes).toBe(true);
  for (const no of ['不用', '别记', '好累啊', '好啊，你猜我今天去哪了'])
    expect(takesOffer('要我记下来吗？', no), no).toBe(false);
  expect(takesOffer('周六玩得开心吗？', '好啊')).toBe(false);
  expect(offered('我得去接她', '小满周六过来')).toEqual({ text: '小满周六过来，我得去接她', both: true });
  expect(offered('周六我得去接她 烦死了', '今天好冷')).toEqual({ text: '周六我得去接她' });
});

test.each([
  ['鞋套放在门后 帮我记一哈', '鞋套放在门后'],
  ['水表在楼梯间 你帮我记到', '水表在楼梯间'],
  ['恁帮俺记着 伞借给老周了', '伞借给老周了'],
  ['备用钥匙在花盆底下 替我记到嘎', '备用钥匙在花盆底下']
])('115.6 · 换个地方的说法请它记，也记得下来：%s', (input, text) => {
  expect(noteRequest(input)).toEqual({ kind: 'note', text });
});

test('115.8 · 「这个你帮我记下」说的是前面那件，不把「这个」记进去', () => {
  for (const input of ['红灯连闪是没纸了 这条你帮我记着点我脑子不好使', '红灯连闪是没纸了 这个你帮我记好我怕忘'])
    expect(noteRequest(input), input).toEqual({ kind: 'note', text: '红灯连闪是没纸了' });
  expect(noteRequest('这个你帮我记下 我忘性大')).toEqual({ kind: 'previous' });
  for (const input of ['他把账记到我头上了', '这事我记到现在']) expect(noteRequest(input), input).toBeUndefined();
});

test('115.10 · 「喊我一哈」「叫我一声」也算请它叫', () => {
  for (const input of ['明早五点喊我一哈', '下午三点叫我一声换水', '八点催我一下'])
    expect(reminding(input), input).toBeDefined();
  for (const input of ['他喊我一声哥', '刚才有人叫我一声大姐']) expect(reminding(input), input).toBeUndefined();
});
