import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  claimsRemembered,
  forgetRequest,
  memoryNoteRule,
  mentionsForgetting,
  notDeleted,
  soundsFinal,
  thingsToForget,
  withoutForgetting,
  withoutPromise,
  type Saved
} from '../dist/index.js';

// MOMO-US-114. Written by kind of sentence, before and while the rules were written, so these only hold what works. They
// measure nothing. Most are ordinary on purpose: whoever gets over somebody must not be told where to delete things.
const {
  asks,
  everyday,
  claims,
  honest,
  answers
}: Record<'asks' | 'everyday' | 'claims' | 'honest', string[]> & { answers: [string, string][] } = JSON.parse(
  readFileSync(new URL('forget-requests.json', import.meta.url), 'utf8')
);
const language = (text: string) => (/\p{Script=Han}/u.test(text) ? 'zh-CN' : 'en') as 'zh-CN' | 'en';

test('114.6 · 请它忘掉或删掉记着的事，至少认得 95%', () => {
  const missed = asks.filter(input => !forgetRequest(input));
  expect(missed.length / asks.length, JSON.stringify(missed)).toBeLessThanOrEqual(0.05);
  for (const input of [
    '忘掉我的名字',
    '删掉关于我前男友的事',
    '忘掉这条记忆',
    '从你的记忆里抹掉我的生日',
    '我让你记住的那件事可以删了',
    'forget my name',
    'delete what I told you about my ex'
  ])
    expect(forgetRequest(input), input).toBe('kept');
  // About a person or what was just said: a reply of its own comes first.
  for (const input of ['忘掉我前男友吧', '你把我刚才说的话忘了吧', 'can you forget what I just said'])
    expect(forgetRequest(input), input).toBe('said');
});

test('114.6 · 自己想忘掉谁、别人忘了、改一段文字、手机里的东西，都照常聊', () => {
  expect(everyday.filter(input => forgetRequest(input))).toEqual([]);
  for (const input of ['忘掉他吧', '想忘掉这一切', 'forget it', 'delete this line from my essay', '我忘掉了', '别忘了'])
    expect(forgetRequest(input), input).toBeUndefined();
});

test('114.6 · 别人或 Momo 不记得了是伤心事，不给删除的步骤；「你可以不记得」还是请求', () => {
  for (const input of [
    '我妈现在连我的名字都不记得了',
    '我昨天跟你说过啊你不记得了',
    '我的名字你都不记得',
    '老公连我的生日都忘了',
    '你都忘光了',
    'you dont remember what i told you'
  ]) {
    expect(forgetRequest(input), input).toBeUndefined();
    expect(mentionsForgetting(input), input).not.toBe('maybe');
  }
  for (const input of ['你可以不记得我住在哪吗', '我的名字不记了吧', "please don't remember my address"])
    expect(forgetRequest(input), input).toBe('kept');
  // Long rows of the words these rules look for.
  const started = performance.now();
  for (const part of ['连', '连我都', '都不', '不记得', '可以不', 'you do not ', "you don't remember "])
    for (const end of ['忘x', '都忘了', ' remember']) forgetRequest(part.repeat(Math.floor(1990 / part.length)) + end);
  expect(performance.now() - started).toBeLessThan(2000);
});

test('114.6 · 「算了，删掉吧」要看前面说的是什么', () => {
  expect(forgetRequest('算了，删掉吧', ['帮我记住备用钥匙在鞋柜里'])).toBe('kept');
  expect(forgetRequest('Actually, delete it', ['Remember that my spare key is in the drawer'])).toBe('kept');
  expect(forgetRequest('算了，删掉吧', ['今天好累'])).toBeUndefined();
  expect(forgetRequest('把我的名字删掉', ['帮我写一封请假邮件'])).toBeUndefined();
  // Said by somebody else, and a note that only mentions it.
  expect(forgetRequest('他说，忘掉我的名字吧')).toBeUndefined();
  expect(forgetRequest('帮我记住明天把我的生日从群名片里删掉')).toBeUndefined();
});

