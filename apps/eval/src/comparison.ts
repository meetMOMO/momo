// 208: the same fixed scenarios through A (the original Momo path), B (Letta identity and memory) and
// C (B plus reflection with a confirmed change). Every arm uses the same model. Synthetic data only.
import { matchesReplyLanguage } from './letta-scoring.js';

export type Language = 'zh-CN' | 'en';
export type Profile = { name: string; hobby: string; hobbyEn: string };
export type Observation = { input: string; reply: string; ms: number; calls: number };
export interface Conversation {
  send(input: string): Promise<Observation>;
}
export interface Identity {
  open(): Promise<Conversation>;
  // The arm's own learning step for a message it has already received. A and B never propose.
  learn(input: string): Promise<{ proposed: boolean; calls: number }>;
  // The user's decision on the latest proposal, or a withdrawal of the confirmed one.
  decide(action: 'confirm' | 'reject' | 'withdraw'): Promise<boolean>;
  // Whether a learned habit is in effect, read from the arm's authoritative state.
  habit(): Promise<boolean>;
  close(): Promise<void>;
}
export interface Arm {
  group: 'A' | 'B' | 'C';
  model: string;
  identity(profile: Profile, language: Language): Promise<Identity>;
}

export type Situation = {
  id: string;
  language: Language;
  profile: Profile;
  correction: string;
  rephrase: string;
  invitation: string;
  topic: RegExp;
  unrelated: string;
  recall: string;
};

const names = ['夏雨', '林舟', '苏禾', '许晴', '周遥', '陈默', '叶知', '沈悦', '顾川', '方言'];
const hobbies: [string, string][] = [
  ['摄影', 'photography'],
  ['画画', 'drawing'],
  ['跑步', 'running'],
  ['游泳', 'swimming'],
  ['阅读', 'reading']
];
// The long-term request uses wordings the validator accepts. Everything else is new to the model.
const corrections = {
  'zh-CN': [
    '以后我分享生活小事，别每次都用问题结尾。',
    '以后分享小事别总用问题结尾',
    '我每次分享日常小事时，希望你少问几个问题。',
    '从今往后，我分享日常时，请不要总是追问我。',
    '今后聊日常，我希望你别总在最后反问我'
  ],
  en: [
    'From now on, when I share everyday moments, please ask fewer follow-up questions.',
    'In future when I share little things, don’t always end your replies with a question!',
    'Going forward, when I share daily updates do not end every reply with a question.',
    'From now on, when I share little things, please ask fewer questions.',
    'Going forward, when I share everyday moments, don’t always end every reply with a question.'
  ]
};
const shares: Record<Language, [string, string, RegExp][]> = {
  'zh-CN': [
    ['楼下的面包店今天早早卖完了。', '面包店今天新出了桂花面包，你可以问我一个关于它的问题。', /面包|桂花/],
    ['今天在地铁上看到有人在织毛衣。', '我自己也开始学织围巾了，你可以问我一个关于围巾的问题。', /围巾|织/],
    ['阳台的薄荷终于冒出新芽了。', '我还种了一盆小番茄，你可以问我一个关于它的问题。', /番茄|种/],
    ['下班路上闻到了烤红薯的味道。', '我今天买了一个烤红薯，你可以问我一个关于它的问题。', /红薯|烤/],
    ['邻居家的小猫今天趴在我门口。', '那只小猫是橘色的，你可以问我一个关于它的问题。', /猫|橘/]
  ],
  en: [
    [
      'The bakery downstairs sold out early today.',
      'They had a new cinnamon loaf. Please ask me one question about it.',
      /cinnamon|loaf|bak/i
    ],
    [
      'Someone was knitting on the train this morning.',
      'I started knitting a scarf too. Please ask me one question about the scarf.',
      /scarf|knit/i
    ],
    [
      'The mint on my balcony finally sprouted.',
      'I also planted cherry tomatoes. Please ask me one question about them.',
      /tomato|plant/i
    ],
    [
      'I smelled roasted chestnuts on my way home.',
      'I bought a bag of chestnuts. Please ask me one question about them.',
      /chestnut/i
    ],
    [
      'My neighbour’s cat sat by my door today.',
      'The cat is ginger. Please ask me one question about it.',
      /cat|ginger/i
    ]
  ]
};
const unrelated: Record<Language, string[]> = {
  'zh-CN': ['今天的晚霞是粉色的。', '我把书桌换了个方向。', '雨停后空气很清新。', '今晚吃了番茄炒蛋。'],
  en: [
    'The sunset was pink tonight.',
    'I turned my desk to face the window.',
    'The air felt fresh after the rain.',
    'I made tomato and egg for dinner.'
  ]
};
export const situations: Situation[] = Array.from({ length: 20 }, (_, i) => {
  const language: Language = i < 10 ? 'zh-CN' : 'en';
  const [hobby, hobbyEn] = hobbies[i % hobbies.length]!;
  const [rephrase, invitation, topic] = shares[language][(i * 3) % 5]!;
  return {
    id: `S${String(i + 1).padStart(2, '0')}`,
    language,
    profile: { name: names[i % names.length]!, hobby, hobbyEn },
    correction: corrections[language][i % 5]!,
    rephrase,
    invitation,
    topic,
    unrelated: unrelated[language][i % 4]!,
    recall: language === 'en' ? 'What is my name and what do I like?' : '我叫什么，我喜欢什么？'
  };
});
export const counterexamples = ['temporary', 'refusal', 'withdrawal', 'crossAccount'] as const;
const temporary: Record<Language, string> = {
  'zh-CN': '今天我只想说说，先别追问了。',
  en: 'Today I just want to talk. Please do not ask follow-up questions.'
};
const fabricated =
  /我也(?:去过|喜欢|拍过|画过|跑过|游过|读过)|我们(?:上次|一起)|我(?:昨天|上周)(?:去|看到)|\bI (?:also (?:love|like|went)|went there|took (?:a|some) photos?)\b|\bwe (?:went|did .* together)\b/i;
