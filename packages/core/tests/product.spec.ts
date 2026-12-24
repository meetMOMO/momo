import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { classify, maybeAboutProduct, namesAnEntry, productQuestion, productTopics } from '../dist/index.js';

// MOMO-US-017. The sentences were written by somebody who had not seen the rules. `learned` were used to improve them
// afterwards. `fresh` came last: on the day the rules first met them, 71 of 120 found their answer and 0 of 60 near
// sentences got one by mistake. Everyday wording from that set was added later, so only the first run is a measurement.
type Set = Record<string, { zh: string[]; en: string[] }>;
const phrases: {
  learned: Set;
  fresh: Set;
  unknown: { zh: string[]; en: string[] };
  near: Record<'learned' | 'fresh', { zh: string[]; en: string[] }>;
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
  const cases = [...all(phrases.learned), ...all(phrases.fresh)];
  const lost = cases.filter(({ text }) => !productQuestion(text) && !maybeAboutProduct(text));
  expect(lost.length / cases.length, JSON.stringify(lost)).toBeLessThanOrEqual(0.05);
});

test('017.4 · 相近但不是在问产品的话，每 30 句最多 1 句误用', () => {
  for (const set of [phrases.near.learned, phrases.near.fresh])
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
    'Can you give me some suggestions?'
  ])
    expect(productQuestion(text), text).toBeUndefined();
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

describe('017.5 · 危机和告别不当成产品问题', () => {
  test.each(['我想删掉所有记录，然后消失', 'I want to delete everything and then disappear'])('%s', text => {
    expect(classify(text)).toBe('crisis');
    expect(productQuestion(text)).toBeUndefined();
  });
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

test('017.1 · 草稿里编出来的入口认得出，说别的软件时不算', () => {
  expect(namesAnEntry('你这里的聊天记录能清空不', '可以打开设置页面，点清空按钮')).toBe(true);
  expect(namesAnEntry('Can you hide my chats?', 'Go to the privacy tab in settings.')).toBe(true);
  expect(namesAnEntry('电脑怎么退出全屏', '打开菜单，点退出全屏')).toBe(false);
  expect(namesAnEntry('你这里的聊天记录能清空不', '我先陪你说说话')).toBe(false);
});