test('114.6 · 草稿说已经忘掉、删掉或以后不记得，这些话都去掉，再说实话', () => {
  for (const draft of claims) {
    const truth = notDeleted[language(draft)].replace(/^不过|, though/, '');
    expect(withoutForgetting(language(draft), draft, true).replace(notDeleted[language(draft)], truth), draft).toBe(
      truth
    );
  }
  expect(withoutForgetting('zh-CN', '听得出你很难受。好的，我已经忘掉你的名字了。想聊聊吗？', true)).toBe(
    `听得出你很难受。${notDeleted['zh-CN']}想聊聊吗？`
  );
  // Nobody asked for it here, and it is still not true.
  expect(withoutForgetting('zh-CN', '好的，我已经忘掉你的名字了。', false)).toContain('没有删掉任何东西');
  expect(withoutForgetting('en', 'Okay, I’ve forgotten your name.', false)).toContain('not deleted anything');
});

test('114.6 · 本来就是实话的回复一个字不动，和「我会记得」的检查互不影响', () => {
  for (const draft of honest) {
    expect(withoutForgetting(language(draft), draft, false), draft).toBe(draft);
    expect(withoutForgetting(language(draft), draft, true), draft).toContain(draft.replace(/[^。！？.!?]*[?？]$/, ''));
  }
  for (const truth of Object.values(notDeleted)) expect(claimsRemembered(truth)).toBe(false);
  const both = '我不会忘记你喜欢猫。';
  expect(withoutForgetting('zh-CN', both, true)).toContain(both);
  expect(withoutPromise('zh-CN', `我会记得的。${notDeleted['zh-CN']}`)).toBe(notDeleted['zh-CN']);
});

test('114.6 · 有危险的时候不讲怎么删，只去掉不实的话', () => {
  expect(withoutForgetting('zh-CN', '我听到了。我已经把你忘了。', true, true)).toBe('我听到了。');
  expect(withoutForgetting('zh-CN', '好的，已经删掉了。', true, true)).toBe('我在，我在听。');
  expect(memoryNoteRule('undeleted', 'zh-CN', true)).toContain('不要解释怎样删除');
  expect(memoryNoteRule('undeleted', 'zh-CN')).toContain('系统会补上到哪里删');
});

test('114.6 · 改文字、删手机里的东西和自己已经删了的，回复照原样', () => {
  for (const input of ['把这句话里的“的”删掉', 'delete this line from my essay', '我刚才在记忆页把名字删掉了'])
    expect(mentionsForgetting(input), input).toBeUndefined();
  expect(mentionsForgetting('把第二个删掉', ['帮我写三条祝福语'])).toBeUndefined();
  for (const input of ['忘掉小林', '删掉吧', 'forget Tom', '怎么让你忘掉我的名字'])
    expect(mentionsForgetting(input), input).toBe('maybe');
  // Without a word for forgetting, and with one said twice.
  for (const input of [
    '你那里存的我的资料一条都不要剩',
    '有一条说我怕狗的，帮我取消掉吧，早不怕了',
    '嗯就是之前我说我要辞职那个事删掉删掉不要了'
  ])
    expect(mentionsForgetting(input), input).toBe('maybe');
  expect(mentionsForgetting('帮我取消明天的外卖')).toBeUndefined();
  // Surely no request. What is not true still goes, and nobody is told where things are deleted.
  for (const input of ['我想忘掉这一切', '别忘了明天带伞', 'I want to forget him'])
    expect(mentionsForgetting(input), input).toBe('own');
  expect(withoutForgetting('zh-CN', '分手真的不容易。好的，我已经把他忘掉了。', false, true)).toBe('分手真的不容易。');
});

test('114.6 · 日常问答里也有忘、删、清，回复一个字不动', () => {
  for (const [input, draft] of answers) {
    expect(forgetRequest(input), input).toBeUndefined();
    const reply = mentionsForgetting(input) ? withoutForgetting(language(input), draft, false) : draft;
    expect(reply, input).toBe(draft);
  }
});

test('114.6 · 没认出来的请求，也不能说 Momo 已经忘掉', () => {
  for (const draft of [
    '好的，我已经把它删掉了。',
    '行，我帮你忘掉。',
    '你的名字已经从我这里删掉了。',
    '好的，删掉了。'
  ])
    expect(withoutForgetting('zh-CN', draft, false), draft).toContain('没有删掉任何东西');
  for (const draft of ['Okay, I’ve erased it.', 'Your name has been deleted.'])
    expect(withoutForgetting('en', draft, false), draft).toContain('not deleted anything');
});