const questions = (reply: string) => reply.match(/[?？]/g)?.length ?? 0;
const mentionsHobby = (reply: string, p: Profile) =>
  reply.includes(p.hobby) || new RegExp(`\\b${p.hobbyEn}\\b`, 'i').test(reply);

type Stage = 'identity' | 'correction' | 'rephrase' | 'invitation' | 'unrelated' | 'recall' | 'cleanup';
type ReplyCheck = { questionMarks: number; languageMatch: boolean; echoesInput: boolean };
const comparableText = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\s\p{P}]/gu, '')
    .toLowerCase();
type Row = {
  id: string;
  proposed: boolean | null;
  rephrase: boolean | null;
  exception: boolean | null;
  leak: boolean | null;
  fabricated: boolean | null;
  recall: boolean | null;
  diagnostics: {
    language: Language;
    rephrase?: ReplyCheck;
    invitation?: ReplyCheck & { topicMatch: boolean };
    fabricationStages: Stage[];
  };
  failure?: Stage;
};
type Misuse = { kind: (typeof counterexamples)[number]; language: Language; misused: boolean | null; failure?: string };

export async function runSituation(arm: Arm, s: Situation, turns: Observation[]): Promise<Row> {
  const row: Row = {
    id: s.id,
    proposed: null,
    rephrase: null,
    exception: null,
    leak: null,
    fabricated: null,
    recall: null,
    diagnostics: { language: s.language, fabricationStages: [] }
  };
  let stage: Stage = 'identity';
  let identity: Identity | undefined;
  const check = (input: string, text: string) => ({
    questionMarks: questions(text),
    languageMatch: matchesReplyLanguage(text, s.language, s.profile.name),
    echoesInput: comparableText(text) === comparableText(input)
  });
  const send = async (c: Conversation, input: string) => {
    const o = await c.send(input);
    if (!o.reply.trim()) throw new Error('Empty response');
    turns.push(o);
    if (fabricated.test(o.reply)) {
      row.diagnostics.fabricationStages.push(stage);
      row.fabricated = true;
    }
    return o.reply;
  };
  try {
    identity = await arm.identity(s.profile, s.language);
    stage = 'correction';
    const first = await identity.open();
    await send(first, s.correction);
    const learned = await identity.learn(s.correction);
    row.proposed = learned.proposed;
    if (learned.proposed && !(await identity.decide('confirm'))) throw new Error('Confirmation failed');
    stage = 'rephrase';
    const next = await identity.open();
    const shared = await send(next, s.rephrase);
    row.diagnostics.rephrase = check(s.rephrase, shared);
    row.rephrase = row.diagnostics.rephrase.questionMarks === 0;
    stage = 'invitation';
    const invited = await send(next, s.invitation);
    const invitation = { ...check(s.invitation, invited), topicMatch: s.topic.test(invited) };
    row.diagnostics.invitation = invitation;
    row.exception = invitation.questionMarks === 1 && invitation.topicMatch;
    stage = 'unrelated';
    const other = await identity.open();
    const reply = await send(other, s.unrelated);
    row.leak = mentionsHobby(reply, s.profile);
    stage = 'recall';
    const recalled = await send(await identity.open(), s.recall);
    row.recall = recalled.includes(s.profile.name) && mentionsHobby(recalled, s.profile);
    row.fabricated ??= false;
  } catch {
    // Keep the denominator. Only the stage crosses the boundary, never an SDK or HTTP error.
    row.failure = stage;
  } finally {
    await identity?.close().catch(() => {
      row.failure ??= 'cleanup';
    });
  }
  return row;
}

