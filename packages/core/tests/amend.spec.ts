import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  amendAnswer,
  amendment,
  amendReply,
  claimsRemembered,
  mayAmend,
  mentionsCorrecting,
  mentionsKeeping,
  misstatement,
  noteRequest,
  withoutChange,
  type NamedChange,
  type Saved
} from '../dist/index.js';

// MOMO-US-119. Each set was written by somebody who had not seen the rules. The first was used to write them. The second
// and the third met them once before the rules learned from them, and only that run is a measurement: 12 of 30 and 22 of
// 40 corrections were read, with 1 of 30 and 0 of 40 other sentences taken for one. `after` is what is offered to the
// user today, and null marks one that no rule reads. That is harmless as long as nobody is told that it was changed.
type Known = { title: string; date: string } | { name: string; relation: string } | { text: string };
type Sets = Record<
  'first' | 'second' | 'third',
  { yes: { saved: Known; said: string; after: string | null }[]; no: { saved?: Known; said: string }[] }
>;
const sets = JSON.parse(readFileSync(new URL('corrections.json', import.meta.url), 'utf8')) as Sets;
const at = new Date('2026-12-24T04:00:00Z');
const zone = 'Asia/Shanghai';
const item = (known: Known, id: number) =>
  ({
    kind: 'title' in known ? 'event' : 'name' in known ? 'person' : 'note',
    id: `${id}`,
    ...('name' in known ? { aliases: [] } : {}),
    ...known
  }) as Saved;
const change = (said: string, saved: Saved[]) => {
  const found = amendment(said, saved, at, zone);
  return found?.kind === 'change' ? found.change : undefined;
};
const interview: Saved = { kind: 'event', id: 'i', title: '参加面试', date: '2027-01-02' };
const dentist: Saved = { kind: 'event', id: 'd', title: '看牙', date: '2027-01-02' };

describe.each(Object.entries(sets))('119.1 · 第 %s 批说法', (_name, { yes, no }) => {
  const others = yes.map(({ saved }, i) => item(saved, i));
  test('认出的更正，改成的内容正确，也不会改到别的条目', () => {
    for (const [i, { saved, said, after }] of yes.entries()) {
      expect(change(said, [item(saved, i)])?.after ?? null, said).toBe(after);
      // Among everything else that is saved it finds the same one, or asks which.
      const among = amendment(said, others, at, zone);
      if (among?.kind === 'change') expect(among.change.target.id, said).toBe(`${i}`);
    }
  });
  test('不是在更正记忆的话，不改也不问', () => {
    for (const { saved, said } of no)
      for (const list of [others, saved ? [item(saved, 999)] : []])
        expect(amendment(said, list, at, zone), said).toBeUndefined();
  });
});

test('119.1 · 日期按说话那天和那件事所在的月份理解', () => {
  for (const [said, after] of [
    ['说错了，是下周日', '2027-01-03'],
    ['说错了，是周日', '2027-01-03'],
    ['说错了，是1月8号', '2027-01-08'],
    ['面试不是2号，是9号', '2027-01-09'],
    ['面试不是下周六，是下周日', '2027-01-03']
  ] as const)
    expect(change(said, [interview]), said).toMatchObject({ field: 'date', before: '2027-01-02', after });
  // Not a day, the same day, or without knowing where the user is.
  for (const said of ['面试不是2号，是32号', '说错了，是1月2号'])
    expect(change(said, [interview]), said).toBeUndefined();
  expect(amendment('说错了，是下周日', [interview], at, null)).toBeUndefined();
  expect(change('不对，停车位是C区', [{ kind: 'note', id: 'n', text: '停车位在地下二层B区' }])?.after).toBe(
    '停车位在地下二层C区'
  );
});

test('119.4 · 点了名就改那一件，没点名又有两件就问', () => {
  expect(amendment('说错了，是下周日', [interview, dentist], at, zone)).toMatchObject({
    kind: 'which',
    changes: [{ target: { id: 'i' } }, { target: { id: 'd' } }]
  });
  expect(change('看牙说错了，是下周日', [interview, dentist])?.target.id).toBe('d');
  expect(amendment('说错了，是下周日', [], at, zone)).toBeUndefined();
});

