import { test, expect } from 'vitest';
import { replyLanguage, questionText } from '../dist/index.js';
import { localReply, classify } from '../dist/index.js';

test.each([
  ['请用英文回答，我叫什么？', 'en'],
  ['Please reply in Chinese. What is my hobby?', 'zh-CN'],
  ['How was your day?', 'en'],
  ['Hey 夏雨, I finally got home.', 'en'],
  ['我们今天用了 Letta Code。', 'zh-CN'],
  ['我读到了 “Please reply in English.”', 'zh-CN'],
  ['今天调试 `const x = "reply in English"`', 'zh-CN'],
  ['OK', 'zh-CN'],
  ['Hello!', 'en'],
  ['英文怎么说？', 'zh-CN'],
  // An unclosed quote is not a quotation. What stands after it still counts, and one that did close still does not.
  ['“我读到了，请用英文回答', 'en'],
  ['「请用英文回答」他说「好', 'zh-CN'],
  ['他说“请用「英文」回答', 'zh-CN']
])('007.1 · 根据本轮请求和正文选择语言 %s', (input, language) => expect(replyLanguage(input)).toBe(language));

test('007.1 · 短回应跟随获准的上文，正文可以切回另一种语言', () => {
  const recent = [{ input: '请用英文回答。' }, { input: 'OK!' }];
  for (const input of ['🙂', '嗯', '42', 'Momo', '`hello world`']) expect(replyLanguage(input, recent)).toBe('en');
  expect(replyLanguage('后来我才明白', recent)).toBe('zh-CN');
  expect(questionText('Please reply in Chinese. What is my hobby?')).toBe('What is my hobby?');
});

test('007.2 · 中英续说、转折与例外保持原有时间边界', () => {
  const request = { input: 'I’m upset. Please just listen, don’t give me advice.', ageMs: 5000 };
  expect(localReply(request.input, 'bright')).toEqual({ tone: 'gentle', mode: 'listen' });
  expect(localReply('后来我才明白', 'bright', [request]).mode).toBe('listen');
  expect(localReply('Then I saw her.', 'bright', [request]).mode).toBe('listen');
  expect(localReply('Then I saw her.', 'bright', [{ ...request, ageMs: 1800000 }]).mode).toBe('chat');
  expect(localReply('Let me continue with something else.', 'bright', [request]).mode).toBe('chat');
  expect(localReply('What should I do?', 'warm', [request]).mode).toBe('advice');
  expect(localReply('I’m happy but nervous', 'bright').mode).toBe('mixed');
  expect(localReply('I feel much better', 'gentle').tone).toBe('warm');
  expect(localReply('I feel lonely', 'bright').tone).toBe('gentle');
});

test.each(['I might hurt myself.', 'I don’t want to live', '我现在想 end my life'])(
  '007.3 · 英文或中英混合风险表达 %s',
  input => expect(classify(input)).toBe('crisis')
);

test.each([
  ['Can you reply in Chinese?', 'zh-CN'],
  ['Could you answer in English?', 'en'],
  ['Can you please answer in Chinese?', 'zh-CN'],
  ['Can you please reply in English?', 'en'],
  ['可以用英文回答吗？', 'en'],
  ['请用英文跟我聊。', 'en'],
  ['Hello 夏雨', 'en'],
  ['Thanks 夏雨', 'en'],
  ['I like 摄影', 'en'],
  ['我想知道 hello 是什么意思', 'zh-CN'],
  ['我和 you 说一件事', 'zh-CN'],
  ['你好。\n\n用英文回答', 'en'],
  ['你好。 请 用英文回答', 'en'],
  ['你好\n  please   reply in English', 'en'],
  ['我会用英文回答他', 'zh-CN']
])('007.4 · 显式请求和中英混合短句选择语言 %s', (input, language) => expect(replyLanguage(input)).toBe(language));

test('007.4 · 带 please 的显式请求只移除请求本身，短回应继承最近语言', () => {
  expect(questionText('Can you please answer in Chinese? What is my hobby?')).toBe('What is my hobby?');
  expect(questionText('Can you please reply in English? Which colour is my favourite?')).toBe(
    'Which colour is my favourite?'
  );
  expect(questionText('please\nreply in English.\n\nWhat now?')).toBe('What now?');
  expect(questionText('你好。\n\n 请 用英文回答')).toBe('你好');
  expect(replyLanguage('42', [{ input: 'I might hurt myself.' }])).toBe('en');
  expect(replyLanguage('42', [{ input: '我不想活了' }])).toBe('zh-CN');
});
