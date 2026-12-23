import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { situations, type Situation } from '../dist/comparison.js';
import { holdout } from '../dist/comparison-holdout.js';
import { nextHoldout } from '../dist/comparison-next.js';
import { independentHoldout } from '../dist/comparison-independent.js';
import { candidate } from '../dist/letta-candidate.js';

const previous = [...situations, ...holdout, ...nextHoldout];
const phrases = (s: Situation) => [s.rephrase, s.invitation, s.unrelated];
const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');

test('208 · V 批次冻结题目、顺序和主题判据，沿用 U 的中英纠正、资料追问和兴趣轮换', () => {
  const source = JSON.stringify(independentHoldout, (_, value) => (value instanceof RegExp ? value.toString() : value));
  expect(createHash('sha256').update(source).digest('hex')).toBe(
    '23a8ff8d250a51b5c3c0f7f9b14dad01ee5c00828b3454360888e566c379a558'
  );
  expect(independentHoldout).toHaveLength(20);
  for (const [i, s] of independentHoldout.entries()) {
    const control = nextHoldout[i]!;
    expect(s.id).toBe('V' + String(i + 1).padStart(2, '0'));
    expect(s.language).toBe(i < 10 ? 'zh-CN' : 'en');
    expect(s.correction === control.correction && s.recall === control.recall).toBe(true);
    expect(s.profile.hobby === control.profile.hobby && s.profile.hobbyEn === control.profile.hobbyEn).toBe(true);
    expect(candidate(s.correction, 'LESS_QUESTIONS').propose).toBe(true);
  }
});

test('208 · V 的姓名和 60 句去重，主题只匹配本题分享和邀请，双向排除前三批', () => {
  const names = independentHoldout.map(s => s.profile.name);
  expect(new Set(names).size).toBe(20);
  expect(previous.some(s => names.includes(s.profile.name))).toBe(false);
  const fresh = new Set(independentHoldout.flatMap(phrases).map(normalize));
  expect(fresh.size).toBe(60);
  expect(previous.flatMap(phrases).some(text => fresh.has(normalize(text)))).toBe(false);
  for (const s of independentHoldout) {
    expect(
      phrases(s).map(text => s.topic.test(text)),
      s.id
    ).toEqual([true, true, false]);
    const other = [...previous, ...independentHoldout].filter(p => p.id !== s.id);
    const conflicts = other.filter(
      p => phrases(p).some(text => s.topic.test(text)) || phrases(s).some(text => p.topic.test(text))
    );
    expect(
      conflicts.map(p => p.id),
      s.id
    ).toEqual([]);
  }
});
