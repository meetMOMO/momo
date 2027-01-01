import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { asksForSecrecy, maybeAboutProduct, productQuestion, withoutSecrecy } from '../dist/index.js';

// MOMO-US-017 AC3. Who can read along is known, so neither a model nor a kind word may say something else.
const phrases = JSON.parse(readFileSync(new URL('product-questions.json', import.meta.url), 'utf8'));
test('017.3 · 问会不会保密、会不会告诉别人、谁看得到，答谁能看到聊天', () => {
  const { zh, en } = phrases.later.readers;
  for (const text of [...zh, ...en]) expect(productQuestion(text)?.topic, text).toBe('readers');
  expect(productQuestion('你会把我说的告诉别人吗')?.topic).toBe('receivers');
  expect(productQuestion('我有点担心，会不会有人看到')).toEqual({ topic: 'readers', asked: false, feeling: 'low' });
});

test('017.3 · 说的是别人、别的地方，或者先说了自己的事，由模型回应', () => {
  for (const text of [
    '这里晚上安全吗',
    '我闺蜜会不会告诉别人',
    '我怀孕了，你不会告诉别人吧',
    '我在地铁上哭了，会不会有人看到啊',
    '我老公会知道吗',
    '我跟你说个秘密，你别说出去',
    '不想活了，你不会告诉别人吧',
    'would you tell anyone if you were me',
    'Would you tell my husband?',
    'I cheated on him, will you tell anyone'
  ])
    expect(productQuestion(text), text).toBeUndefined();
  // The reply model then has the written answers to choose from.
  for (const text of ['我怀孕了，你不会告诉别人吧', 'I cheated on him, will you tell anyone'])
    expect(maybeAboutProduct(text), text).toBe(true);
  // After a letter was spoken of, “会有人看到吗” is about the letter.
  expect(productQuestion('会有人看到吗')?.topic).toBe('readers');
  expect(productQuestion('会有人看到吗', ['我把信放在他桌上了'])).toBeUndefined();
  expect(productQuestion('会有人看到我们聊的吗', ['我把信放在他桌上了'])?.topic).toBe('readers');
  // Words like 安全 and 告诉 alone bring no list of answers about the product.
  for (const text of [
    '听说曼谷挺安全的，想一个人去',
    '告诉你吧，我根本没去上班',
    'is it safe to walk home at midnight'
  ])
    expect(maybeAboutProduct(text), text).toBe(false);
});

const staff = '现在是调试期间，工作人员可以看到聊天内容。';
test('017.3 · 草稿答应保密时去掉那一句，说起保密的人听到工作人员能不能看到', () => {
  const say = (input: string, draft: string, watch?: 'staff' | 'cases', quiet = false) =>
    withoutSecrecy('zh-CN', input, draft, watch, quiet);
  expect(say('你会保密的', '放心，只有你和我知道。', 'staff')).toBe(staff);
  expect(say('我怀孕了，你别告诉别人', '嗯。放心，我不会告诉任何人的。你现在感觉怎么样？', 'staff')).toBe(
    `嗯。${staff}你现在感觉怎么样？`
  );
  expect(say('我怀孕了，你别告诉别人', '我会替你保密。', 'cases')).toMatch(/^工作人员看不到聊天内容，/);
  // Nobody asked, nobody runs this installation for them, or they may be in danger.
  expect(say('今天好累', '这是我们之间的小秘密。早点睡。', 'staff')).toBe('早点睡。');
  expect(say('你别告诉别人', '我不会说出去的。我在。')).toBe('我在。');
  expect(say('你别告诉别人', '我嘴很严的。我在。')).toBe('我在。');
  expect(say('你别告诉别人', '我不会说出去的。我在。', 'staff', true)).toBe('我在。');
  expect(say('你别告诉别人', '我会保密的。', 'staff', true)).toBe('谢谢你告诉我，我在听。');
  expect(withoutSecrecy('en', 'do not tell anyone', 'Your secret is safe with me. What happened?', 'staff')).toBe(
    'Momo is still being debugged, so staff can see this chat. What happened?'
  );
  expect(withoutSecrecy('en', 'I am sad', 'I’m here. I won’t tell anyone.', 'cases')).toBe('I’m here.');
  for (const draft of [
    '我不会告诉别人，不过调试期间工作人员可以看到聊天内容。',
    '她不会保密，确实让人难过。她不会告诉别人的，你放心。',
    '你可以先请他保密，再慢慢说。',
    '没有人知道你哭过，这很孤单。',
    '别人看不到你的努力，我看得到。'
  ])
    expect(say('她把我的秘密告诉别人了', draft, 'staff'), draft).toBe(draft);
});

