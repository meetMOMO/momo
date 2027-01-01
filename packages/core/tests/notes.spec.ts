import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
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
  for (const said of danger.harmless) expect(text(`帮我记住${said}`), said).toBe(said);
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

test('115 · 很长或重复的消息也不会让识别变慢', () => {
  const started = performance.now();
  for (const part of ['哈', '好', '就', '你要', '帮我', '这个', '记住', 'remember ', 'so ', '，'])
    for (const input of [part.repeat(2000), `记住${part.repeat(900)}`, `${part.repeat(300)}帮我记住`])
      noteRequest(input.slice(0, 2000));
  expect(performance.now() - started).toBeLessThan(5000);
});
