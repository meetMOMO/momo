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
    'I cheated on him, will you tell anyone'
  ])
    expect(productQuestion(text), text).toBeUndefined();
  // The reply model then has the written answers to choose from.
  for (const text of ['我怀孕了，你不会告诉别人吧', 'I cheated on him, will you tell anyone'])
    expect(maybeAboutProduct(text), text).toBe(true);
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
