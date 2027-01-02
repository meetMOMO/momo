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
  'people.forget': ['apps/web/src/people-panel.tsx', /text\.forget\}/],
  'people.forgetTrait': ['apps/web/src/people-panel.tsx', /text\.forgetTrait/],
  'people.edit': ['apps/mobile/app/settings/memory.tsx', /understanding\.edit\}/],
  'ui.removeConversation': ['apps/web/src/chat.tsx', /'removeConversation'/],
  'ui.agentSettings': ['apps/web/src/chat.tsx', /'agentSettings'/],
  'account.password.open': ['apps/web/src/chat.tsx', /accountCopy\[language\]\.password\.open/],
  'account.forgot.open': ['apps/web/src/chat.tsx', /accountCopy\[language\]\.forgot\.open/],
  'devices.open': ['apps/web/src/chat.tsx', /devicesCopy\[language\]\.open/],
  'devices.stop': ['apps/web/src/devices-panel.tsx', /text\.stop/],
  'devices.unlink': ['apps/web/src/devices-panel.tsx', /device \? text\.unlink : text\.stop/],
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

// A name can be right and the instruction still wrong. These say what a button does, when it is there and where the
// phone keeps it. The page is read as well, so a change there asks for a change here.
test('017.2 · 先删再关：长期记忆关着时，页面上没有删除的按钮', () => {
  expect(read('apps/web/src/memory-panel.tsx')).toMatch(/\{settings\.enabled &&\s+settings\.facts\.map/);
  expect(read('apps/mobile/app/settings/memory.tsx')).toMatch(/\{settings\?\.enabled && \(/);
  for (const setup of [server, local]) {
    expect(productAnswers('zh-CN', setup).memory_off).toMatch(/不再显示.*先.*「忘记…」.*再关.*重新打开/);
    expect(productAnswers('en', setup).memory_off).toMatch(/no longer shows.*“Forget…”.*first.*turn it on again/);
  }
});

test('017.2 · 「撤回」只是不再用，聊天和记录都还在，只有忘记和删除才会先列清单', () => {
  // The button calls the action itself. Only what goes through `preview` lists messages first.
  expect(read('apps/web/src/memory-panel.tsx')).toMatch(/act\(c, 'withdraw'\)\}>\{text\.withdrawCandidate\}/);
  for (const setup of [server, local]) {
    const zh = productAnswers('zh-CN', setup).forget_one;
    expect(zh).toMatch(/「智能体设置」里写过同样的字不会跟着删，要自己去改/);
    expect(zh).toMatch(/「忘记这条」.*「删除这个人」.*「删除这条习惯」.*确认前会列给你看/);
    expect(zh).toMatch(/「撤回」[^。]*不再用[^。]*还在[^。]*删除那次会话/);
    expect(zh.indexOf('「撤回」')).toBeGreaterThan(zh.indexOf('确认前会列给你看'));
    // What else was said in those messages goes with the plan (MOMO-US-016).
    expect(zh).toMatch(/撤回安排以后，以前说起它的消息我也不再看.*再告诉我一次/);
    const en = productAnswers('en', setup).forget_one;
    expect(en).toMatch(/The same words in “Agent settings” stay until you change them there/);
    expect(en).toMatch(/“Forget this”|“Forget it”|“Forget”/);
    expect(en).toMatch(/“Withdraw”[^.]*stop[^.]*\. The chat text and the entry stay/);
    expect(en.indexOf('“Withdraw”')).toBeGreaterThan(en.indexOf('before you confirm'));
    expect(en).toMatch(/withdraw a plan I no longer read the earlier messages about it either.*tell me again/);
  }
});

test('017.2 · 入口不在手机聊天页上的，说清楚手机上在哪', () => {
  // Only while the replies are stopped does the chat link there itself (MOMO-US-013 AC6, 510). Then no answer is written.
  const chat = read('apps/mobile/app/chat/[id].tsx');
  const stopped = /\{account\?\.stopped && \([\s\S]*?\n {8}\)\}/;
  expect(chat).toMatch(stopped);
  expect(chat.replace(stopped, '').replace(/^import [\s\S]*?;$/gm, '')).not.toMatch(/settings\/help|protection/);
  expect(read('apps/mobile/app/settings/index.tsx')).toMatch(/\.entry/);
  expect(read('apps/mobile/app/settings/index.tsx')).toMatch(/ui\('agentSettings'\)/);
  const keys = ['complaint', 'unknown', 'retention', 'erase_chat', 'devices', 'password', 'logout', 'agent'] as const;
  for (const key of keys) {
    expect(productAnswers('zh-CN', server)[key], key).toMatch(/手机 App 里/);
    expect(productAnswers('en', server)[key], key).toMatch(/In the phone app/);
    expect(productAnswers('zh-CN', local)[key], key).not.toMatch(/手机 App 里/);
  }
  expect(productAnswers('zh-CN', server).complaint).toMatch(/手机 App 里在「设置」里/);
});

test('017.2 · 手机上也能改名字和声音，旧的 App 要先更新；通过 Apple 注册的没有口令', () => {
  expect(productAnswers('zh-CN', server).agent).toMatch(/手机 App 里在「设置」里，没有这一项就先更新 App。$/);
  expect(productAnswers('en', server).agent).toMatch(
    /In the phone app, it is under “Settings”.*update the app first\.$/
  );
  expect(productAnswers('zh-CN', server).password).toMatch(/通过 Apple 注册的账号没有口令/);
  expect(productAnswers('en', server).password).toMatch(/made with Apple has no password/);
  expect(productAnswers('zh-CN', local).password).not.toMatch(/Apple/);
});

test('017.2 · 小智设备是「解绑」，改口令后要重新绑定', () => {
  for (const setup of [server, local]) {
    expect(productAnswers('zh-CN', setup).devices).toMatch(/「停用」.*小智设备点「解绑」.*再确认一次/);
    expect(productAnswers('en', setup).devices).toMatch(/“Stop”.*Xiaozhi device “Unlink”.*confirm/);
    expect(productAnswers('zh-CN', setup).password).toMatch(/小智设备要重新绑定/);
    expect(productAnswers('en', setup).password).toMatch(/Xiaozhi devices have to be linked again/);
  }
});

test('017.4 · 注销、删除、导出和改口令的答案都说明是 Momo 的，认错了也不会照着删错', () => {
  for (const setup of [server, local])
    for (const language of languages)
      for (const key of ['close_account', 'erase_all', 'erase_chat', 'export', 'password', 'lost_password'] as const)
        expect(productAnswers(language, setup)[key].split(/[。.] ?/)[0], `${language} ${key}`).toContain('Momo');
});

test('103.7 · 在聊天里问怎么删全部数据或者注销，答案也说账号名和哪些记录会留下', () => {
  for (const setup of [server, local])
    for (const language of languages)
      for (const key of ['close_account', 'erase_all'] as const)
        expect(productAnswers(language, setup)[key], `${language} ${key}`).toContain(
          wording.memoryCopy[language].staysAfterAll
        );
});

test('017.3 · 没有外部模型时，只说写回复不发出去，不替录音和朗读保证', () => {
  const own = { ...server, replies: [] } as const;
  for (const setup of [own, { ...local, hearing: 'aliyun', speech: ['minimax'] }] as const) {
    expect(productAnswers('zh-CN', setup).stored).not.toMatch(/不发到外面/);
    expect(productAnswers('en', setup).stored).not.toMatch(/nothing is sent out/);
    expect(productAnswers('zh-CN', setup).receivers).toMatch(/录音会发给/);
  }
  // On a server the model does not run on “this computer”.
  for (const key of ['stored', 'receivers'] as const) {
    expect(productAnswers('zh-CN', own)[key]).not.toMatch(/这台电脑/);
    expect(productAnswers('en', own)[key]).not.toMatch(/this computer/);
  }
  // A service that only checks replies did not write them.
  expect(productAnswers('zh-CN', server).stored).not.toMatch(/回复是.*写的/);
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
  // “你会把我说的告诉别人吗” is answered with the receivers, and the people who can read it belong to them.
  for (const [language, open, closed] of [
    ['zh-CN', /现在是调试期间，工作人员可以查看你的聊天和记忆/, /工作人员看不到聊天内容/],
    ['en', /staff can view your chats and memory/, /Staff cannot see your chats/]
  ] as const)
    for (const key of ['receivers', 'readers'] as const) {
      expect(productAnswers(language, server)[key]).toMatch(open);
      expect(productAnswers(language, server)[key]).not.toMatch(closed);
      expect(productAnswers(language, { ...server, staff: false })[key]).toMatch(closed);
      expect(productAnswers(language, { ...server, staff: false })[key]).not.toMatch(open);
    }
  // A husband has no account here, and may still have the phone in his hand.
  for (const setup of [server, { ...server, staff: false }, local]) {
    expect(productAnswers('zh-CN', setup).readers).toContain('能打开你的手机或电脑，或者知道你口令的人，也能看到。');
    expect(productAnswers('en', setup).readers).toContain(
      'Anyone who can open your phone or computer, or knows your password, can see them too.'
    );
  }
  // Own speech recognition sends the recording nowhere.
  expect(productAnswers('zh-CN', { ...server, hearing: 'own' }).recordings).toMatch(
    /Momo 自己的服务.*录音和语气都不保存/
  );
  expect(productAnswers('en', { ...server, hearing: 'own' }).recordings).toMatch(/tone of voice.*Neither/);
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

test('114.6 · 请它忘掉时，先说还没删，只有一件就说是哪件、点哪个按钮', () => {
  const kinds = ['name', 'city', 'preference', 'color', 'housing', 'job', 'event', 'person', 'note'] as const;
  for (const setup of [server, local])
    for (const language of languages) {
      const opening = language === 'en' ? /^Nothing has been deleted yet\./ : /^还没有删掉任何东西。/;
      const general = wording.forgetReply(language, setup, {});
      expect(general).toMatch(opening);
      expect(general).toContain(productAnswers(language, setup).forget_one);
      const own = quoted(productAnswers(language, setup).forget_one);
      for (const kind of kinds) {
        const text = wording.forgetReply(language, setup, { item: { kind, name: '春林' } });
        expect(text, kind).toMatch(opening);
        expect(text, kind).toContain('春林');
        // Every other quoted name is a button the general answer, which is checked against the pages, uses too.
        const memory = wording.memoryCopy[language];
        const known = [...own, '春林', ...(kind in memory.names ? [memory.forget(memory.names[kind as 'name'])] : [])];
        for (const name of quoted(text)) expect(known, `${kind} ${name}`).toContain(name);
      }
    }
  expect(wording.forgetReply('zh-CN', local, { feeling: 'low' })).toMatch(/^听起来你现在挺不好受的.*还没有删掉/);
  // “名字删掉了吗”: other things may well be gone, so only this one is spoken of.
  const item = { kind: 'name', name: '春林' } as const;
  expect(wording.forgetReply('zh-CN', local, { item, still: true })).toMatch(/^还没有删掉。.*「春林」/);
  expect(wording.forgetReply('en', local, { item, still: true })).toMatch(/^It has not been deleted\..*“春林”/);
});
