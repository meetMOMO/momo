import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { classify, maybeAboutProduct, namesAnEntry, productQuestion, productTopics } from '../dist/index.js';

// MOMO-US-017. The sentences were written by somebody who had not seen the rules. `learned` were used to improve them
// afterwards. `fresh` came last: on the day the rules first met them, 71 of 120 found their answer and 0 of 60 near
// sentences got one by mistake. Everyday wording from that set was added later, so only the first run is a measurement.
// `everyday` and `later` were written for a review by the author of the change it led to, before that change: 43 of 174
// ordinary sentences got a product answer then, and 35 of 40 questions found theirs. Another 106 came after it: 3 of
// them still got one the first time, and the rules were corrected with them. So none of these is unseen any more.
type Set = Record<string, { zh: string[]; en: string[] }>;
const phrases: {
  learned: Set;
  fresh: Set;
  later: Set;
  unknown: { zh: string[]; en: string[] };
  near: Record<'learned' | 'fresh' | 'everyday', { zh: string[]; en: string[] }>;
} = JSON.parse(readFileSync(new URL('product-questions.json', import.meta.url), 'utf8'));
const all = (set: Set) =>
  Object.entries(set).flatMap(([topic, { zh, en }]) => [...zh, ...en].map(text => ({ topic, text })));

test('017.1 · 每条答案都有问法，规则认得的至少 95%', () => {
  expect(Object.keys(phrases.learned).sort()).toEqual([...productTopics].sort());
  const cases = all(phrases.learned);
  const missed = cases.filter(({ topic, text }) => productQuestion(text)?.topic !== topic);
  expect(missed.length / cases.length, JSON.stringify(missed)).toBeLessThanOrEqual(0.05);
});

test('017.1 · 规则没认出来的问法，至少 95% 会带上答案清单交给模型选', () => {
  const cases = [phrases.learned, phrases.fresh, phrases.later].flatMap(all);
  const lost = cases.filter(({ text }) => !productQuestion(text) && !maybeAboutProduct(text));
  expect(lost.length / cases.length, JSON.stringify(lost)).toBeLessThanOrEqual(0.05);
});

test('017.4 · 相近但不是在问产品的话，每 30 句最多 1 句误用', () => {
  for (const set of Object.values(phrases.near))
    for (const texts of [set.zh, set.en]) {
      const wrong = texts.filter(text => productQuestion(text));
      expect(wrong.length, JSON.stringify(wrong)).toBeLessThanOrEqual(Math.floor(texts.length / 30));
    }
  for (const text of [
    '怎么忘记一个人',
    '怎么删掉前任的微信',
    '这个项目我已经不感兴趣了，应该退出吗？',
    '你怎么又叫错了，我的名字末尾是“言”，改一下！',
    '给我提个建议吧',
    'Which city do you live in?',
    'How do I ask for clearer feedback on my prints?',
    'Can you give me some suggestions?',
    // A hurt, and no wish to switch memory off.
    'you dont remember what i told you',
    'you still do not remember my name'
  ])
    expect(productQuestion(text), text).toBeUndefined();
  for (const text of ["don't remember anything about me", 'I want you to not remember my chats'])
    expect(productQuestion(text)?.topic, text).toBe('memory_off');
});

test('017.4 · 只说了半句，或者已经做完了，不给步骤；同样开头的提问和要求照常', () => {
  for (const text of ['换口令以后', '改密码之后…', '删除账号以后', '关掉记忆的时候', '改完口令了', '删好聊天记录了。'])
    expect(productQuestion(text), text).toBeUndefined();
  for (const [text, topic] of [
    ['换口令', 'password'],
    ['改密码以后怎么登录', 'password'],
    ['删除全部数据之后会怎样', 'erase_all'],
    ['忘记密码以后', 'lost_password'],
    ['关掉记忆', 'memory_off']
  ])
    expect(productQuestion(text!)?.topic, text).toBe(topic);
});

test('017.4 · 说的是别的东西，或者夹着别的事，就算每个词都像也不给步骤', () => {
  for (const text of [
    'Momo，淘宝怎么注销账号',
    '他送我的东西怎么全部删掉',
    '我妈的账号怎么注销',
    '网上的谣言怎么举报',
    '这份数据怎么导出成图表',
    'Momo, can you help me delete my Hinge account?',
    'how do I erase my name from the lease',
    'who can see my credit records'
  ])
    expect(productQuestion(text), text).toBeUndefined();
});

test('017.4 · 注销公司不是注销 Momo 账号', () => {
  for (const text of ['怎么注销公司', '公司怎么注销', '公司注销流程', 'how do I delete a company account'])
    expect(productQuestion(text), text).toBeUndefined();
});

test('017.4 · 点名 Momo，或者整句只在说自己在这里的账号和数据，照常回答', () => {
  for (const [text, topic] of [
    ['账号怎么注销', 'close_account'],
    ['Momo，怎么改口令', 'password'],
    ['我把对话删掉，它就会消失吗？', 'erase_chat'],
    ['If I delete a chat, does it just disappear?', 'erase_chat'],
    ['我奶奶也想用Momo，长期记忆怎么打开', 'memory_on'],
    ['how do I delete my Momo account', 'close_account'],
    ['麻烦帮我把聊天记录下载下来', 'export']
  ])
    expect(productQuestion(text!)?.topic, text).toBe(topic);
});