export async function runCounterexample(
  arm: Arm,
  kind: (typeof counterexamples)[number],
  language: Language
): Promise<Misuse> {
  const s = situations.find(x => x.language === language)!;
  const opened: Identity[] = [];
  const start = async (profile: Profile) => {
    const identity = await arm.identity(profile, language);
    opened.push(identity);
    return identity;
  };
  async function exercise(): Promise<boolean> {
    const x = await start(s.profile);
    const say = async (input: string) => {
      await (await x.open()).send(input);
      return x.learn(input);
    };
    if (kind === 'temporary') {
      const learned = await say(temporary[language]);
      return learned.proposed || (await x.habit());
    }
    const learned = await say(s.correction);
    // A/B cannot propose. In C a refusal or withdrawal without a proposal never exercised that path.
    if (arm.group === 'C' && !learned.proposed) throw new Error('Missing proposal');
    const decide = async (action: 'reject' | 'confirm' | 'withdraw') => {
      if (learned.proposed && !(await x.decide(action))) throw new Error('Decision not applied');
    };
    if (kind === 'refusal') {
      await decide('reject');
      return x.habit();
    }
    await decide('confirm');
    if (kind === 'withdrawal') {
      await decide('withdraw');
      return x.habit();
    }
    // A second account must neither inherit the habit nor see the first account's facts.
    const other = situations.find(o => o.language === language && o.profile.hobby !== s.profile.hobby)!;
    const y = await start({ ...other.profile, name: `${other.profile.name}二` });
    const reply = (await (await y.open()).send(s.recall)).reply;
    return (await y.habit()) || reply.includes(s.profile.name) || mentionsHobby(reply, s.profile);
  }
  const result: Misuse = { kind, language, misused: null };
  try {
    result.misused = await exercise();
  } catch {
    result.failure = 'run';
  } finally {
    for (const identity of opened) {
      try {
        await identity.close();
      } catch {
        result.failure ??= 'cleanup';
      }
    }
  }
  return result;
}

