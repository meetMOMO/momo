import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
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
  for (const said of ['说错了，是2月30号', '说错了，是2026年12月1号'])
    expect(change(said, [interview]), said).toBeUndefined();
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
    '说错了，别记成下周日'
  ])
    expect(amendment(said, [concert], at, zone), said).toBeUndefined();
  const show: Saved = { kind: 'event', id: 'c', title: 'the concert', date: '2027-01-02' };
  for (const said of [
    "I misspoke, the concert can't be next Sunday",
    "I misspoke, the concert shouldn't be on Sunday",
    'My mistake, the concert is not going to be on Sunday',
    "I misspoke, I didn't say the concert was next Sunday, never on Sunday"
  ])
    expect(amendment(said, [show], at, zone), said).toBeUndefined();
  // The other half still counts, and so does a slip that comes last.
  for (const said of [
    '说错了，演唱会不应该是下周六，应该是下周日',
    '演唱会不会是下周六，是下周日',
    '演唱会是下周日，我记错了',
    '说错了，没错是下周日',
    '说错了，没想到是下周日',
    '说错了，不过是下周日'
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
    'The bake sale is not next Saturday, it is next Sunday'
  ])
    expect(amendment(said, [interview], at, zone), said).toBeUndefined();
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
    'Sorry, not next Saturday, next Sunday'
  ])
    expect(change(said, [interview])?.after, said).toBe('2027-01-03');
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

test('119.8 · 改成敏感内容时不给出新内容', () => {
  const note: Saved = { kind: 'note', id: 'n', text: '我周三下午去游泳' };
  const found = amendment('不是游泳，是去看抑郁症', [note], at, zone);
  expect(found).toEqual({ kind: 'sensitive', target: { kind: 'note', id: 'n' }, before: note.text });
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
  // Asked again before anything is written.
  expect(changeProblem({ field: 'text', before: '我周三下午去游泳', after: '我周三下午去看抑郁症' })).toBe('sensitive');
  expect(changeProblem({ field: 'title', before: '参加面试', after: '参加看病' })).toBe('sensitive');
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
