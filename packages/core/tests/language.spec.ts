import { readFileSync, readdirSync } from 'node:fs';
import { test, expect } from 'vitest';
import { replyLanguage, questionText } from '../dist/index.js';
import { localReply, classify, simplified } from '../dist/index.js';
import { inHongKong, inTaiwan } from './traditional.ts';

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

test('繁体字 · 读成规则认识的字，一个字还是一个字', () => {
  for (const [text, read] of [
    ['當初出來時，家裡的藥麼', '当初出来时，家里的药么'],
    ['頭髮乾了，發了一隻，樹幹', '头发干了，发了一只，树干'],
    ['她後來為什麼沒關係', '她后来为什么没关系'],
    ['災難、遺憾、憂鬱、輸贏、諮詢、蕁麻疹', '灾难、遗憾、忧郁、输赢、咨询、荨麻疹'],
    // Hong Kong writes some of them in another way.
    ['甚麼説話，麪包、衞生、裏面、牀上', '什么说话，面包、卫生、里面、床上'],
    // The same character stands for another one in some words.
    ['計畫把聊天紀錄和帳號刪掉', '计划把聊天记录和账号删掉'],
    ['畫畫的紀錄片，蚊帳和帳篷', '画画的纪录片，蚊帐和帐篷'],
    ['身分證、覆診、他回覆了', '身份证、复诊、他回复了'],
    ['他想永遠沈睡，我姓沈', '他想永远沉睡，我姓沈'],
    ['我反覆想著，反反覆覆，回覆和答覆', '我反复想着，反反复复，回复和答复'],
    ['覆蓋、顛覆、覆水難收', '覆盖、颠覆、覆水难收'],
    ['日誌、雜誌，他叫誌明', '日志、杂志，他叫誌明'],
    ['昇職了，陳昇也甦醒了', '升职了，陈昇也苏醒了'],
    // And is right as it is in others.
    ['乾隆年間著名的名著，不乾淨，看著名單', '乾隆年间著名的名著，不干净，看着名单'],
    ['慰藉不是藉口，皇后以後', '慰藉不是借口，皇后以后'],
    ['摔跤、俱乐部、大阪、哪吒', '摔跤、俱乐部、大阪、哪吒'],
    // 沈 is a name and a city far more often than 沉.
    ['小沈睡着了，和老沈痛快地玩', '小沈睡着了，和老沈痛快地玩'],
    ['取消沈阳的行程，取消沈悦的提醒', '取消沈阳的行程，取消沈悦的提醒']
  ] as const) {
    expect(simplified(text)).toBe(read);
    expect(simplified(text)).toHaveLength(text.length);
  }
});

// The other way round, for every sentence of the lists beside this file.
test('繁体字 · 台湾和香港的写法都读回原来的句子', () => {
  const lists = readdirSync(import.meta.dirname).filter(name => name.endsWith('.json'));
  const sentences = lists.flatMap(name =>
    [...readFileSync(`${import.meta.dirname}/${name}`, 'utf8').matchAll(/"(?:[^"\\]|\\.)*"/g)].map(([text]) => text)
  );
  expect(sentences.length).toBeGreaterThan(5000);
  for (const write of [inTaiwan, inHongKong])
    expect(sentences.filter(text => simplified(write(text)) !== simplified(text))).toEqual([]);
  expect(inTaiwan('头发很干净，看着聊天记录，计划和老板去吃面')).toBe('頭髮很乾淨，看著聊天紀錄，計畫和老闆去吃麵');
  expect(inHongKong('为什么说床里面没关系')).toBe('爲甚麼説牀裏面沒關係');
});

test.each([
  ['今天的meeting开得我 totally speechless 老板一直在讲my performance', 'zh-CN'],
  ['hi momo 今天好累啊 不想上班', 'zh-CN'],
  ['what the hell 今天又加班到十点半 我真的服了', 'zh-CN'],
  ['i人今天又被拉去 team building 了 救命', 'zh-CN'],
  ['I live in 杭州市西湖区文三路', 'en'],
  ['Can you teach me 怎么做红烧肉好吃', 'en'],
  ['I met 陈小雨 and 李思远 at 西湖', 'en']
])('007.6 · 大半是中文的话夹着英文，照样用中文回答 %s', (input, language) =>
  expect(replyLanguage(input)).toBe(language)
);