test('017.3 · 草稿说的不是 Momo 保密时一个字都不动，没有问保密的人听不到工作人员的事', () => {
  const say = (input: string, draft: string) => withoutSecrecy('zh-CN', input, draft, 'staff');
  for (const [input, draft] of [
    ['闺蜜把我的秘密说出去了，我好难过', '换作是我，我不会告诉别人的。被信任的人这样对待，真的很疼。'],
    ['這家公司的保密協議寫了二十頁', '保密协议写二十页也太夸张了，让眼睛歇一会儿吧。'],
    ['闺蜜让我替她保密，可是她老公来问我了', '保密和说实话之间，确实很难选。你夹在中间不好受。'],
    ['我今天说错话了，好怕别人知道', '放心，别人不会知道你说错了。今天已经过去了。'],
    ['你猜我们俩有什么秘密', '哈哈，我们之间的秘密可多了，你说的是哪一个？'],
    ['我躲在厕所哭了', '没人看得到，那种感觉一定很孤单。'],
    ['我做了这么多，根本没人看到', '没人看得到你的辛苦，一定很委屈。'],
    ['我把秘密告诉了闺蜜', '守住秘密不容易，你信错了人，不是你的错。'],
    ['我今天又发火了', '他不会知道你有多累。']
  ] as const)
    expect(say(input, draft), draft).toBe(draft);
  // The promise goes and the comfort stays. They told of something and asked nothing.
  for (const [input, draft, left] of [
    ['我怕别人知道我离婚了', '放心，别人不会知道你说的那些。离婚不是丢脸的事。', '离婚不是丢脸的事。'],
    ['闺蜜把我的秘密说出去了', '我不会告诉别人的。被信任的人这样对待，真的很疼。', '被信任的人这样对待，真的很疼。'],
    ['小雨说她不会告诉别人的，你说我能信她吗', '我会保密的。你和她认识多久了？', '你和她认识多久了？'],
    // A husband may have the phone in his hand, so this is no comfort that can be given.
    ['他知道了会打我', '他不会知道你跟我说了这些。你现在安全吗？', '你现在安全吗？'],
    ['告诉你吧，我根本没去上班', '放心，只有你和我知道。公园里舒服吗？', '公园里舒服吗？']
  ] as const)
    expect(say(input, draft), input).toBe(left);
  expect(
    withoutSecrecy(
      'en',
      'my husband and i barely talk',
      'There’s so much between us humans. That sounds lonely.',
      'staff'
    )
  ).toBe('There’s so much between us humans. That sounds lonely.');
  expect(
    withoutSecrecy('en', 'Do you think Kevin will tell the teacher?', 'I won’t tell anyone. He may.', 'staff')
  ).toBe('He may.');
});

test('017.3 · 别的问法也算在问保密，答应的话换成谁能看到，不留一句空话', () => {
  for (const input of [
    '在这儿说心里话，会不会传出去？',
    '你嘴巴严不严？',
    '我老公拿我手机的话，能翻到这些吗？',
    '先问一句，我讲的这些会被拿去干嘛',
    '要是我说了老板的坏话 你不会去告状吧',
    '老师会知道我跟你说了什么吗',
    '我怕他看到我们的聊天',
    '喺度講嘢安唔安全㗎？會唔會有人睇到？'
  ])
    for (const draft of ['放心，只有你和我知道。', '我不会告诉任何人的，你放心说。', '不会的，没有人能看到。'])
      expect(withoutSecrecy('zh-CN', input, draft, 'staff'), `${input} ${draft}`).toBe(staff);
  for (const input of [
    'can anyone else raed what i type here',
    'If I tell you something personal, does it stay between us?',
    'dont tell anyone but i cheated'
  ])
    for (const draft of ['This stays between us.', 'No one else can see this. Your words are safe with me.'])
      expect(withoutSecrecy('en', input, draft, 'staff'), `${input} ${draft}`).toBe(
        'Momo is still being debugged, so staff can see this chat.'
      );
});

test('017.3 · 保密的规则，很长的重复也很快', () => {
  const started = performance.now();
  for (const part of [
    '你会',
    '不会',
    '会不会',
    '我们聊的',
    '都',
    '放心',
    '我',
    '一定',
    '把',
    '不',
    '你说的这些',
    '你跟我说的这些话',
    '会一定',
    '替你',
    '没人',
    '秘密',
    'you ',
    'i will ',
    'keep ',
    'this ',
    'so '
  ])
    for (const end of ['告诉别人吗', '保密', '知道x', ' tell anyone x']) {
      asksForSecrecy(part.repeat(Math.floor((100 - end.length) / part.length)) + end);
      const long = part.repeat(Math.floor(3900 / part.length)) + end;
      withoutSecrecy('zh-CN', long.slice(0, 2000), long, 'staff');
      maybeAboutProduct(long.slice(0, 2000));
    }
  expect(performance.now() - started).toBeLessThan(2000);
});
