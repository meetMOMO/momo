import { expect, test, vi } from 'vitest';
import { forbidden } from '../server-e2e/forbidden.ts';
import type { Wording } from '../src/server-build.ts';

// MOMO-US-401 AC4, AC5 and MOMO-US-408 AC7. The wording of the server build, checked as data: tests run the
// developer build, so each table is taken together with its server changes.
// Some page modules read the address once at import.
vi.stubGlobal('window', { location: { pathname: '/local' } });
const { onServer, forBuild } = await import('../src/server-build.ts');
const { uiWording } = await import('../src/i18n.tsx');
const { accountWording } = await import('../src/account-copy.ts');
const { protectionWording } = await import('../src/protection-copy.ts');
const { onboardingWording } = await import('../src/onboarding-copy.ts');
const { signupCopy } = await import('@meetmomo/momo-wording');
const { voiceWording } = await import('../src/voice-input.tsx');
const { agentWording } = await import('../src/agent-panel.tsx');
const { voicePickerCopy } = await import('../src/voice-picker.tsx');
const { guideWording } = await import('../src/phrase-guide.tsx');
const { guideSections, guideNotes, phraseGuide } = await import('../src/phrase-guide-data.ts');
const { feedbackCopy } = await import('../src/feedback-copy.ts');
const { channelsCopy } = await import('../src/channels.tsx');
const { memoryCopy, deletionSummary } = await import('../src/memory-panel.tsx');
const { peopleCopy } = await import('../src/people-panel.tsx');
const { pendingCopy } = await import('../src/pending-notice.tsx');
const { openingCopy } = await import('@meetmomo/momo-wording');
const { notFoundCopy } = await import('../src/not-found.tsx');
const { petCopy } = await import('../src/pet/copy.ts');
const { parseModels, modelLabel } = await import('../src/model-picker.tsx');

const languages = ['zh-CN', 'en'] as const;
const unchanged = <T>(table: T): Wording<T> => ({ table, server: {} });
// Each table with the fields the server build never renders: the simulated chat, registration, the model status of
// the developer stack and voiceprint.
const tables: Record<string, { wording: Wording<any>; unused?: RegExp }> = {
  ui: {
    wording: uiWording,
    unused:
      /^(testAccount|testPassword|syntheticIntro|syntheticEmpty|syntheticPlaceholder|syntheticAssistant|simulated|loginFailed|createAccount|firstUse|existingAccount|accountUsed|realModel|localModel|localModelRunning|modelMissing|modelOffline)$/
  },
  account: { wording: accountWording },
  signup: { wording: unchanged(signupCopy) },
  protection: { wording: protectionWording },
  onboarding: { wording: onboardingWording, unused: /^where\.synthetic$/ },
  voice: { wording: voiceWording, unused: /^(speaker|verifiedNotice$)/ },
  agent: { wording: agentWording, unused: /^syntheticDescription$/ },
  voicePicker: { wording: unchanged(voicePickerCopy) },
  guide: { wording: guideWording, unused: /^hints\.personal$/ },
  feedback: { wording: unchanged(feedbackCopy) },
  channels: { wording: unchanged(channelsCopy), unused: /^(speaker|identity)/ },
  memory: { wording: unchanged(memoryCopy), unused: /^localVoiceBound$/ },
  people: { wording: unchanged(peopleCopy), unused: /^localVoiceBound$/ },
  opening: { wording: unchanged(openingCopy) },
  pending: { wording: unchanged(pendingCopy) },
  notFound: { wording: unchanged(notFoundCopy) },
  pet: { wording: unchanged(petCopy) }
};
const shape = (value: unknown): unknown =>
  typeof value !== 'object' || value === null
    ? typeof value
    : Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]));
// Every text a table can produce, with its dotted path. Wording functions are called with stand-in values.
function texts(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') return texts(value([2], 3, 4), path);
  return Object.entries(value as object).flatMap(([key, inner]) => texts(inner, path ? `${path}.${key}` : key));
}

test('both languages of the server wording change the same fields and carry the same fields', () => {
  for (const [name, { wording }] of Object.entries(tables)) {
    const server = wording.server as Record<string, unknown>;
    expect(shape(server.en), name).toEqual(shape(server['zh-CN']));
    const shown = onServer(wording) as Record<string, unknown>;
    expect(shape(shown.en), name).toEqual(shape(shown['zh-CN']));
    for (const [path, text] of texts(shown)) expect(text.trim(), `${name} ${path}`).not.toBe('');
  }
});

test('nothing a server page can show speaks of the developer stack', () => {
  for (const [name, { wording, unused }] of Object.entries(tables)) {
    const shown = onServer(wording) as Record<string, unknown>;
    for (const language of languages)
      for (const [path, text] of texts(shown[language]))
        if (!unused?.test(path)) expect(text, `${name} ${language} ${path}`).not.toMatch(forbidden);
  }
});

