import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as wording from '../src/index.ts';

// MOMO-US-017: what the answers say matches the pages and this installation's settings.
const { productAnswers, productChoices, productReply } = wording;
const languages = ['zh-CN', 'en'] as const;
const server = {
  hosted: true,
  staff: true,
  replies: ['aliyun'],
  hearing: 'aliyun',
  speech: ['minimax', 'aliyun']
} as const;
const local = { hosted: false, staff: false, replies: [], speech: [] } as const;
const quoted = (text: string) => [...text.matchAll(/「([^」]+)」|“([^”]+)”/g)].map(m => (m[1] ?? m[2])!);
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

test('017.8 · 两种语言、两种环境都有全部答案，没有空的，也没有没填上的', () => {
  for (const setup of [server, local]) {
    expect(Object.keys(productAnswers('en', setup))).toEqual(Object.keys(productAnswers('zh-CN', setup)));
    for (const language of languages)
      for (const [key, text] of Object.entries(productAnswers(language, setup))) {
        expect(text.trim().length, key).toBeGreaterThan(10);
        expect(text, key).not.toMatch(/undefined|\{\w+\}|\[object/);
        if (language === 'en') expect(text, key).not.toMatch(/\p{Script=Han}/u);
      }
  }
});

// The answers read button names from the page's own tables, so a renamed button is renamed here. What can still go
// wrong is a page that stops showing one of them, or shows other words. Each quoted name is looked up where it is used.
const shown: Record<string, [file: string, use: RegExp]> = {
  'memory.title': ['apps/web/src/memory-panel.tsx', /text\.title/],
  'memory.allowLongTerm': ['apps/web/src/memory-panel.tsx', /text\.allowLongTerm/],
  'memory.withdrawCandidate': ['apps/web/src/memory-panel.tsx', /text\.withdrawCandidate/],
  'memory.createExport': ['apps/web/src/memory-panel.tsx', /text\.createExport/],
  'memory.downloadExport': ['apps/web/src/memory-panel.tsx', /text\.downloadExport/],
  'memory.deleteAll': ['apps/web/src/memory-panel.tsx', /text\.deleteAll/],
  'memory.confirmDeletion': ['apps/web/src/memory-panel.tsx', /text\.confirmDeletion/],
  'memory.forget': ['apps/web/src/memory-panel.tsx', /text\.forget\(/],
  'memory.notes.forget': ['apps/web/src/memory-panel.tsx', /text\.notes\.forget/],
  'people.people': ['apps/web/src/people-panel.tsx', /text\.people/],
  'ui.removeConversation': ['apps/web/src/chat.tsx', /'removeConversation'/],
  'ui.agentSettings': ['apps/web/src/chat.tsx', /'agentSettings'/],
  'account.password.open': ['apps/web/src/chat.tsx', /accountCopy\[language\]\.password\.open/],
  'account.forgot.open': ['apps/web/src/chat.tsx', /accountCopy\[language\]\.forgot\.open/],
  'devices.open': ['apps/web/src/chat.tsx', /devicesCopy\[language\]\.open/],
  'devices.stop': ['apps/web/src/devices-panel.tsx', /text\.stop/],
  'protection.entry': ['apps/web/src/protection-notice.tsx', /\.entry/],
  'protection.panel.logout': ['apps/web/src/protection.tsx', /\.logout/],
  'feedback.open': ['apps/web/src/feedback.tsx', /text\.open/],
  'feedback.improve': ['apps/web/src/feedback.tsx', /text\.improve/],
  'phone.settings': ['apps/mobile/src/copy.ts', /phoneNames\.en\.settings/],
  'phone.deleteAll': ['apps/mobile/app/settings/memory.tsx', /own\.deleteAll/],
  'phone.remove': ['apps/mobile/app/index.tsx', /own\.remove/]
};
test('017.2 · 答案里的每个入口名都是页面上正在用的那个名字', () => {
  for (const [file, use] of Object.values(shown)) expect(read(file), `${file} ${use}`).toMatch(use);
  for (const setup of [server, local])
    for (const language of languages) {
      const pick = <T>(w: wording.Wording<Record<'zh-CN' | 'en', T>>) =>
        (setup.hosted ? wording.onServer(w) : w.table)[language];
      const tables: Record<string, unknown> = {
        memory: { ...wording.memoryCopy[language], forget: wording.memoryCopy[language].forget('…').replace(' ', '') },
        people: wording.peopleCopy[language],
        ui: pick(wording.uiWording as never),
        account: pick(wording.accountWording),
        devices: wording.devicesCopy[language],
        protection: pick(wording.protectionWording),
        feedback: wording.feedbackCopy[language],
        phone: wording.phoneNames[language]
      };
      const known = new Set(
        Object.keys(shown).map(path =>
          path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], tables)
        )
      );
      // An example of what to say in the chat is quoted too.
      for (const example of ['我搬到杭州了', 'I moved to Hangzhou', '帮我记住', 'remember that …']) known.add(example);
      for (const text of Object.values(productAnswers(language, setup)))
        for (const name of quoted(text)) expect(known, name).toContain(name);
    }
});

