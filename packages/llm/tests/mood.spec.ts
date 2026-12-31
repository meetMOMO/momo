import { expect, test } from 'vitest';
import { voiceMoods } from '@meetmomo/momo-contract';
import type { Prompt } from '@meetmomo/momo-core';
import { conversation, prepareDraft } from '../dist/index.js';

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

test('021 · 听起来低落时不追问、不说都挺好；问问题时回答照旧', () => {
  const heard: Prompt = { ...base, input: '没事，就这样吧', mood: 'sad', mode: 'listen' };
  expect(prepareDraft(heard, '嗯，这样也挺好。我在。你今天过得怎么样？')).toBe('我在。');
  expect(prepareDraft(heard, '你是不是有点失落？')).toBe('我在听，你慢慢说。');
  // 去掉追问后只剩重复对方的话时，补一句让对方知道有人在听，下一次换一句。
  const absent = { ...heard, input: '他今天没来' };
  const first = prepareDraft(absent, '嗯，他今天没来啊。你好像有点失落？');
  expect(first).toBe('嗯，他今天没来啊。我在听，你慢慢说。');
  const history = [{ input: '他今天没来', reply: first }];
  expect(prepareDraft({ ...absent, history }, '嗯，他今天没来啊。')).toBe('嗯，他今天没来啊。你接着说。');
  expect(prepareDraft({ ...absent, mood: undefined }, '嗯，他今天没来。')).toBe('嗯，他今天没来。');
  const english: Prompt = { ...heard, language: 'en', input: 'He did not come today' };
  expect(prepareDraft(english, 'He did not come today. Are you sad?')).toBe(
    'He did not come today. I’m listening. Take your time.'
  );
  const asked: Prompt = { ...base, input: '这本书怎么样？', mood: 'sad', mode: 'chat' };
  expect(prepareDraft(asked, '真不错，写得很细。')).toBe('真不错，写得很细。');
  expect(prepareDraft({ ...base, input: '没事，就这样吧' }, '嗯，这样也挺好。')).toBe('嗯，这样也挺好。');
});
