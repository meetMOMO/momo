import { test, expect } from 'vitest';
import { advance, baseline, emotion, halfLife } from '../dist/chat/policy.js';

test('003.1 · fixed-time VAD decays around the baseline, clips events and saturates', () => {
  const prior = [0.95, -0.95, 0.75];
  const after = advance(prior, halfLife, [0, 0, 0]);
  for (let i = 0; i < 3; i++) expect(after[i]).toBeCloseTo((prior[i] + baseline[i]) / 2);
  expect(advance(prior, 0, [2, -1, 10])).toEqual([1, -1, 0.95]);
  expect(advance(prior, halfLife * 128, [0, 0, 0])).toEqual(baseline);
  expect(emotion('今天很开心', baseline, 0).tone).toBe('bright');
  expect(emotion('今天不开心', baseline, 0).tone).toBe('gentle');
});
