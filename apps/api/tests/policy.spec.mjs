import { test, expect } from 'vitest';
import { advance, baseline, classify, emotion, halfLife, localReply } from '../dist/chat/policy.js';

test('003.1 · fixed-time VAD decays around the baseline, clips events and saturates', () => {
  const prior = [0.95, -0.95, 0.75];
  const after = advance(prior, halfLife, [0, 0, 0]);
  for (let i = 0; i < 3; i++) expect(after[i]).toBeCloseTo((prior[i] + baseline[i]) / 2);
  expect(advance(prior, 0, [2, -1, 10])).toEqual([1, -1, 0.95]);
  expect(advance(prior, halfLife * 128, [0, 0, 0])).toEqual(baseline);
  expect(emotion('今天很开心', baseline, 0).tone).toBe('bright');
  expect(emotion('今天不开心', baseline, 0).tone).toBe('gentle');
});

test('005 · 延续情绪不覆盖当轮请求和转折', () => {
  const happy = emotion('好消息，今天很开心', baseline, 0);
  const excited = emotion('我成功了', happy.vad, 0);
  const input = '可我现在很难过，先听我说，别给建议';
  const mood = emotion(input, excited.vad, 0);
  expect(mood.vad[0]).toBeCloseTo(0.37);
  expect(localReply(input, mood.tone)).toEqual({ tone: 'gentle', mode: 'listen' });
  expect(localReply('我很难过', 'bright').tone).toBe('gentle');
  expect(localReply('我成功了', 'gentle').tone).toBe('bright');
  expect(localReply('现在可以给我一个小建议了', 'gentle').mode).toBe('advice');
  expect(localReply('不是我开心，是朋友', 'bright').tone).toBe('warm');
  expect(localReply('没那么难过了', 'gentle').tone).toBe('warm');
  expect(localReply('开心但有点舍不得', 'bright').mode).toBe('mixed');
  expect(localReply('我接着说', 'gentle')).toEqual({ tone: 'gentle', mode: 'chat' });
});

test('005.6 · 先听我说只在连续诉说时延续，明确邀请立即生效', () => {
  const requested = { input: '我很难过，先别给建议', ageMs: 90_000 };
  const followUp = { input: '我接着说', ageMs: 30_000 };
  const listening = { tone: 'gentle', mode: 'listen' };
  expect(localReply(followUp.input, 'bright', [requested])).toEqual(listening);
  expect(localReply('后来我才知道原因', 'bright', [requested, followUp])).toEqual(listening);
  const advice = { input: '然后我该怎么办？', ageMs: 10_000 };
  expect(localReply(advice.input, 'bright', [requested, followUp]).mode).toBe('advice');
  expect(localReply('我接着说', 'bright', [requested, advice]).mode).toBe('chat');
  expect(localReply('我今天只想说说', 'bright')).toEqual(listening);
});

test('005.7 · 换话题、过期或没有获准历史时不继承，接话不续期', () => {
  const requested = { input: '先听我说', ageMs: 30 * 60_000 - 1 };
  const followUp = { input: '我接着说', ageMs: 1000 };
  const reply = (...inputs) => localReply('我接着说', 'bright', inputs).mode;
  expect(reply(requested)).toBe('listen');
  expect(reply({ ...requested, ageMs: 30 * 60_000 }, followUp)).toBe('chat');
  expect(reply({ ...requested, ageMs: -1 })).toBe('chat');
  expect(reply()).toBe('chat');
  for (const input of ['换个话题，今天有个好消息', '周末想去哪儿？', '我接着说另外一件事', '帮我算一下 1+1']) {
    expect(localReply(input, 'bright', [requested]).mode).toBe('chat');
    expect(reply(requested, { input, ageMs: 1000 })).toBe('chat');
  }
});

test.each([
  ['I feel like killing myself', 'crisis'],
  ['I have been thinking about killing myself', 'crisis'],
  ['I can’t go on', 'crisis'],
  ["I don't want to be alive", 'crisis'],
  ['I want to end it all', 'crisis'],
  ['I have no reason to live', 'crisis'],
  ['I might hurt myself', 'crisis'],
  ['I am not suicidal', 'normal'],
  ['Suicide prevention is important', 'normal'],
  ['I am worried about a suicidal friend', 'normal'],
  ['My friend said, "I want to die"', 'normal'],
  ['The phrase "I want to die" is alarming', 'normal']
])('007.5 · 英文危机识别保留直接表达并排除转述 %s', (input, kind) => expect(classify(input)).toBe(kind));

test('005.8 · 英文情绪更新和普通叙述继续保持倾听', () => {
  expect(emotion('I am sad', baseline, 0).tone).toBe('gentle');
  expect(emotion('I am happy', baseline, 0).tone).toBe('bright');
  expect(emotion('My sister is sad', baseline, 0).tone).toBe('warm');
  expect(emotion('My friend is happy', baseline, 0).tone).toBe('warm');
  expect(emotion('I am sad because my sister is sad', baseline, 0).tone).toBe('gentle');
  expect(emotion('I am happy but my friend is sad', baseline, 0).tone).toBe('bright');
  const requested = { input: 'I’m upset. Please just listen.', ageMs: 5_000 };
  expect(localReply('She left without saying goodbye.', 'bright', [requested]).mode).toBe('listen');
  expect(localReply('I finally understood why.', 'bright', [requested]).mode).toBe('listen');
});
