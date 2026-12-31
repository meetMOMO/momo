import { expect, test } from 'vitest';
import { voiceMoods } from '@meetmomo/momo-contract';
import type { Prompt } from '@meetmomo/momo-core';
import { conversation } from '../dist/index.js';

// MOMO-US-021 · what the model that writes the reply is told about the voice. Whether it follows is a separate live check.
const base: Prompt = { persona: 'test-persona', tone: 'gentle', context: [], input: '没事', language: 'zh-CN' };
const system = (prompt: Partial<Prompt> = {}) => conversation({ ...base, ...prompt })[0]!.content;

test('021 · 写明是从声音猜的、以话为准、不主动说破；打字和平静的声音不加任何说明', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    const plain = system({ language });
    expect(system({ language, mood: 'neutral' })).toBe(plain);
    const added = voiceMoods.filter(mood => mood !== 'neutral').map(mood => system({ language, mood }));
    expect(new Set(added).size).toBe(6);
    for (const text of added) {
      expect(text.startsWith(plain)).toBe(true);
      const rule = text.slice(plain.length);
      expect(rule).toMatch(language === 'en' ? /guess.*words come first.*Do not announce/ : /猜的.*为准.*不要主动说/);
    }
  }
  expect(system({ mood: 'sad' })).toContain('声音听起来有些低落');
  // 听成生气也可能是高兴，这时不提安慰的话。
  expect(system({ mood: 'angry' })).toMatch(/可能是生气，也可能是高兴或惊讶.*不安慰也不庆祝/);
  expect(system({ mood: 'angry' })).not.toContain('想说的时候你会听');
  // The user's own message stays as it was said.
  expect(conversation({ ...base, mood: 'sad' }).at(-1)).toEqual({ role: 'user', content: '没事' });
});
