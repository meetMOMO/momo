import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { signupNoticeVersion, type DeletionPlan } from '@meetmomo/momo-contract';
import { expect, test } from 'vitest';
import * as wording from '../src/index.ts';

// MOMO-US-611: the page and the app say the same, in both languages.
const tables = Object.entries(wording).flatMap(([name, value]) =>
  name.endsWith('Copy') || name.endsWith('Wording') ? [[name, 'table' in value ? value.table : value] as const] : []
);
const shape = (value: unknown): unknown =>
  Array.isArray(value)
    ? 'list'
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, inner]) => [key, shape(inner)])
        )
      : typeof value;

test('每张文案表两种语言的内容项相同', () => {
  expect(tables.map(([name]) => name).sort()).toEqual([
    'accessCopy',
    'accountWording',
    'agentCopy',
    'contactCopy',
    'devicesCopy',
    'displayCopy',
    'feedbackCopy',
    'memoryCopy',
    'onboardingWording',
    'openingCopy',
    'pendingCopy',
    'peopleCopy',
    'protectionWording',
    'signupCopy',
    'uiWording',
    'watchCopy'
  ]);
  for (const [name, table] of tables) expect(shape(table['en']), name).toEqual(shape(table['zh-CN']));
});

// The page has these words in files of its own. A name that changes only there would be another one on the phone.
test('611.8 · 改名字、介绍、语气和声音的文案，手机和网页一字不差', () => {
  const page = ['agent-panel', 'voice-picker']
    .map(name => readFileSync(new URL(`../../../apps/web/src/${name}.tsx`, import.meta.url), 'utf8'))
    .join();
  // What is filled in stands between the pieces of a sentence.
  const pieces = (value: unknown): string[] =>
    typeof value === 'function'
      ? value('§', '§').split('§')
      : typeof value === 'string'
        ? [`'${value}'`]
        : Object.values(value as object).flatMap(pieces);
  for (const language of ['zh-CN', 'en'] as const)
    for (const piece of pieces(wording.agentCopy[language])) expect(page, piece).toContain(piece);
});

test('服务器上的说法只换掉列出来的那几项', () => {
  const { uiWording, onServer } = wording;
  const changed = onServer(uiWording);
  expect(changed['zh-CN'].localAccount).toBe('账号');
  expect(changed['zh-CN'].send).toBe(uiWording.table['zh-CN'].send);
});

// MOMO-US-503: on a server somebody can read along or handles crises, so nothing there may say that nobody does.
test('服务器上的任何文案都不说没有人工值守', () => {
  const said = Object.entries(wording).flatMap(([name, value]) =>
    name.endsWith('Copy') || name.endsWith('Wording')
      ? [JSON.stringify('table' in value ? wording.onServer(value as wording.Wording<unknown>) : value)]
      : []
  );
  for (const text of said)
    expect(text).not.toMatch(/没有人(?:工)?值守|没有人专门处理|[Nn]obody is on duty|No human is monitoring/);
});

// MOMO-US-404, 503: everyone who agreed to an older notice is asked again, so the text and its version change together.
test('注册说明的文字变了，版本号也要跟着变', () => {
  const { signupCopy } = wording;
  const text = JSON.stringify([signupCopy['zh-CN'].notice, signupCopy.en.notice]);
  expect({ version: signupNoticeVersion, text: createHash('sha256').update(text).digest('hex') }).toEqual({
    version: '2027-01-01-2',
    text: '520e929a16a45075bdcd6d9f3a992f07dce61b05c9c1132b64b971ef36e3b918'
  });
});

// MOMO-US-404: the debug switch can change after somebody agreed, and with it off staff can neither read nor reset.
test('注册说明不写死工作人员现在能不能看聊天，只说可能，再指到聊天页上那一行', () => {
  const said = (language: 'zh-CN' | 'en') => wording.signupCopy[language].notice.lines.join('\n');
  expect(said('zh-CN')).toMatch(/工作人员可能会查看你的聊天和记忆，也可能重置你的口令。现在能不能看，聊天页上一直写着/);
  expect(said('zh-CN')).not.toMatch(/现在是调试期间|工作人员可以/);
  expect(said('en')).toMatch(/staff may view .* may reset your password\. The chat page always says whether/);
  expect(said('en')).not.toMatch(/[Ss]taff can/);
});

// D-41: a server that lets anyone in asks for no emergency contact, and nobody there may believe that one is called.
test('注册说明不说每个人都填过紧急联系人', () => {
  const said = (language: 'zh-CN' | 'en') => wording.signupCopy[language].notice.lines.join('\n');
  expect(said('zh-CN')).toMatch(/如果你填了紧急联系人，出现危机时值班的人可以查到/);
  expect(said('zh-CN')).not.toMatch(/你填的紧急联系人/);
  expect(said('en')).toMatch(/If you gave an emergency contact, the person on duty can look it up in a crisis/);
  expect(said('en')).not.toMatch(/contact you gave/);
});