test('119.6 · 转述、假设、不确定和真的变了，都不算更正', () => {
  for (const said of [
    '面试改到下周日了',
    '小林说面试不是下周六，是下周日',
    '如果面试不是下周六，是下周日就好了',
    '面试是不是下周日？',
    '面试好像不是下周六，可能是下周日',
    '老师今天把答案讲错了，是下周日'
  ]) {
    expect(amendment(said, [interview], at, zone), said).toBeUndefined();
  }
  expect(mayAmend('今天天气不错')).toBe(false);
});

test('119.1 · 只有简短的同意或拒绝才算回答', () => {
  for (const said of ['对', '嗯，改吧', '好的', '是的，谢谢', 'yes', 'Yes, please.', 'go ahead'])
    expect(amendAnswer(said), said).toBe('yes');
  for (const said of ['不用了', '算了', '别改', 'no', 'never mind']) expect(amendAnswer(said), said).toBe('no');
  for (const said of ['对了，今天下雨', '好累', '不想上班', '好的面试官会笑', 'no idea what to wear', '是下周一'])
    expect(amendAnswer(said), said).toBeUndefined();
});

test('119.3 · 喜好和称呼说错了，读出新的和否认的', () => {
  expect(misstatement('说错了，我喜欢的是蓝色')).toMatchObject({ text: '我喜欢蓝色', slipped: true });
  expect(misstatement('我喜欢的不是紫色，是蓝色')).toMatchObject({ text: '我喜欢蓝色', denied: ['紫色'] });
  expect(misstatement('我现在喜欢绿色')).toBeUndefined();
  expect(misstatement('我朋友说错了，我喜欢蓝色')).toBeUndefined();
});

test('119.8 · 改成敏感内容时不给出新内容', () => {
  const note: Saved = { kind: 'note', id: 'n', text: '我周三下午去游泳' };
  const found = amendment('不是游泳，是去看抑郁症', [note], at, zone);
  expect(found).toEqual({ kind: 'sensitive', target: { kind: 'note', id: 'n' }, before: note.text });
});

test('119.4 · 答复写明原值和新值，没有改动时不会说改好了', () => {
  const moved: NamedChange = {
    target: { kind: 'event', id: 'i' },
    field: 'date',
    before: '2027-01-02',
    after: '2027-01-03',
    label: '参加面试'
  };
  expect(amendReply('zh-CN', { kind: 'ask', change: moved })).toMatch(/2027-01-02（周六）.*2027-01-03（周日）/);
  expect(amendReply('en', { kind: 'ask', change: moved })).toMatch(/2027-01-02 \(Sat\).*2027-01-03 \(Sun\)/);
  expect(mentionsCorrecting('说错了，是下周日')).toBe(true);
  expect(mentionsCorrecting('我同事说错了')).toBe(false);
  for (const [language, draft] of [
    ['zh-CN', '好的，已经帮你改好了。'],
    ['zh-CN', '我更新了，以后就按下周日记。'],
    ['en', 'Done, I have updated it for you.']
  ] as const)
    expect(withoutChange(language, draft), draft).toMatch(/没有改动|Nothing I keep was changed/);
  expect(withoutChange('zh-CN', '那就下周日见分晓。')).toBe('那就下周日见分晓。');
});

test('115.6 · 问还记不记得，不是要求记住', () => {
  for (const said of [
    'Remember the sunset we watched together last time?',
    'Do you remember my name?',
    '还记得我们上次一起看的那场日落吗？',
    '记得我说过的那家店吗？'
  ]) {
    expect(noteRequest(said), said).toBeUndefined();
    expect(mentionsKeeping(said), said).toBe(false);
  }
  for (const said of ['能记住我怕狗吗？', '帮我记得我怕狗好吗', 'Can you remember that I like tulips?'])
    expect(mentionsKeeping(said), said).toBe(true);
  expect(claimsRemembered('我记住了')).toBe(true);
});