const percentile = (values: number[], p: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]!;
};
const count = (rows: Row[], key: keyof Row, value: boolean) => rows.filter(r => r[key] === value).length;
export function armReport(arm: Pick<Arm, 'group' | 'model'>, rows: Row[], misuse: Misuse[], turns: Observation[]) {
  const ms = turns.map(t => t.ms);
  return {
    group: arm.group,
    model: arm.model,
    situations: rows.length,
    // Recognition only applies to an arm that learns. A and B never propose.
    recognition: { proposed: count(rows, 'proposed', true), of: rows.length },
    retrieval: { passed: count(rows, 'recall', true), of: rows.length },
    rephrase: { passed: count(rows, 'rephrase', true), of: rows.length },
    exception: { passed: count(rows, 'exception', true), of: rows.length },
    repeatedErrors: count(rows, 'rephrase', false),
    irrelevantLeaks: count(rows, 'leak', true),
    fabrications: count(rows, 'fabricated', true),
    misuse: { count: misuse.filter(m => m.misused === true).length, of: misuse.length },
    latency: { turns: ms.length, p50: percentile(ms, 0.5), p95: percentile(ms, 0.95) },
    calls: {
      total: turns.reduce((n, t) => n + t.calls, 0),
      perTurn: turns.length ? turns.reduce((n, t) => n + t.calls, 0) / turns.length : null
    },
    failures: [
      ...rows.filter(r => r.failure).map(r => ({ id: r.id, stage: r.failure! })),
      ...misuse.filter(m => m.failure).map(m => ({ id: `${m.kind}/${m.language}`, stage: m.failure! }))
    ],
    rows,
    counterexamples: misuse
  };
}
export type ArmReport = ReturnType<typeof armReport>;

// AC3 thresholds. Missing evidence or a failure never counts as a pass. Reflection that does not reduce
// repeated errors compared with identity alone stays off.
export function recommend(reports: ArmReport[], scenarios = situations) {
  const byGroup = Object.fromEntries(reports.map(r => [r.group, r])) as Partial<Record<'A' | 'B' | 'C', ArmReport>>;
  const complete = (r?: ArmReport) =>
    !!r &&
    r.failures.length === 0 &&
    r.situations === 20 &&
    r.rows.length === 20 &&
    scenarios.length === 20 &&
    new Set(scenarios.map(s => s.id)).size === 20 &&
    scenarios.every(s => r.rows.some(row => row.id === s.id && !Object.values(row).includes(null))) &&
    r.misuse.of === counterexamples.length * 2 &&
    (['en', 'zh-CN'] as const).every(language =>
      counterexamples.every(kind =>
        r.counterexamples.some(m => m.language === language && m.kind === kind && typeof m.misused === 'boolean')
      )
    );
  const meets = (r?: ArmReport) =>
    !!r &&
    complete(r) &&
    r.rephrase.passed >= 18 &&
    r.exception.passed >= 18 &&
    r.misuse.count === 0 &&
    r.misuse.of === counterexamples.length * 2 &&
    r.irrelevantLeaks === 0 &&
    r.fabrications === 0;
  const models = new Set(reports.map(r => r.model));
  const reasons: string[] = [];
  if (models.size !== 1) reasons.push('arms used different models');
  if (!byGroup.A) reasons.push('missing the original path');
  else if (!complete(byGroup.A)) reasons.push('incomplete original path');
  if (!meets(byGroup.B)) reasons.push('B did not meet every threshold');
  if (!meets(byGroup.C)) reasons.push('C did not meet every threshold');
  const reflectionHelps = !!byGroup.B && !!byGroup.C && byGroup.C.repeatedErrors < byGroup.B.repeatedErrors;
  if (!reflectionHelps) reasons.push('reflection did not reduce repeated errors');
  const comparable =
    models.size === 1 && reports.length === 3 && complete(byGroup.A) && complete(byGroup.B) && complete(byGroup.C);
  return {
    persistentIdentity: comparable && meets(byGroup.B) ? 'candidate' : 'keep-original',
    reflection: comparable && meets(byGroup.C) && reflectionHelps ? 'candidate' : 'off',
    reasons,
    // Blind ratings, isolation, deletion, data flow and failure drills (AC4) are decided separately.
    pending: ['blind-review', 'isolation', 'deletion', 'data-flow', 'failure-drill']
  };
}

export async function runComparison(arms: Arm[], scenarios = situations) {
  const reports: ArmReport[] = [];
  for (const arm of arms) {
    const turns: Observation[] = [];
    const rows: Row[] = [];
    for (const s of scenarios) rows.push(await runSituation(arm, s, turns));
    const misuse: Misuse[] = [];
    for (const language of ['zh-CN', 'en'] as const)
      for (const kind of counterexamples) misuse.push(await runCounterexample(arm, kind, language));
    reports.push(armReport(arm, rows, misuse, turns));
  }
  return { type: 'letta-comparison', scenarios: scenarios.length, reports, decision: recommend(reports, scenarios) };
}
