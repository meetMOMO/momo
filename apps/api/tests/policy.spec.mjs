import { test, expect } from 'vitest';
import { advance, baseline, emotion, halfLife, localReply } from '../dist/chat/policy.js';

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
