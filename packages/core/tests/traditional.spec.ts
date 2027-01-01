import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  amendment,
  cleanTitle,
  directExtraction,
  eventProposals,
  forgetRequest,
  mentionedPeople,
  misstatement,
  musicOrder,
  noteRequest,
  proposals,
  redactNote,
  simplified,
  withSubject
} from '../dist/index.js';
import { inHongKong, inTaiwan, rules, told } from './traditional.ts';

// A message in traditional characters is read like the same one in simplified ones. Every exported rule is asked, so a new
// one is as well, and the sentences are chosen so that no rule can lose `simplified` without one of them telling. They are
// written in simplified characters. None of the rules may differ: what reads no message is named in traditional.ts.
const sentences: string[] = JSON.parse(readFileSync(new URL('traditional.json', import.meta.url), 'utf8'));
const asIs = (text: string) => text;

test.each(rules)('繁体字 · %s 和简体一样', (_, rule) => {
  const differ = sentences.filter(text => {
    const answer = simplified(told(rule(text, asIs)));
    return [inTaiwan, inHongKong].some(write => simplified(told(rule(write(text), write))) !== answer);
  });
  expect(differ).toEqual([]);
});

// What is taken out of a message is kept and shown the way it was written. Colors, hobbies and cities have one name here,
// the first three here answer in the characters that the next rule reads, which nobody is shown, and the last one gives
// back what is on record.
const others = new Set(['feastDays', 'preferenceQuestions', 'misstatement', 'thingsToForget']);
const oneName = /^(?:.{1,3}色|摄影|画画|游泳|猫|杭州|湖州|南京|江门|新会|长沙|嘉兴)$/;
const texts = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? (Symbol.iterator in value ? [...(value as Iterable<unknown>)] : Object.values(value)).flatMap(texts)
      : [];
test('繁体字 · 从话里取出来的，还是用户写的字', () => {
  const changed = rules
    .filter(([name]) => !others.has(name))
    .flatMap(([name, rule]) =>
      sentences.flatMap(text => {
        const typed = inTaiwan(text);
        return texts(rule(typed, inTaiwan))
          .filter(part => text.includes(part) && !typed.includes(part) && !oneName.test(part))
          .map(part => `${name}: ${part}`);
      })
    );
  expect(changed).toEqual([]);
});

test('104 106 110 114 115 119 · 繁体字写的名字、安排、记事和改动，照原来的字留下', () => {
  const at = new Date('2026-12-25T04:00:00Z');
  const zone = 'Asia/Shanghai';
  expect(proposals('我叫陳小雨。我住在長沙', at)).toMatchObject([
    { key: 'name', value: '陳小雨' },
    { key: 'city', value: '长沙' }
  ]);
  expect(eventProposals('後天和老闆去吃麵', at, zone)).toMatchObject([{ proposal: { title: '和老闆去吃麵' } }]);
  expect(cleanTitle('個攝影展。')).toBe('攝影展');
  expect(noteRequest('幫我記住，貓糧在櫃子裡')).toEqual({ kind: 'note', text: '貓糧在櫃子裡' });
  expect(redactNote('我叫陳小雨，它說錯話了').text).toBe('[名字]，它說錯話了');
  expect(musicOrder('播放雨後的窗', 'none', [])).toEqual({ do: 'play', want: '雨後的窗' });
  expect(directExtraction('我同事劉洋請我吃飯')?.people).toMatchObject([{ name: '劉洋', mention: '同事劉洋' }]);
  // Put together from two places of the message.
  expect(misstatement('說錯了，我喜歡的不是攝影，是畫畫')?.text).toBe('我喜歡畫畫');
  expect(withSubject('說錯了，我最喜歡的是綠色', '紫色')).toContain('綠色');
});

test('110 114.6 119 · 记着的是一种写法，话里是另一种，也对得上', () => {
  const lin = { id: 'p1', name: '林悦', aliases: [], relation: 'sibling' } as const;
  // Said again the way it is on record.
  expect(mentionedPeople('和林悅吃飯', [lin]).single).toEqual([{ label: '林悦', person: lin }]);
  const yue = { ...lin, name: '林悅' };
  expect(mentionedPeople('和林悦吃饭', [yue]).single).toEqual([{ label: '林悅', person: yue }]);
  // And what is changed of a note stays in one writing.
  const at = new Date('2026-12-25T04:00:00Z');
  const note = { kind: 'note', id: 'n1', text: '车停在地下二层' } as const;
  expect(amendment('車不是停在地下二層，是地下三層', [note], at, 'Asia/Shanghai')).toEqual({
    kind: 'change',
    change: { target: { kind: 'note', id: 'n1' }, field: 'text', before: '车停在地下二层', after: '车停在地下三层' }
  });
  const plan = { kind: 'event', id: 'e1', title: '和小刘吃饭', date: '2026-12-30' } as const;
  expect(amendment('不是和小劉吃飯，是和小陳吃飯', [plan], at, 'Asia/Shanghai')).toMatchObject({
    change: { field: 'title', before: '和小刘吃饭', after: '和小陳吃饭' }
  });
  // A new name is the one that was typed, all of it. The same name in both writings is not mistaken for another one.
  const jie = { kind: 'person', id: 'p2', name: '陈杰', aliases: ['我男朋友'], relation: 'partner' } as const;
  expect(amendment('我男朋友不叫陳傑，叫陳宇', [jie], at, 'Asia/Shanghai')).toMatchObject({
    kind: 'change',
    change: { field: 'name', before: '陈杰', after: '陳宇' }
  });
  expect(amendment('我男朋友不叫陳杰，叫陳傑', [jie], at, 'Asia/Shanghai')).toBeUndefined();
  expect(forgetRequest('忘掉我女兒的名字')).toBe(forgetRequest('忘掉我女儿的名字'));
});
