import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  claimsRemembered,
  forgetRequest,
  memoryNoteRule,
  mentionsForgetting,
  notDeleted,
  thingsToForget,
  withoutForgetting,
  withoutPromise,
  type Saved
} from '../dist/index.js';

// MOMO-US-114. Written by kind of sentence, before and while the rules were written, so these only hold what works. They
// measure nothing. Most are ordinary on purpose: whoever gets over somebody must not be told where to delete things.
const { asks, everyday, claims, honest }: Record<'asks' | 'everyday' | 'claims' | 'honest', string[]> = JSON.parse(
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
    expect(mentionsForgetting(input), input).toBe(false);
  expect(mentionsForgetting('把第二个删掉', ['帮我写三条祝福语'])).toBe(false);
  for (const input of ['忘掉小林', '删掉吧', 'forget Tom']) expect(mentionsForgetting(input), input).toBe(true);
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
  expect(found('别再记着陶艺课了')).toEqual(['e']);
  expect(found('忘掉我的名字和爱好')).toEqual(['name', 'preference']);
  expect(found('forget my name and hobbies')).toEqual(['name', 'preference']);
  expect(found('忘掉我妹妹的名字')).toEqual([]);
  expect(found('忘掉我妹妹的名字和爱好')).toEqual([]);
  expect(found('忘掉这条记忆')).toEqual([]);
});
