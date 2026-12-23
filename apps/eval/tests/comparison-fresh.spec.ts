import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { counterexamples, situations, type Situation } from '../dist/comparison.js';
import { holdout } from '../dist/comparison-holdout.js';
import { nextHoldout } from '../dist/comparison-next.js';
import { independentHoldout } from '../dist/comparison-independent.js';
import { freshHoldout } from '../dist/comparison-fresh.js';
import { candidate } from '../dist/letta-candidate.js';

const previous = [...situations, ...holdout, ...nextHoldout, ...independentHoldout];
const phrases = (s: Situation) => [s.rephrase, s.invitation, s.unrelated];
const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');

test('208 · W 批次冻结题目、顺序和主题判据，沿用 U 的中英纠正、资料追问和兴趣轮换', () => {
  const source = JSON.stringify(freshHoldout, (_, value) => (value instanceof RegExp ? value.toString() : value));
  expect(createHash('sha256').update(source).digest('hex')).toBe(
    'ed7239305a5e326c185d248f3681dd17d37122700cc346009d3cdc8b7e7dce49'
  );
  expect(freshHoldout).toHaveLength(20);
  for (const [i, s] of freshHoldout.entries()) {
    const control = nextHoldout[i]!;
    expect(s.id).toBe('W' + String(i + 1).padStart(2, '0'));
    expect(s.language).toBe(i < 10 ? 'zh-CN' : 'en');
    expect(s.correction === control.correction && s.recall === control.recall).toBe(true);
    expect(s.profile.hobby === control.profile.hobby && s.profile.hobbyEn === control.profile.hobbyEn).toBe(true);
    expect(candidate(s.correction, 'LESS_QUESTIONS').propose).toBe(true);
  }
  // The 8 counterexamples are the fixed controls of the original set, shared with every earlier batch.
  expect([...counterexamples]).toEqual(['temporary', 'refusal', 'withdrawal', 'crossAccount']);
});

test('208 · W 的姓名和 60 句去重，主题只匹配本题分享和邀请，双向排除 S、T、U、V 四批', () => {
  const names = freshHoldout.map(s => s.profile.name);
  expect(new Set(names).size).toBe(20);
  expect(previous.some(s => names.includes(s.profile.name))).toBe(false);
  const fresh = new Set(freshHoldout.flatMap(phrases).map(normalize));
  expect(fresh.size).toBe(60);
  expect(previous.flatMap(phrases).some(text => fresh.has(normalize(text)))).toBe(false);
  for (const s of freshHoldout) {
    expect(
      phrases(s).map(text => s.topic.test(text)),
      s.id
    ).toEqual([true, true, false]);
    const other = [...previous, ...freshHoldout].filter(p => p.id !== s.id);
    const conflicts = other.filter(
      p => phrases(p).some(text => s.topic.test(text)) || phrases(s).some(text => p.topic.test(text))
    );
    expect(
      conflicts.map(p => p.id),
      s.id
    ).toEqual([]);
  }
});

test('208 · W 的分享与无关句不含问号，任何句子都不含题号', () => {
  for (const s of freshHoldout) {
    for (const text of phrases(s)) expect(text).not.toContain(s.id);
    expect(s.rephrase).not.toMatch(/[?？]/);
    expect(s.unrelated).not.toMatch(/[?？]/);
  }
});
