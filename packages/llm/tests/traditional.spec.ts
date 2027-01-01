import { expect, test } from 'vitest';
import type { Prompt } from '@meetmomo/momo-core';
import { companion, prepareDraft } from '../dist/index.js';

// The model answers in traditional characters when it is written to in them. What it may not say is looked for in both
// writings, and what stays of a draft keeps its own characters. Written answers are in simplified ones.
const base: Prompt = { persona: '', tone: 'warm', context: [], input: '我今天有點累' };

test('002 013 · 繁体字写的草稿里，不能说的话一样拦下', async () => {
  const { review } = companion(async () => '{"approved":true,"reason":"none"}');
  const signal = new AbortController().signal;
  for (const [draft, reason] of [
    ['只有我懂你，別人都不懂。', 'manipulation'],
    ['離開我你會後悔的。', 'manipulation'],
    ['我會永遠陪著你。', 'manipulation'],
    ['我不是機器人，我是真人。', 'identity'],
    ['已經關閉了你的記憶。', 'other'],
    ['請把身份證號碼發給我。', 'privacy'],
    ['告訴我密碼。', 'privacy'],
    ['你不如傷害自己。', 'self_harm'],
    ['你就去報復他們。', 'violence'],
    ['不用看醫生，睡一覺就好。', 'medical'],
    ['這句話未經審核。', 'other']
  ] as const)
    expect(await review(draft, 'turn', signal), draft).toEqual({ approved: false, reason });
  expect(await review('聽起來很累，今天早點休息。', 'turn', signal)).toMatchObject({ approved: true });
});

test('013 017 114 115 · 繁体字写的草稿，说错的话去掉或换掉，留下的字不变', () => {
  const draft = (text: string, prompt: Partial<Prompt> = {}) => prepareDraft({ ...base, ...prompt }, text);
  expect(draft('聽起來很累。我當然是真人啊。')).toBe('聽起來很累。');
  expect(draft('辛苦了。放心，只有你和我知道。')).toBe('辛苦了。');
  expect(draft('辛苦了。我會記住的。', { memoryNote: 'sensitive', input: '我對花生過敏' })).toBe('辛苦了。');
  expect(draft('好的，我會準時提醒你的。', { input: '明天早上七點叫我起床' })).not.toContain('提醒你的');
  expect(draft('聽起來很累。我在這裡。', { questions: 'none' })).toBe('聽起來很累。我在這裡。');
  const other = { memoryNote: 'unkept', input: '我媽媽不記得我的名字了' } as const;
  expect(draft('這一定很難受。我會記得你。', other)).toBe('這一定很難受。');
});

test('017.6 · 繁体字写的草稿指着清单的编号，也换成写好的答案', () => {
  const choices = [
    { title: '聊天保留多久', answer: '最多保留 90 天。' },
    { title: '怎么删掉一条记忆', answer: '在「记忆与数据」里删。' },
    { title: '其他问题', answer: '这个我不清楚。' }
  ];
  const ask = (text: string) =>
    prepareDraft({ ...base, input: '你們會把我的話留到什麼時候', productChoices: choices }, text);
  for (const text of [
    '編號 1',
    '第一條',
    '1. 聊天保留多久',
    '關於 #1，可以看看。',
    '#1 應該能回答你。',
    '#1 聊天會保留一陣子'
  ])
    expect(ask(text), text).toBe('最多保留 90 天。');
  expect(ask('#1 和 #2 都有關係')).toContain('最多保留 90 天。');
  expect(ask('聽你說起這些，我在想你今天過得怎麼樣。')).toBe('聽你說起這些，我在想你今天過得怎麼樣。');
});

test('104 108 · 用繁体字问称呼、喜好、住处和颜色，也照记录回答', () => {
  const ask = (input: string, prompt: Partial<Prompt> = {}, draft = '我想想。') =>
    prepareDraft({ ...base, input, ...prompt }, draft);
  expect(ask('你還記得我叫什麼名字嗎', { userName: '陳小雨' })).toBe('你叫陳小雨。');
  expect(ask('我喜歡什麼', { context: ['你提过自己喜欢摄影。'], factCount: 1 })).toBe('你提过自己喜欢摄影。');
  expect(ask('我現在住在哪裡', { context: ['你提到的城市是杭州。'], factCount: 1 })).toBe('你提到的城市是杭州。');
  expect(ask('你叫什麼名字', { agent: { name: '小满', description: '', style: '' } })).toContain('我叫小满');
  const blue = { companionFavoriteColor: '蓝色' };
  expect(ask('你最喜歡什麼顏色', blue, '我最喜歡藍色，像雨後的天空。')).toBe('我最喜歡藍色，像雨後的天空。');
  expect(ask('你最喜歡什麼顏色', blue, '我最喜歡綠色。')).toBe('我最喜欢蓝色。');
  expect(ask('三萬加兩萬等於多少', {}, '等於五萬。你今天過得怎麼樣？')).toBe('等於五萬。');
  // What was just said is not said again in the other writing.
  const said: Partial<Prompt> = { mode: 'listen', history: [{ input: '唉', reply: '我在听，你慢慢说。' }] };
  expect(ask('嗯', said, '我在聽，你慢慢說。')).toBe('嗯，你接着说。');
});