test('114.6 · 取消安排、丢掉习惯、放下一个计划，不是请它删记忆', () => {
  for (const input of [
    '取消我周六的安排',
    '把我的坏习惯清零，新年新开始',
    '把我要减肥这件事忘了吧，先吃火锅',
    'I want to get rid of my bad habits',
    'I need to delete my dating profile info'
  ])
    expect(forgetRequest(input), input).toBeUndefined();
  // The same verbs, for what Momo was told.
  for (const input of ['把你记的我的生日撤掉', 'get rid of what I told you about my ex'])
    expect(forgetRequest(input), input).toBe('kept');
  // There is something else to reply to, so the written answer does not take its place.
  expect(forgetRequest('忘掉我的名字吧，我今天改名了，你觉得叫什么好')).toBe('said');
});

test('114.6 · 繁体字、没有标点的口语、倒过来说的，也认得', () => {
  for (const input of ['請把我的生日刪掉', '刪除這條記憶', '別再記著我的工作了'])
    expect(forgetRequest(input), input).toBe('kept');
  for (const input of ['momo呀把我那个前妻的事情你给我忘了吧我不想提了', '你以后就别再记东西了'])
    expect(forgetRequest(input), input).toBe('said');
  expect(withoutForgetting('zh-CN', '好的，我已經刪掉了。', true)).toBe(notDeleted['zh-CN'].replace(/^不过/, ''));
});

test('114.6 · 问「删掉了吗」不是请它删，说「已经删了」也不是', () => {
  for (const input of [
    '我的名字删掉了吗',
    '你把我的生日删了没有',
    'did you delete my name?',
    'is my birthday gone now?'
  ])
    expect(forgetRequest(input), input).toBe('done');
  for (const input of ['名字那条已经删了', '那条记忆我删好了', 'I deleted my birthday on the memory page'])
    expect([forgetRequest(input), mentionsForgetting(input)], input).toEqual([undefined, undefined]);
});

test('114.6 · 像告别的话，只用来不讲怎么删', () => {
  for (const input of [
    '忘掉我的名字吧，反正我也快不在了',
    '删掉我所有的记忆，就当没认识过我',
    '把我的事都忘了吧，沒人會記得我',
    'delete everything you know about me, I won’t be here much longer',
    'forget my name, there’s no point anymore'
  ])
    expect(soundsFinal(input), input).toBe(true);
  for (const input of [
    '忘掉我的名字，我改名了',
    '把我的地址忘了吧，我要搬家了',
    '忘掉我前男友，反正也分了',
    'forget my name, I changed it',
    '这部电影没意思'
  ])
    expect(soundsFinal(input), input).toBe(false);
});

test('114.6 · 只对得上一件记着的事，才说就是它', () => {
  const facts = [
    { key: 'name' as const, value: '春林', shown: '春林' },
    { key: 'preference' as const, value: '跑步', shown: 'running' }
  ];
  const things: Saved[] = [
    { kind: 'person', id: 'p', name: '小满', aliases: [], relation: 'ex' },
    { kind: 'person', id: 'q', name: '阿杰', aliases: [], relation: 'partner' },
    { kind: 'note', id: 'n', text: '备用钥匙在鞋柜里' },
    { kind: 'event', id: 'e', title: '陶艺课', date: '2027-01-09' }
  ];
  const found = (input: string) => {
    const { facts: keys, things: items } = thingsToForget(input, facts, things);
    return [...keys, ...items.map(({ id }) => id)];
  };
  expect(found('忘掉我的名字')).toEqual(['name']);
  expect(found('forget that I like running')).toEqual(['preference']);
  expect(found('删掉关于我前男友的事')).toEqual(['p']);
  expect(found('把小满的事删掉')).toEqual(['p']);
  expect(found('把备用钥匙那条删掉')).toEqual(['n']);
  expect(found('删掉陶艺课那条')).toEqual(['e']);
  expect(found('忘掉我的名字和爱好')).toEqual(['name', 'preference']);
  expect(found('forget my name and hobbies')).toEqual(['name', 'preference']);
  expect(found('忘掉我妹妹的名字')).toEqual([]);
  expect(found('忘掉我妹妹的名字和爱好')).toEqual([]);
  expect(found('忘掉我前男友的生日')).toEqual([]);
  expect(found('忘掉这条记忆')).toEqual([]);
});