// MOMO-US-112: taking back what was confirmed only ends its use. The first page said that it deletes, as forgetting does.
test('112.1 · 撤回安排和交流习惯写明只是不再用、记录和原文还在、怎样才算删掉，两种语言一样', () => {
  const { memoryCopy, onboardingWording } = wording;
  for (const item of ['events', 'reflection'] as const) {
    const zh = onboardingWording.table['zh-CN'].items[item].remove;
    expect(zh).toContain(`点「${memoryCopy['zh-CN'].withdrawCandidate}」，马上不再用，但这条记录和聊天原文还在。`);
    expect(zh).toContain(`要删掉，就删除说起它的那次会话，或点「${memoryCopy['zh-CN'].deleteAll}」。`);
    const en = onboardingWording.table.en.items[item].remove;
    expect(en).toMatch(
      new RegExp(
        `“${memoryCopy.en.withdrawCandidate}” .* stops its use at once, but the entry and the chat text stay\\.`
      )
    );
    expect(en).toContain(
      `To delete them, delete the conversation it came from, or choose “${memoryCopy.en.deleteAll}”.`
    );
  }
});

// MOMO-US-103: the last question before everything goes names what stays all the same.
test('103.7 · 删除全部数据以前写明账号名和哪些记录会留下，里面没有聊天内容；忘记一件事以前写明智能体设置不会跟着改', () => {
  const { memoryCopy } = wording;
  const [zh, en] = [memoryCopy['zh-CN'], memoryCopy.en];
  for (const words of ['账号名会留下，自己起的不能再拿来注册', '危机处理', '投诉', '工作人员查看聊天', '没有聊天内容'])
    expect(zh.accountDeletionWarning).toContain(words);
  for (const words of [
    'one you chose yourself cannot be registered again',
    'crisis case',
    'complaint',
    'staff looking',
    'without any chat text'
  ])
    expect(en.accountDeletionWarning).toContain(words);
  expect(zh.agentStays).toMatch(/「智能体设置」.*不会跟着删.*自己去改/);
  expect(en.agentStays).toMatch(/“Agent settings” is not deleted with it.*until you change it there/);
});

// MOMO-US-103: what the question before a deletion says. Which things those are is covered by privacy.integration.ts.
test('103.1 · 确认删除前逐项写出会没有的事实、安排、人、记下的事和习惯，说法和记忆页一样，不在用的也写明', () => {
  const { deletedNames, memoryCopy } = wording;
  const plan = {
    named: [
      { kind: 'city', name: '上海' },
      { kind: 'event', name: '参加面试', date: '2027-01-08', state: 'withdrawn' },
      { kind: 'event', name: '参加面试', date: '2027-01-09', state: 'superseded' },
      { kind: 'habit', name: null },
      { kind: 'person', name: null, state: 'ended' },
      { kind: 'note', name: '我养了两盆茉莉' },
      { kind: 'trait', name: '夜班' }
    ]
  } as DeletionPlan;
  expect(deletedNames(plan, 'zh-CN')).toEqual([
    '居住地 · 上海',
    '安排 · 2027-01-08 · 参加面试 · 已撤回',
    '安排 · 2027-01-09 · 参加面试 · 已改期',
    `交流习惯 · ${memoryCopy['zh-CN'].habitText}`,
    '身边的人 · 未命名 · 已结束',
    '让我记住的事 · 我养了两盆茉莉',
    '生活习惯 · 夜班'
  ]);
  // An older server does not say.
  expect(deletedNames({} as DeletionPlan, 'en')).toEqual([]);
});

test('611.4、002、504 · 求助提示里的电话能点，年份和日期不能', () => {
  const phones = (text: string) => wording.phoneParts(text).flatMap(({ phone }) => phone ?? []);
  expect(phones('请拨打 12356，或者 400-161-9995。')).toEqual(['12356', '4001619995']);
  expect(phones('Call 988 now. From abroad: +86 10 8295 1332')).toEqual(['988', '+861082951332']);
  expect(phones('2026-12-24 核对过，2026年，2026 年 12 月，24 小时，12/24/2026')).toEqual([]);
  // At the end of a sentence, and a whole number with a comma or a point in it is no number to call.
  expect(phones('In the US, you can call 988. Call 12356.')).toEqual(['988', '12356']);
  expect(phones('120,000 毫秒，12,003 ms，800 毫秒，1,234,567，988.5，192.168.100.200，v1.110.')).toEqual([]);
  const text = '拨打 110。';
  expect(
    wording
      .phoneParts(text)
      .map(({ text }) => text)
      .join('')
  ).toBe(text);
  for (const word of ['1', '1 ', '12-', '+86 ', '120,', '988.']) {
    const since = performance.now();
    wording.phoneParts(word.repeat(20_000));
    expect(performance.now() - since, word).toBeLessThan(500);
  }
});
