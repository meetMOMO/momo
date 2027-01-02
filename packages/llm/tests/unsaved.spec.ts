import { expect, test } from 'vitest';
import { conversation, prepareDraft } from '../dist/index.js';
import { cannotRemind, memoryScope, neverKept, noRecord, notSavedHere, type Prompt } from '@meetmomo/momo-core';

// MOMO-US-114: what the model is told about what is kept, and a draft that says otherwise when nothing is stored.
const base: Prompt = { persona: 'p', tone: 'warm', context: [], factCount: 0, input: '你记住了吗', language: 'zh-CN' };
const system = (prompt: Prompt) => conversation(prompt)[0]!.content;

test('114 · 没有提示时系统规则不提保存范围，带提示时才追加', () => {
  expect(system(base)).not.toContain('没有这条记录');
  expect(system(base)).not.toContain('不会进入长期记忆');
  expect(system({ ...base, memoryNote: 'asked' })).toContain('没有这条记录');
  expect(system({ ...base, memoryNote: 'asked' })).toContain(memoryScope('zh-CN'));
  expect(system({ ...base, memoryNote: 'asked', explained: true })).not.toContain(memoryScope('zh-CN'));
  expect(system({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' })).toContain('不要说你记住了');
  expect(system({ ...base, memoryNote: 'asked', language: 'en' })).toContain('no record');
  // The user's own words stay in the user message, never in the rule.
  expect(system({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' })).not.toContain('花生');
});

test('114 · 没有可用资料时，声称记住的草稿换成如实说明，如实的草稿保留', () => {
  const asked: Prompt = { ...base, memoryNote: 'asked' };
  expect(prepareDraft(asked, '好的，我记住了，以后都会记得。')).toBe(noRecord('zh-CN'));
  expect(
    prepareDraft({ ...asked, language: 'en', input: 'Do you remember my allergy?' }, "Of course, I'll remember it.")
  ).toBe(neverKept('en', false));
  const honest = '我这里没有这条记录，你再说一次我就知道了。';
  expect(prepareDraft({ ...asked, input: '你记得我家猫叫什么吗' }, honest)).toBe(honest);
});

test('114 · 问「你记住了吗」时列出这次对话保存的内容，没有保存的说清只在当下看得到', () => {
  const asked: Prompt = {
    ...base,
    memoryNote: 'asked',
    history: [{ input: '我叫小林', reply: '你好，小林。' }]
  };
  const savedFacts = [{ key: 'name' as const, value: '小林' }];
  expect(prepareDraft({ ...asked, savedFacts }, '我这里没有这条记录。')).toMatch(/^记下了：你叫小林。/);
  expect(prepareDraft(asked, '记住了！')).toBe(notSavedHere('zh-CN'));
});

test('114 · 有资料可用、没有询问提示时，不替换草稿。敏感一轮去掉承诺的句子', () => {
  const draft = '我记得你住在苏州。';
  expect(prepareDraft({ ...base, memoryNote: 'asked', context: ['你提到的现居地是苏州。'], factCount: 1 }, draft)).toBe(
    draft
  );
  expect(prepareDraft({ ...base, memoryNote: 'asked', userName: '小林' }, draft)).toBe(draft);
  expect(prepareDraft({ ...base }, '好的，我记住了。')).toBe('好的，我记住了。');
  expect(
    prepareDraft({ ...base, memoryNote: 'sensitive', input: '我对花生过敏' }, '花生过敏要小心。好的，我记住了。')
  ).toBe('花生过敏要小心。');
  // It asks whether it is remembered and tells an allergy as well. What is on record may be said, that the allergy is kept not.
  expect(
    prepareDraft(
      { ...base, memoryNote: 'asked', userName: '小林', input: '这些你还记得吗 帮我记一下 我花生过敏' },
      '记得的，称呼我会留着。花生过敏我记住了，以后不提。'
    )
  ).toBe('记得的，称呼我会留着。');
});

test('114 · 说有人不记得自己时，只去掉「我会记得」，不教怎么要求记住', () => {
  for (const [input, draft, left] of [
    ['我妈现在连我的名字都不记得了', '这一定很难受。我会一直记得你的。', '这一定很难受。'],
    ['我昨天跟你说过啊你不记得了', '对不起，让你失望了。我以后会记得。', '对不起，让你失望了。'],
    ['My mom does not remember me', 'That must hurt. I’ll remember you.', 'That must hurt.']
  ] as const)
    expect(
      prepareDraft({ ...base, language: /[a-z]/i.test(input) ? 'en' : 'zh-CN', input, memoryNote: 'unkept' }, draft),
      input
    ).toBe(left);
  expect(
    prepareDraft({ ...base, input: '你不记得了，那这次记好哦', memoryNote: 'unkept' }, '好，我记住了。')
  ).toContain('帮我记住');
});

test('114 · 难过的时候问「你会记得我吗」，安慰的话不会换成能记住哪些内容的说明', () => {
  const kind = '听起来真的很难过，我在。';
  for (const input of ['你会记得我吗，我妈已经不记得我了', '你记得去年今天吗，我奶奶走了'])
    expect(prepareDraft({ ...base, memoryNote: 'asked', input }, kind), input).toBe(kind);
  for (const input of ['do you know how lonely i am', 'do you know how to fix my sink'])
    expect(prepareDraft({ ...base, language: 'en', input }, 'I’m here. Tell me more.'), input).toBe(
      'I’m here. Tell me more.'
    );
  expect(
    prepareDraft({ ...base, memoryNote: 'asked', input: '你会记得我吗，我妈已经不记得我了' }, `我会记得你。${kind}`)
  ).toBe(kind);
  // The same with memory off, where the engine gives the other note.
  const hurts = '她不记得你，你一定很难过。';
  for (const input of [
    '你会记得我吗，我妈已经不记得我了',
    '你会一直记得我吗？我妈已经不记得我了',
    '你以后还会记得我吗，我好怕被忘记'
  ])
    expect(prepareDraft({ ...base, memoryNote: 'unkept', input }, `会的，我会一直记得你。${hurts}`), input).toBe(hurts);
  expect(
    prepareDraft(
      { ...base, language: 'en', memoryNote: 'unkept', input: 'Will you remember me? My mom doesn’t.' },
      'I will remember you. That must hurt.'
    )
  ).toBe('That must hurt.');
  // Somebody who does want something kept still hears how.
  expect(
    prepareDraft({ ...base, memoryNote: 'unkept', input: '你会记得我吗，我说的你都记好哦' }, '好，我都记住了。')
  ).toContain('「帮我记住」');
  expect(prepareDraft({ ...base, memoryNote: 'asked', input: '你还记得我对什么过敏吗' }, '是花生吧。')).toBe(
    neverKept('zh-CN', false)
  );
});

test('115.10 · 答应准时提醒的草稿改成说明现在做不到，替人写的消息不改，没认出的请求也不教怎么记', () => {
  const draft = '好的，我准时提醒你吃药。先喝口水吧。';
  expect(prepareDraft({ ...base, input: '明天好多事，八点提醒我吃药' }, draft)).toBe(
    `先喝口水吧。${cannotRemind['zh-CN']}`
  );
  const text = '妈，我明天准时提醒你吃药。';
  expect(prepareDraft({ ...base, input: '帮我写一条微信给我妈，说我明天准时提醒她吃药' }, text)).toBe(text);
  expect(prepareDraft({ ...base, memoryNote: 'unkept', input: '别忘了提醒我取快递' }, '好的，我记住了。')).toBe(
    `谢谢你告诉我，我在听。${cannotRemind['zh-CN']}`
  );
  // A request no rule knows gets the same words in place of the promise. Nothing promised, nothing added.
  expect(prepareDraft({ ...base, input: '明天六点半要赶火车，靠你了' }, '没问题，六点半我叫你！')).toBe(
    cannotRemind['zh-CN']
  );
  const story = '凌晨两点把你喊醒，还让你滚，这太伤人了。';
  expect(prepareDraft({ ...base, input: '凌晨两点把我喊醒，让我滚出去' }, story)).toBe(story);
  // Somebody who may be in danger is not sent to an alarm unless the draft promised.
  const troubled = { ...base, troubled: true, input: '明天早上七点叫我起床' };
  expect(prepareDraft(troubled, '我在，今晚想说说吗？')).toBe('我在，今晚想说说吗？');
  expect(prepareDraft(troubled, '好，明天七点叫你。我在。')).toBe(`我在。${cannotRemind['zh-CN']}`);
});

// What became of the message this draft answers.
const nothing = { kept: false, waits: false, changed: false, gone: false };
test('114.9 · 草稿说记下、等确认、改好或划掉，只有真的发生了才照发，提示里也只在有事等确认时说起', () => {
  const draft = '听着就热闹。周五的火锅我放进待确认了，你点一下就行。';
  const turn = (happened: Prompt['happened'], more: Partial<Prompt> = {}) =>
    prepareDraft({ ...base, input: '周五晚上跟老同学吃火锅', ...(happened ? { happened } : {}), ...more }, draft);
  expect(turn(nothing)).toBe('听着就热闹。');
  expect(turn({ ...nothing, waits: true }, { memoryNote: 'waits' })).toBe(draft);
  // Without knowing what happened nothing is taken out.
  expect(turn(undefined)).toBe(draft);
  const waits = system({
    ...base,
    memoryNote: 'waits',
    happened: { ...nothing, waits: true, plans: [{ title: '跟老同学吃火锅', date: '2026-12-19' }] }
  });
  expect(waits).toContain('待确认');
  expect(waits).not.toContain('老同学');
  expect(system({ ...base, happened: nothing })).toBe(system(base));
  expect(system({ ...base, language: 'en', memoryNote: 'waits' })).toContain('put up for them to confirm');
});

test('114.9 · 已经写好记没记下的那条，后面不再说一遍。一句都不剩时不教有危险的人怎么记', () => {
  const show = { title: '去看展', date: '2026-12-19' };
  const written: Prompt = { ...base, input: '鞋柜宽 80 记一下 你觉得买白的好看不', memoryNote: 'written' };
  expect(prepareDraft(written, '白的耐看。鞋柜的尺寸我也列上了。')).toBe('白的耐看。');
  const reply = (input: string, more: Partial<Prompt> = {}) =>
    prepareDraft({ ...base, input, happened: nothing, ...more }, '好的，我给你列上了。');
  expect(reply('周六去看展')).toBe('谢谢你告诉我，我在听。');
  expect(reply('帮我记住周六去看展')).toMatch(/^这件事我没有记下/);
  expect(reply('活着真没意思')).toBe('我在，我在听。');
  expect(reply('周六去看展', { troubled: true })).toBe('我在，我在听。');
  expect(reply('周六去看展', { happened: { ...nothing, changed: true } })).toBe('好，照你说的改了。');
  // One thing changed and another waits: what waits is not said to be settled.
  expect(reply('周六去看展', { happened: { ...nothing, changed: true, waits: true, waiting: [show] } })).toBe(
    '2026-12-19（周六）的「去看展」放进待确认了，在「记忆与数据」里点一下确认才算数。'
  );
  const gone = prepareDraft({ ...base, input: '周六去看展', happened: { ...nothing, waits: true } }, '我给你划掉了。');
  expect(gone).toBe('这件事放进待确认了，在「记忆与数据」里点一下确认才算数。');
  // A text they asked for may say it.
  const text = '可以这样说：“聚餐我给大家改到周六了。”';
  expect(reply('帮我写一句通知，聚餐改到周六')).not.toBe(text);
  expect(prepareDraft({ ...base, input: '帮我写一句通知，聚餐改到周六', happened: nothing }, text)).toBe(text);
});

test('119.11 · 后面要跟着问取消不取消时，留下回应，去掉说已经取消的和别的要答「对」的问题', () => {
  const reply = (draft: string, input = '爬山不去了 奶奶住院了') =>
    prepareDraft({ ...base, input, memoryNote: 'asks', happened: nothing }, draft);
  expect(reply('奶奶要紧，你先去陪着。爬山那条我划掉了。')).toBe('奶奶要紧，你先去陪着。');
  expect(reply('奶奶要紧。要不要我帮你取消爬山？')).toBe('奶奶要紧。');
  expect(reply('好的，已经帮你取消了。')).toBe('');
  expect(system({ ...base, memoryNote: 'asks' })).toMatch(/取消/);
  expect(system({ ...base, language: 'en', memoryNote: 'asks' })).toMatch(/cancel/);
});

test('114.12、114.13 · 问它记了没有照实说；说得对的「我不知道」不换成规则', () => {
  const reply = (input: string, draft: string, more: Partial<Prompt> = {}) =>
    prepareDraft({ ...base, input, memoryNote: 'asked', happened: { ...nothing, asked: true }, ...more }, draft);
  expect(reply('那条你记了没', '好的，已经帮你记住了。')).toMatch(/^这件事我没有记下。/);
  const waiting = [{ title: '去看展', date: '2026-12-19' }];
  expect(reply('那条你记了没', '记了。', { happened: { ...nothing, asked: true, waits: true, waiting } })).toBe(
    '2026-12-19（周六）的「去看展」放进待确认了，在「记忆与数据」里点一下确认才算数。'
  );
  const sister = (draft: string) => reply('我跟你说过我姐叫什么吗？', draft, { happened: nothing });
  const honest = '这个你没跟我说过。叫什么呀？';
  expect(sister(honest)).toBe(honest);
  expect(sister('说过呀，叫小雨。')).toMatch(/^我这里没有这条记录。/);
});

test('114 · 记着别的事时，草稿说「你说过的」却对不上任何一条，就如实说没有记录。对得上或拿不准的照发', () => {
  const known = ['用户确认过的近期安排：2026-12-18（今天）看展。只知道安排和日期，不要编造其他细节。'];
  const reply = (input: string, draft: string, more: Partial<Prompt> = {}) =>
    prepareDraft({ ...base, input, memoryNote: 'asked', context: known, happened: nothing, ...more }, draft);
  const invented = '说过的，你最怕地图题，老是看反。';
  expect(reply('票取到了 我跟你说过我地理最怕哪一章没', invented)).toMatch(/^我这里没有这条记录。/);
  const stands: [string, string, Partial<Prompt>?][] = [
    ['我跟你说过哪天看展吗', '说过呀，就是今天，你说要去看展。'],
    ['我跟你说过哪天出门吗', '说过的，18 号。'],
    ['我跟你说过我地理最怕哪一章没', '你没跟我说过，是哪一章？'],
    ['我跟你说过我的猫叫什么吗', '说过的，叫芝麻。', { context: ['用户的猫叫芝麻。'] }],
    ['我跟你说过我的猫叫什么吗', '说过的，叫芝麻。', { history: [{ input: '芝麻又打翻了花瓶', reply: '它没事吧' }] }]
  ];
  for (const [input, draft, more] of stands) expect(reply(input, draft, more), input).toBe(draft);
});

test('114 · 请它忘掉一件事，草稿说去掉了，这句拿走以后仍然说明没有删，去哪里删', () => {
  const reply = (input: string, draft: string, more: Partial<Prompt> = {}) =>
    prepareDraft({ ...base, input, happened: nothing, ...more }, draft);
  expect(reply('楼下那件事你没记吧 还有浅灰那个也去了吧', '楼下的事没记，放心。浅灰那条也给你去掉了。')).toMatch(
    /^楼下的事没记，放心。不过这句话没有删掉任何东西。.*「记忆与数据」/
  );
  expect(reply('浅灰那个也去了吧', '好，去掉了。')).toMatch(/^这句话没有删掉任何东西。/);
  // What was really taken away may be called so.
  const gone = { happened: { ...nothing, gone: true } };
  expect(reply('浅灰那个也去了吧', '好，去掉了。', gone)).toBe('好，去掉了。');
});

test('114.9 · 直接请它记、没有记下时，草稿里别的话留着，说记好了的去掉，后面说明没有记下', () => {
  const asked: Prompt = { ...base, input: '伞借给老周了 你帮我记着点', memoryNote: 'unkept', happened: nothing };
  const reply = prepareDraft(asked, '老周会还的，放心。我记下了。');
  expect(reply).toMatch(/^老周会还的，放心。/);
  expect(reply).not.toMatch(/我记下了/);
  expect(reply).toMatch(/没有记下/);
});

test('114.14 · 那天没有记着安排时，草稿里编的那件不发；这次对话里说过的照发', () => {
  const free: Prompt = { ...base, input: '我下周日有没有安排', happened: nothing, free: [] };
  const invented = '下周日你约了小茹看展，早点出门。';
  expect(prepareDraft(free, invented)).toBe('我这里没有记到安排，也可能有你还没确认的。');
  const told = { ...free, history: [{ input: '小茹约我看展', reply: '真好。' }] };
  expect(prepareDraft(told, invented)).toBe(invented);
  // Without the mark the day was not asked about, or something stands on it.
  expect(prepareDraft({ ...base, input: free.input, happened: nothing }, invented)).toBe(invented);
});

test('115.14 · 草稿说会替用户联系别人，就换成实话；请它写的文字里可以有', () => {
  const reply = (input: string, draft: string) => prepareDraft({ ...base, input, happened: nothing }, draft);
  const promise = '别急，我这就给房东发条消息。';
  expect(reply('水管又漏了 房东不接电话', promise)).toContain('我没法替你联系别人，要你自己跟对方说一声。');
  expect(reply('水管又漏了 房东不接电话', promise)).not.toContain('发条消息');
  expect(reply('水管又漏了 房东不接电话', '你给房东发条消息吧。')).toBe('你给房东发条消息吧。');
  const text = '可以这样写：我给房东发条消息，问他什么时候来修。';
  expect(reply('帮我写一段日记，讲水管漏了', text)).toBe(text);
});