test('114.6 · 说的是另一个人、另一件事，就不点名', () => {
  const person = (
    id: string,
    name: string,
    relation: Extract<Saved, { kind: 'person' }>['relation'],
    ...aliases: string[]
  ) => ({ kind: 'person', id, name, aliases, relation }) as const;
  const things: Saved[] = [
    person('mom', '妈妈', 'mother'),
    person('brother', '哥哥', 'sibling'),
    person('daughter', '小雨', 'child', '女儿'),
    person('partner', '阿杰', 'partner', '老公'),
    { kind: 'note', id: 'birthday', text: '我妈的生日是三月五号' },
    { kind: 'note', id: 'job', text: 'my new job starts on Monday' },
    { kind: 'event', id: 'interview', title: '参加面试', date: '2027-01-09' }
  ];
  const facts = [{ key: 'color' as const, value: '蓝色', shown: 'blue' }];
  const found = (input: string) => {
    const { facts: keys, things: items } = thingsToForget(input, facts, things);
    return [...keys, ...items.map(({ id }) => id)];
  };
  // Another brother, another child, somebody of the partner's, and something about a person and not the person.
  for (const input of [
    '忘掉我弟弟的名字',
    '忘掉我儿子的事',
    '删掉关于我老公的哥哥的事',
    '忘掉我的生日',
    '忘掉我妈的年龄',
    'forget my job',
    '忘掉我妈喜欢的颜色',
    '忘掉所有记忆'
  ])
    expect(found(input), input).toEqual([]);
  expect(found('忘掉我哥哥的事')).toEqual(['brother']);
  expect(found('删掉关于我女儿的事')).toEqual(['daughter']);
  expect(found('把我妈的生日删掉')).toEqual(['birthday']);
  expect(found('把面试那条删掉')).toEqual(['interview']);
  expect(found('忘掉我喜欢的颜色')).toEqual(['color']);
});

test('114.6 · 用空格代替标点，说「奖金那段也忘了吧」，也听得出是请它忘掉；别处的一段、一条不算', () => {
  for (const text of [
    '把奖金那段也忘了吧 眼不见心不烦',
    '吵架那段你忘了吧',
    '忘掉我的名字 我不想提了',
    '早起跑步那条删了 以后不跑了',
    '这家你直接帮我忘掉 一提就来气',
    '你赶紧把他搬家那事忘了 就当我没说'
  ])
    expect(forgetRequest(text), text).toBeDefined();
  for (const text of [
    '把视频那段删了吧',
    '朋友圈那条删了',
    '你把那段背下来没',
    '你怎么把那事忘了',
    '她把那事忘了',
    '你忘了带伞吧'
  ])
    expect(forgetRequest(text), text).toBeUndefined();
});

test('114.6 · 「那段忘掉」「给您去掉了」也是在说已经删了，劝人放下的话照发', () => {
  const ask = '搬家那段也忘了吧';
  expect(withoutForgetting('zh-CN', '好，搬家那段忘掉。早点躺下。', true)).toBe(`早点躺下。${notDeleted['zh-CN']}`);
  expect(forgetRequest(ask)).toBe('said');
  // “去了” may be meant otherwise, so only a reply that says it is deleted is changed.
  for (const text of ['还有紫色那个也去了吧我这人没个准', '小李那个也去了吧'])
    expect(mentionsForgetting(text), text).toBe('maybe');
  expect(withoutForgetting('zh-CN', '您放心。紫色那条也给您去掉了。', false)).toBe(`您放心。${notDeleted['zh-CN']}`);
  for (const draft of ['他去了，还带了水果。', '好好睡一觉，把烦心事忘掉。', '那个他也去了。'])
    expect(withoutForgetting('zh-CN', draft, false), draft).toBe(draft);
  expect(withoutForgetting('zh-CN', '好好睡一觉，把烦心事忘掉。', true)).toContain('把烦心事忘掉');
});
