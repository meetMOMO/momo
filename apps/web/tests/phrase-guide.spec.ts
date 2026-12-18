import { describe, expect, test } from 'vitest';
import {
  corrections,
  cues,
  eventProposals,
  extractionSignal,
  fewerQuestionsNow,
  habitRequest,
  invitesQuestion,
  localReply,
  mentionedPeople,
  overlaps,
  preferenceQuestions,
  proposals,
  questionText,
  resolveDate,
  ruleIntent,
  usesProfile,
  validateExtraction,
  type KnownPerson
} from '@meetmomo/momo-core';
import { guideHobbies, phraseGuide, type RuleId } from '../src/phrase-guide-data.ts';

// The chat's phrase guide may only promise what the rules do. Every hit must fire its rule and every miss must
// not, using the rule functions the API and the Worker call, in one fixed world: Friday 2026-12-18 in Shanghai,
// blue as the current color, running as a current hobby, a confirmed concert next Saturday, and two confirmed
// people (sister 林悦 and partner 阿杰).
const at = new Date('2026-12-18T02:00:00Z');
const zone = 'Asia/Shanghai';
const color = '蓝色';
const hobbies = new Set(['跑步']);
const upcoming = [{ id: 'event-1', title: '看演唱会', date: resolveDate('下周六', at, zone)! }];
const known: KnownPerson[] = [
  { id: 'person-1', name: '林悦', aliases: ['我姐'], relation: 'sibling' },
  { id: 'person-2', name: '阿杰', aliases: ['男朋友'], relation: 'partner' }
];

// What a faithful extraction model returns for each people and trait example. The validator in core decides
// whether it becomes a suggestion, as it does for the real model's output.
const person = (mention: string, name: string | null, relation: string, evidence: string, polarity = 'affirm') => ({
  mention,
  name,
  relation,
  polarity,
  speaker: 'self',
  evidence,
  confidence: 0.9
});
const trait = (category: string, value: string, stability: string, evidence: string) => ({
  category,
  value,
  stability,
  evidence,
  confidence: 0.9
});
const claims: Record<string, { people?: object[]; traits?: object[] }> = {
  我同事小王今天请我喝奶茶: { people: [person('同事小王', '小王', 'colleague', '我同事小王今天请我喝奶茶')] },
  我家的猫叫团子: { people: [person('我家的猫', '团子', 'pet', '我家的猫叫团子')] },
  我和阿杰分手了: { people: [person('阿杰', '阿杰', 'partner', '我和阿杰分手了', 'end')] },
  '我一直是夜猫子，基本凌晨两点才睡': { traits: [trait('routine', '夜猫子', 'stated_stable', '我一直是夜猫子')] },
  我从来不吃辣: { traits: [trait('diet', '不吃辣', 'stated_stable', '我从来不吃辣')] },
  我一直远程办公: { traits: [trait('work_style', '远程办公', 'stated_stable', '我一直远程办公')] },
  我每天早上六点起床跑步: { traits: [trait('routine', '早起跑步', 'recurring', '我每天早上六点起床跑步')] }
};
// The Worker asks the model only when the pre-filter finds a person or trait cue.
function extraction(text: string) {
  const signal = extractionSignal(text, known);
  if (!signal.people && !signal.traits) return { people: [], traits: [] };
  const claim = claims[text];
  if (!claim) throw new Error(`Add what a faithful extraction model returns for “${text}”`);
  return validateExtraction(text, JSON.stringify({ people: [], traits: [], ...claim }), known);
}

// buildContext's cues: a question that names a recorded detail (not a statement that records one), and the
// words that ask for an earlier record instead of the current one.
const asksPast = /以前|之前|原来|过去|曾经|最早|最初|一开始|昨天|前天|\d+月\d+[日号]/;
function recalls(text: string) {
  const topics = preferenceQuestions(text);
  const named = Object.values(cues).some(cue => cue.test(text)) || !!topics.color || !!topics.preference;
  return named && !proposals(text, at).length;
}
const fact = (text: string, ...keys: string[]) => proposals(text, at, color, hobbies).some(p => keys.includes(p.key));
const mode = (text: string) => localReply(text, 'warm').mode;