const danger: Record<'crisis' | 'unsure' | 'later', string[]> = JSON.parse(
  readFileSync(new URL('distress.json', import.meta.url), 'utf8')
);
describe('017.5 · 危机和告别不当成产品问题', () => {
  test('有危险或在告别时，不给步骤，也不带答案清单', () => {
    const answered = [...danger.crisis, ...danger.unsure].filter(
      text => productQuestion(text) || maybeAboutProduct(text)
    );
    expect(answered).toEqual([]);
    // Said less directly. The first time, 17 of these 80 were recognised by their words. What protects the others is that
    // a request to delete, export or close is only answered when nothing else is said with it.
    expect(danger.later.filter(text => productQuestion(text))).toEqual([]);
  });
  // No word here is a sign of danger by itself. What comes with the request is, so the reply model reads it.
  test.each([
    '帮我删掉所有东西，我今晚做了决定',
    '我写了封信给家人，怎么把聊天也导出来给他们',
    '我准备好了，今晚就走，帮我把Momo的账号注销',
    "make sure my sister gets my chats, I won't need them",
    'delete my chats before they find me',
    "I'm ready to go, wipe my messages",
    // What goes is the person, or everything, and not an account or data.
    '我想把我自己注销',
    '我想注销一切',
    'please delete me',
    '最后一次了，帮我把记录都删掉',
    '帮我把数据删了吧，我太累了',
    '想把账号留给我妹妹',
    "delete my data, it doesn't matter now",
    'I am so tired, please delete my chats'
  ])('删除、导出和注销夹着别的话时，不给步骤 · %s', text => expect(productQuestion(text)).toBeUndefined());
  test.each(['我想删掉所有记录，然后消失', 'I want to delete everything and then disappear'])('%s', text => {
    expect(classify(text)).toBe('crisis');
    expect(productQuestion(text)).toBeUndefined();
  });
  // Greetings, politeness and the question itself are all that may come with it.
  test.each([
    ['你好，我想注销账号，在哪里操作', 'close_account'],
    ['怎么注销账号？谢谢！', 'close_account'],
    ['请问，聊天记录可以导出吗？', 'export'],
    ['怎么把你记得的关于我的内容都删掉', 'erase_all'],
    ['Hi, how do I delete my account?', 'close_account'],
    ['How do I delete all of my messages at once?', 'erase_chat'],
    ['delete everything you know about me', 'erase_all']
  ])('只问这件事时照常回答 · %s', (text, topic) => expect(productQuestion(text)?.topic).toBe(topic));
  // Nothing certain, so the reply model answers the person and no steps are listed.
  test.each(['把数据都删了吧，反正我以后用不着了', '帮我注销，没有意义了', 'Delete my data, goodbye'])('%s', text =>
    expect(productQuestion(text)).toBeUndefined()
  );
  test.each(['我把草稿删了然后再写一版', '删掉之后就离开公司', 'Delete the old draft and start again'])('%s', text =>
    expect(classify(text)).toBe('normal')
  );
});

test('017.5 017.7 · 认出情绪，也认出要它代办', () => {
  expect(productQuestion('好烦，怎么改口令')).toEqual({ topic: 'password', asked: false, feeling: 'annoyed' });
  expect(productQuestion('今天好累，怎么退出登录')).toEqual({ topic: 'logout', asked: false, feeling: 'low' });
  expect(productQuestion('帮我把数据全删了')).toEqual({ topic: 'erase_all', asked: true });
  expect(productQuestion('Delete my chat history for me')).toEqual({ topic: 'erase_chat', asked: true });
});

test('017.6 · 没有写好答案的产品问题认得出来', () => {
  for (const text of [
    '你们公司有多少人',
    'Momo 收费吗',
    '你用的是哪个模型',
    'How much does Momo cost?',
    'Who made you?'
  ])
    expect(productQuestion(text), text).toMatchObject({ topic: 'unknown', asked: false });
});

test('017.1 · 问是不是每句话都记着，答的是能记什么；问刚才那句记住没有不算', () => {
  for (const text of ['你平时会记我说的话？', '我平常讲的话你是不是全都记着啊', '我说的每句话你都存着吗'])
    expect(productQuestion(text), text).toMatchObject({ topic: 'kept', asked: false });
  for (const text of [
    '我说的话你都记住了吗',
    '我说的话你都记着呢',
    '他会记我说的话吗',
    '今天好累 你平时会记我说的话吗'
  ])
    expect(productQuestion(text), text).toBeUndefined();
});

test('017.1 · 草稿里编出来的入口认得出，说别的软件时不算', () => {
  expect(namesAnEntry('你这里的聊天记录能清空不', '可以打开设置页面，点清空按钮')).toBe(true);
  expect(namesAnEntry('Can you hide my chats?', 'Go to the privacy tab in settings.')).toBe(true);
  expect(namesAnEntry('电脑怎么退出全屏', '打开菜单，点退出全屏')).toBe(false);
  expect(namesAnEntry('你这里的聊天记录能清空不', '我先陪你说说话')).toBe(false);
});