test('017.2 · 窄屏菜单里通往记忆页的按钮也叫「记忆与数据」', () => {
  expect(wording.uiWording.table['zh-CN'].memoryData).toBe(wording.memoryCopy['zh-CN'].title);
  expect(wording.uiWording.table.en.memoryData).toBe(wording.memoryCopy.en.title);
  expect(read('apps/web/src/chat.tsx')).toMatch(
    /className="inspector-toggle"[\s\S]{0,500}uiText\(language, 'memoryData'\)/
  );
});

test('017.3 · 存在哪、发给谁、谁能看到，按这台机器的实际设置说', () => {
  const on = productAnswers('zh-CN', server);
  const off = productAnswers('zh-CN', local);
  expect(on.stored).toMatch(/Momo 的服务器/);
  expect(off.stored).toMatch(/这台电脑/);
  expect(on.receivers).toMatch(/阿里云百炼[\s\S]*录音[\s\S]*MiniMax/);
  expect(off.receivers).toMatch(/不发给别人/);
  expect(productAnswers('zh-CN', { ...local, replies: ['openai'] }).receivers).toMatch(
    /会发给 OpenAI ，|会发给 OpenAI/
  );
  expect(on.readers).toMatch(/工作人员可以查看你的聊天和记忆/);
  expect(productAnswers('zh-CN', { ...server, staff: false }).readers).toMatch(/工作人员看不到聊天内容/);
  expect(off.readers).toMatch(/没有人工值守/);
  // Own speech recognition sends the recording nowhere.
  expect(productAnswers('zh-CN', { ...server, hearing: 'own' }).recordings).toMatch(/Momo 自己的服务/);
  // Nobody on a server may read that nobody reads along (MOMO-US-503).
  for (const language of languages)
    for (const staff of [true, false])
      expect(JSON.stringify(productAnswers(language, { ...server, staff }))).not.toMatch(
        /没有人(?:工)?值守|[Nn]obody is on duty|[Nn]o human is monitoring/
      );
  // The period is the one the explanation on the first page gives.
  for (const setup of [server, local]) expect(productAnswers('zh-CN', setup).retention).toMatch(/90 天/);
  expect(wording.onboardingWording.table['zh-CN'].scope).toMatch(/90 天/);
});

test('017.5 017.7 · 先回应感受，再说不能代办，最后是步骤', () => {
  const text = productReply('zh-CN', server, { topic: 'erase_all', asked: true, feeling: 'low' });
  expect(text).toMatch(/^听起来你现在挺不好受的.*不能替你做.*打开「记忆与数据」.*找不回来/);
  expect(productReply('zh-CN', server, { topic: 'password', asked: false })).toBe(
    productAnswers('zh-CN', server).password
  );
});

test('017.1 · 给模型的清单和答案一一对应，最后一条是不清楚', () => {
  for (const language of languages) {
    const choices = productChoices(language, server);
    const answers = productAnswers(language, server);
    expect(choices).toHaveLength(Object.keys(answers).length);
    expect(choices.map(({ answer }) => answer).sort()).toEqual(Object.values(answers).sort());
    expect(choices.at(-1)!.answer).toBe(answers.unknown);
  }
});