test('the server phrase guide keeps every phrase that works there and drops the developer instructions', () => {
  const server = guideSections(true);
  const phrases = (sections: typeof phraseGuide) =>
    sections.flatMap(section => section.rules.flatMap(rule => [...rule.hits, ...(rule.misses ?? [])].map(p => p.text)));
  // What only an understanding model catches is left out until a fingerprint passes evaluation (story 209).
  const works = phraseGuide.filter(section => !section.needs.includes('intentModel'));
  expect(works).toHaveLength(phraseGuide.length - 1);
  expect(phrases(server)).toEqual(phrases(works));
  for (const need of ['personal', 'intentModel'] as const)
    expect(server.flatMap(section => section.needs)).not.toContain(need);
  const copies: { 'zh-CN': string; en: string }[] = [...guideNotes];
  for (const section of server) {
    copies.push(section.title, section.summary);
    for (const rule of section.rules) {
      copies.push(rule.title, rule.effect);
      for (const phrase of [...rule.hits, ...(rule.misses ?? [])]) if (phrase.note) copies.push(phrase.note);
    }
  }
  for (const copy of copies)
    for (const language of languages) {
      expect(copy[language].trim()).not.toBe('');
      // Example phrases aside, the guide's own words. “本机” and the like never appear in them.
      expect(copy[language]).not.toMatch(forbidden);
    }
  // The developer guide is untouched.
  expect(guideSections(false)).toBe(phraseGuide);
});

test('a server is described as storing the data itself and as sending messages to an outside model', () => {
  const ui = onServer(uiWording);
  expect(ui['zh-CN'].localIntro).toMatch(/Momo 的服务器.*外部模型服务.*消息.*发给它/);
  expect(ui.en.localIntro).toMatch(/Momo’s server.*external model service.*your message/);
  // The login page cannot know which service is configured.
  for (const language of languages) expect(ui[language].localIntro).not.toMatch(/阿里|百炼|OpenAI|Alibaba/);
  const forgot = onServer(accountWording);
  // The recovery code first (MOMO-US-509). Whether staff can still help depends on the debug switch, so no promise.
  expect(forgot['zh-CN'].forgot.lines.join('')).toMatch(/恢复码.*设新口令.*联系邀请你的人.*可能就找不回来/);
  expect(forgot.en.forgot.lines.join(' ')).toMatch(/recovery code.*new password.*invited you.*may be gone/);
  const complaints = onServer(protectionWording);
  expect(complaints['zh-CN'].panel.localNote).toMatch(/会看投诉和申诉.*在这里答复你.*不会实时回复/);
  expect(complaints.en.panel.localNote).toMatch(/read complaints.*answer you here.*nobody replies in real time/i);
  const onboarding = onServer(onboardingWording);
  expect(onboarding['zh-CN'].where.local).toBe('Momo 服务器的数据库');
  expect(onboarding['zh-CN'].scope).toMatch(/外部模型服务/);
  expect(onboarding.en.scope).toMatch(/external model service/);
});

test('the developer build keeps its wording, and the server build switches the address and the API', async () => {
  expect(forBuild(protectionWording)).toBe(protectionWording.table);
  vi.stubEnv('MODE', 'server');
  vi.stubGlobal('window', { location: { pathname: '/' } });
  vi.resetModules();
  const api = await import('../src/chat-api.ts');
  expect([api.localChat, api.chatPath, api.petPath, api.chatApi]).toEqual([true, '/c', '/pet', '/api/local']);
  const copy = await import('../src/protection-copy.ts');
  expect(copy.protectionCopy.en.panel.localNote).toBe(onServer(protectionWording).en.panel.localNote);
  vi.unstubAllEnvs();
  vi.stubGlobal('window', { location: { pathname: '/local' } });
  vi.resetModules();
});

test('MOMO-US-408 · an external reply model is read, labelled and takes the place of an offline local model', () => {
  const external = { provider: 'external', model: 'qwen-plus-character', state: 'ready', warmup: true } as const;
  expect(parseModels({ ...external, options: [external] })).toEqual({ primary: external, options: [external] });
  const local = { provider: 'ollama', model: 'qwen3:8b', state: 'offline' } as const;
  expect(parseModels({ ...external, options: [local, external] })?.options).toEqual([external]);
  expect(modelLabel('zh-CN', external)).toBe('外部 · qwen-plus-character');
  expect(modelLabel('en', external)).toBe('External · qwen-plus-character');
});

test('MOMO-US-408 AC7 · content sent to an outside service is never reported as cleaned up', () => {
  const stages = [
    { operation: 'online', state: 'done', overdue: false },
    { operation: 'external', state: 'done', overdue: false }
  ] as const;
  const result = { disabled: true as const, complete: true, stages: [...stages] };
  const render = (language: 'zh-CN' | 'en', retained?: ('openai' | 'aliyun' | 'minimax' | 'external')[]) =>
    deletionSummary({ ...result, retained }, language).join('\n');

  const plain = render('zh-CN');
  expect(plain).toContain('删除已完成');
  expect(plain).toContain('外部副本 · 已核验');
  expect(plain).not.toContain('发给过');
  expect(render('zh-CN', [])).toBe(plain);

  const kept = render('zh-CN', ['aliyun']);
  expect(kept).not.toContain('删除已完成');
  expect(kept).toContain('Momo 里存的数据已删除');
  expect(kept).toContain('外部副本 · 对方仍保留');
  expect(kept).toContain('聊天内容发给过阿里云百炼。对方会按自己的规则保留，Momo 删不掉那边的内容。');
  expect(kept).toContain('在线清理 · 已核验');

  expect(render('zh-CN', ['aliyun', 'minimax'])).toContain('聊天内容发给过阿里云百炼和MiniMax。');

  const english = render('en', ['openai', 'external']);
  expect(english).not.toContain('Deletion complete');
  expect(english).toContain('The data Momo stored has been deleted');
  expect(english).toContain('External copies · Still kept there');
  expect(english).toContain('Chat content was sent to OpenAI and an external model service.');
  expect(english).toContain('Momo cannot delete it there');
  expect(render('en', ['aliyun'])).toContain('Alibaba Cloud Model Studio');
  for (const language of languages) expect(render(language, ['aliyun', 'external'])).not.toMatch(forbidden);
});
