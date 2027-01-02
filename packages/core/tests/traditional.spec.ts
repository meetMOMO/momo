import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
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
  sameName,
  simplified,
  validateExtraction,
  withSubject
} from '../dist/index.js';
import { inHongKong, inTaiwan, rules, told } from './traditional.ts';

// A message in traditional characters is read like the same one in simplified ones. Every exported rule is asked, so a new
// one is as well, and the sentences are chosen so that no rule can lose `simplified` without one of them telling. They are
// written in simplified characters. None of the rules may differ: what reads no message is named in traditional.ts.
const sentences: string[] = JSON.parse(readFileSync(new URL('traditional.json', import.meta.url), 'utf8'));
const asIs = (text: string) => text;
// This is about the same answer and not about speed, and a busy machine takes its time for so many sentences.
vi.setConfig({ testTimeout: 30_000 });

test.each(rules)('繁体字 · %s 和简体一样', (_, rule) => {
  const differ = sentences.filter(text => {
    const answer = simplified(told(rule(text, asIs)));
    return [inTaiwan, inHongKong].some(write => simplified(told(rule(write(text), write))) !== answer);
  });
  expect(differ).toEqual([]);
});
// A rule that answers everything in the same way was not really asked. These two are asked about words for days instead.
test('繁体字 · 每条规则都有答得不一样的句子', () => {
  const days = new Set(['spokenDay', 'resolveDate']);
  const same = rules.filter(
    ([name, rule]) => !days.has(name) && new Set(sentences.map(text => told(rule(text, asIs)))).size < 2
  );
  expect(same.map(([name]) => name)).toEqual([]);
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
  expect(amendment('我男朋友不叫陳杰，叫陳傑', [jie], at, 'Asia/Shanghai')).toMatchObject({
    change: { field: 'name', before: '陈杰', after: '陳傑' }
  });
  expect(forgetRequest('忘掉我女兒的名字')).toBe(forgetRequest('忘掉我女儿的名字'));
});

// Two characters of a message can be read as one: 鍾 and 鐘, 于 and 於. The one that stands in the name is kept.
test('104 106 115 119 · 同一句话里有两个读成一样的字，名字、安排和记事还是打的那个字', () => {
  const at = new Date('2026-12-25T04:00:00Z');
  const zone = 'Asia/Shanghai';
  for (const [input, name] of [
    ['打錯了，我叫鍾文，不叫鍾聞，都十二點鐘了', '鍾文'],
    ['說錯了，我叫于文，不叫于聞，由於打太快了', '于文'],
    ['说错了，我叫李乾，不叫李前，昨天干活太累了', '李乾']
  ] as const)
    expect(proposals(misstatement(input)!.text, at), input).toMatchObject([{ key: 'name', value: name }]);
  const note = { kind: 'note', id: 'n1', text: '鑰匙交給了小劉' } as const;
  expect(amendment('鑰匙不是交給了小劉，是交給了小于，由於太忙記錯了', [note], at, zone)).toMatchObject({
    change: { after: '鑰匙交給了小于' }
  });
  const plan = { kind: 'event', id: 'e1', title: '和小刘吃饭', date: '2026-12-30' } as const;
  expect(amendment('不是和小劉吃飯，是和小于吃飯，由於我打錯了', [plan], at, zone)).toMatchObject({
    change: { after: '和小于吃饭' }
  });
  const friend = { kind: 'person', id: 'p1', name: '鍾聞', aliases: ['我朋友'], relation: 'friend' } as const;
  expect(amendment('我朋友不叫鍾聞，叫鍾文，都十二點鐘了', [friend], at, zone)).toMatchObject({
    change: { after: '鍾文' }
  });
});

// 陳杰 and 陳傑 are two people, and so are 佩君 and 珮君. 林悦 and 林悅 are one, who was typed on two keyboards.
test('110 · 读起来一样、写法不同的两个名字是两个人，打的哪个就是哪个', () => {
  const person = (id: string, name: string) => ({ id, name, aliases: [], relation: 'friend' as const });
  for (const [one, other] of [
    ['陳杰', '陳傑'],
    ['佩君', '珮君'],
    ['志明', '誌明'],
    ['陈升', '陈昇'],
    ['光耀', '光燿']
  ] as const) {
    const both = [person('1', one), person('2', other)];
    expect(sameName(one, other), one).toBe(false);
    expect(mentionedPeople(`明天和${one}吃飯`, both), one).toEqual({
      single: [{ label: one, person: both[0] }],
      ambiguous: []
    });
    expect(mentionedPeople(`明天和${other}吃飯`, both), other).toEqual({
      single: [{ label: other, person: both[1] }],
      ambiguous: []
    });
    const evidence = `我朋友${other}请我吃饭`;
    const claim = {
      mention: `我朋友${other}`,
      name: other,
      relation: 'friend',
      polarity: 'affirm',
      speaker: 'self'
    } as const;
    const found = validateExtraction(evidence, { people: [{ ...claim, evidence, confidence: 1 }], traits: [] }, [
      both[0]!
    ]);
    expect(found.people, other).toMatchObject([{ action: 'new' }]);
  }
  expect(sameName('林悦', '林悅')).toBe(true);
  // A name on record in simplified characters can stand for both of them, so it is asked about.
  const jie = [person('1', '陈杰')];
  for (const typed of ['陳杰', '陳傑']) expect(mentionedPeople(`和${typed}吃飯`, jie).single).toHaveLength(1);
});