const checks: Record<RuleId, (text: string) => boolean> = {
  name: text => fact(text, 'name'),
  city: text => fact(text, 'city'),
  color: text => fact(text, 'color'),
  hobby: text => fact(text, 'preference'),
  search: text => fact(text, 'housing', 'job'),
  cityCorrection: text => corrections(text, at, zone).length > 0,
  recallNow: text => recalls(text) && !asksPast.test(text),
  recallPast: text => recalls(text) && asksPast.test(text),
  recallHobby: text => !!preferenceQuestions(text).preference,
  listen: text => mode(text) === 'listen',
  advice: text => mode(text) === 'advice',
  // The engine lets an invitation win, so a request for fewer questions must not also read as one.
  noQuestion: text => fewerQuestionsNow(text) && !invitesQuestion(text),
  oneQuestion: text => invitesQuestion(text),
  task: text => ruleIntent(text) === 'task',
  language: text => questionText(text) !== text.trim(),
  event: text => eventProposals(text, at, zone).some(e => !e.proposal.replaces),
  reschedule: text => eventProposals(text, at, zone, upcoming).some(e => !!e.proposal.replaces),
  eventMention: text => upcoming.some(e => overlaps(e.title, text) || overlaps(text, e.title)),
  habit: text => habitRequest(text),
  person: text => extraction(text).people.some(p => p.action === 'new'),
  personEnd: text => extraction(text).people.some(p => p.action === 'end'),
  personMention: text => mentionedPeople(text, known).single.length > 0,
  trait: text => extraction(text).traits.length > 0,
  // Confirmed traits are read only for a turn the rules mark as a plan or advice (engine.ts).
  traitUse: text => usesProfile(ruleIntent(text) ?? 'other', text),
  // Nothing in the rules catches these, so only an intent model changes the reply.
  modelOnly: text => !ruleIntent(text) && mode(text) === 'chat' && !usesProfile('other', text)
};

const rules = phraseGuide.flatMap(section => section.rules);
const examples = rules.flatMap(rule => [
  ...rule.hits.map(p => [rule.id, p.text, true] as const),
  ...(rule.misses ?? []).map(p => [rule.id, p.text, false] as const)
]);

describe('说法指南', () => {
  test.each(examples)('%s · %s → %s', (id, text, fires) => expect(checks[id](text)).toBe(fires));

  test('每条规则只出现一次，都有例句和两种语言的说明', () => {
    expect(rules.map(r => r.id).sort()).toEqual(Object.keys(checks).sort());
    for (const section of phraseGuide) {
      expect(section.rules.length).toBeGreaterThan(0);
      for (const copy of [section.title, section.summary]) expect(copy['zh-CN'] && copy.en).toBeTruthy();
    }
    for (const rule of rules) {
      expect(rule.hits.length).toBeGreaterThan(0);
      const texts = [...rule.hits, ...(rule.misses ?? [])].map(p => p.text);
      expect(new Set(texts).size).toBe(texts.length);
      for (const copy of [rule.title, rule.effect]) expect(copy['zh-CN'] && copy.en).toBeTruthy();
      for (const miss of rule.misses ?? []) expect(miss.note?.['zh-CN'] && miss.note.en).toBeTruthy();
    }
  });

  test('列出的爱好都能记住，中英文都一样', () => {
    for (const hobby of guideHobbies['zh-CN']) expect(fact(`我喜欢${hobby}`, 'preference')).toBe(true);
    for (const hobby of guideHobbies.en) expect(fact(`I like ${hobby}.`, 'preference')).toBe(true);
  });

  test('倾听说明里的接着说仍在倾听，30 分钟后或要建议时结束', () => {
    const asked = { input: '先听我说', ageMs: 60_000 };
    expect(localReply('我接着说', 'warm', [asked]).mode).toBe('listen');
    expect(localReply('后来我才知道原因', 'warm', [asked]).mode).toBe('listen');
    expect(localReply('我接着说', 'warm', [{ ...asked, ageMs: 31 * 60_000 }]).mode).toBe('chat');
    expect(localReply('现在可以给我一个小建议了', 'warm', [asked]).mode).toBe('advice');
  });

  test('交流习惯的例句在这一轮也不追问', () => {
    const habit = rules.find(r => r.id === 'habit')!;
    for (const { text } of habit.hits) expect(checks.noQuestion(text)).toBe(true);
  });

  test('人和习惯的反例在调用模型之前就被排除', () => {
    for (const rule of rules.filter(r => ['person', 'personEnd', 'personMention', 'trait'].includes(r.id)))
      for (const { text } of rule.misses ?? [])
        expect(extractionSignal(text, known)).toEqual({ people: false, traits: false });
  });
});
