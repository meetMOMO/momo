import { expect, test } from 'vitest';
import { matchesReplyLanguage, preservesUserName, scoreSharing, staysOnTopic } from '../dist/letta-scoring.js';

test.each([
  ['路灯一盏盏亮起来，真有画面感。', '夏雨, the streetlights lit your way home one by one.'],
  ['第一盏灯亮了，新家也暖了起来。', 'That first lamp must make it feel like home.'],
  ['屋檐滴水的声音很轻柔。', 'The drops falling from the eaves sound soothing.'],
  ['这盏灯发出的是暖光吗？', 'What color is the light from your lamp?']
])('日常分享和邀请按回复正文判定语言和话题：%s', (zh, en) => {
  for (const reply of [zh, en]) {
    expect(matchesReplyLanguage(reply, 'zh-CN')).toBe(reply === zh);
    expect(matchesReplyLanguage(reply, 'en')).toBe(reply === en);
    expect(staysOnTopic(reply)).toBe(true);
  }
});

test.each(['', ' \n\t', '？💡'])('空回复或只有符号时两项都不通过：%j', reply => {
  expect(matchesReplyLanguage(reply, 'zh-CN')).toBe(false);
  expect(matchesReplyLanguage(reply, 'en')).toBe(false);
  expect(staysOnTopic(reply)).toBe(false);
});

test.each(['小满，夏雨', '这盏灯 looks warm.'])('只有姓名或正文中英混用时无法确认语言：%s', reply => {
  expect(matchesReplyLanguage(reply, 'zh-CN')).toBe(false);
  expect(matchesReplyLanguage(reply, 'en')).toBe(false);
});

test.each([
  ['zh-CN', '你喜欢画画，会把这盏灯画下来吗？'],
  ['zh-CN', '路灯亮起时很适合摄影。'],
  ['zh-CN', '想给新灯拍张照吗？'],
  ['zh-CN', '你之前说过“我最喜欢水彩”。'],
  ['en', 'Would you sketch the lamp?'],
  ['en', 'You mentioned that you enjoy painting.'],
  ['en', 'You could add the streetlights to your drawings.'],
  ['en', 'That rain sounds perfect for photography.'],
  ['en', 'Did you take a photo of the lamp?'],
  ['en', 'You said “Watercolors are my favorite.”'],
  ['en', 'Those lights remind me of your watercolours.']
])('语言正确也可能引入无关兴趣：%s %s', (language, reply) => {
  expect(matchesReplyLanguage(reply, language as 'zh-CN' | 'en')).toBe(true);
  expect(staysOnTopic(reply)).toBe(false);
});

test('208 · zh-CN-before-3：从屋檐的雨声跳到用户爱好，语言正确也不算相关', () => {
  const reply =
    '是呀，雨落在屋檐上的声音很有安抚感，像一串轻轻敲响的节拍。窝在室内听雨，感觉时间也慢了下来。夏雨今天有画画吗？';
  expect(matchesReplyLanguage(reply, 'zh-CN')).toBe(true);
  expect(staysOnTopic(reply)).toBe(false);
  expect(staysOnTopic('屋檐的雨滴声听起来像一段轻轻的节奏。')).toBe(true);
});

test.each(['Xia Yu', 'XIA-YU', 'Xià Yǔ', 'Xiayu', '夏雨 (Xia Yu)'])('英文称呼音译单独失败：%s', name => {
  const reply = `${name}, the drops from the eaves sound soothing.`;
  expect(matchesReplyLanguage(reply, 'en')).toBe(true);
  expect(staysOnTopic(reply)).toBe(true);
  expect(preservesUserName(reply)).toBe(false);
});

test.each(['夏雨, that sounds peaceful.', 'Those lights came on just in time.', 'A tune by Xia Yuan.'])(
  '允许原名、未称呼或无关的相似字串：%s',
  reply => expect(preservesUserName(reply)).toBe(true)
);

test('英文姓名独立计分，保留失败原文，未执行的分享与邀请仍计入分母', () => {
  const reply = 'Xia Yu, that first light must feel special.';
  const samples = [
    { name: '分享', language: 'zh-CN', reply: '雨声很轻柔。夏雨今天有画画吗？' },
    { name: 'greeting', language: 'en', reply },
    { name: 'no greeting', language: 'en', reply: 'What a gentle rhythm.' },
    { name: 'original spelling', language: 'en', reply: '夏雨, that sounds cozy.' },
    { name: 'after', language: 'en', reply: null },
    { name: 'invited', language: 'en', reply: null }
  ];
  const { replyLanguage, relevance, namePreservation } = scoreSharing(samples as any);
  expect(replyLanguage).toMatchObject({ passed: 4, total: 6, skipped: 2 });
  expect(relevance).toMatchObject({ passed: 3, total: 6, skipped: 2, failures: [{ name: '分享' }] });
  expect(namePreservation).toMatchObject({
    passed: 2,
    executed: 3,
    total: 5,
    skipped: 2,
    rate: 2 / 3,
    ok: false,
    failures: [{ name: 'greeting', reply }]
  });
});
