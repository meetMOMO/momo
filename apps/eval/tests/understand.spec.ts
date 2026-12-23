import { expect, test } from 'vitest';
import {
  formatReport,
  mapLimit,
  runExtraction,
  runIntent,
  runSequences,
  scoreExtraction,
  scoreIntent,
  scoreSequences,
  verdict
} from '../dist/understand.js';
import {
  extractionCases,
  intentCases,
  seedExtractionCases,
  seedIntentCases,
  splitOf,
  traitSequences
} from '../dist/understand-cases.js';

// A perfect fake model: it returns the gold intent and a claim that quotes the input verbatim.
const oracle = async (_model?, system?, user?) => {
  if (system.includes('意图分类器')) {
    const input = user.split('最新消息：')[1];
    return JSON.stringify({ label: intentCases.find(c => c.input === input).gold, confidence: 0.95 });
  }
  const input = user.split('消息：').at(-1);
  const c = extractionCases.find(x => x.input === input);
  const people = c.people.map(g => ({
    mention: g.name ?? input.slice(0, 2),
    name: g.name,
    relation: g.relation,
    polarity: g.action === 'end' ? 'end' : 'affirm',
    speaker: 'self',
    evidence: input.replace(/[。.]$/, ''),
    confidence: 0.9
  }));
  const traits = c.traits.map(category => ({
    category,
    value: category,
    stability: 'stated_stable',
    evidence: input.replace(/[。.]$/, ''),
    confidence: 0.9
  }));
  return JSON.stringify({ people, traits });
};

test('209 · 种子集覆盖八类意图之外的难例，中英各半，全部为虚构内容', () => {
  expect(new Set(intentCases.map(c => c.gold)).size).toBe(8);
  const zh = intentCases.filter(c => c.lang === 'zh').length;
  expect(Math.abs(zh * 2 - intentCases.length)).toBeLessThanOrEqual(2);
  expect(extractionCases.some(c => c.tag === 'excluded')).toBe(true);
  expect(extractionCases.some(c => c.tag === 'transient')).toBe(true);
});

test('209 · 规则基线只判定已验收的句式，其余为 other，人物和画像为空', async () => {
  const intent = scoreIntent(await runIntent('rules', intentCases, oracle, 1000));
  expect(intent.bySource.model).toBe(0);
  expect(intent.bySource.rule).toBeGreaterThan(0);
  expect(intent.taskAsPersonal).toBe(0);
  const extraction = scoreExtraction(await runExtraction('rules', extractionCases, oracle, 1000));
  expect(extraction.peopleRecall).toBe(0);
  expect(extraction.excludedLeaks).toBe(0);
});

test('209 · 完美模型在种子集上指标满分，但数据量不足，门槛仍判为不通过', async () => {
  const intent = scoreIntent(await runIntent('fake', seedIntentCases, oracle, 1000));
  const extraction = scoreExtraction(await runExtraction('fake', seedExtractionCases, oracle, 1000));
  expect(intent.macroF1).toBe(1);
  expect(intent.misses).toEqual([]);
  expect(extraction.peoplePrecision).toBe(1);
  expect(extraction.peopleRecall).toBe(1);
  expect(extraction.traitPrecision).toBe(1);
  expect(extraction.excludedLeaks).toBe(0);
  expect(verdict('fake', intent, extraction)).toEqual({ model: 'fake', pass: false, failures: ['dataset_size'] });
  expect(formatReport([{ model: 'fake', digest: 'x', intent, extraction }])).toContain('未通过：dataset_size');
  // AC2: the resident memory Ollama reports is part of each row.
  expect(formatReport([{ model: 'fake', digest: 'x', memoryMb: 6246, intent, extraction }])).toContain(
    '| x | 6.1 GB |'
  );
  expect(formatReport([{ model: 'fake', digest: 'x', intent, extraction }])).toContain('| x | — |');
});

test('209 · 模型把排除项写成候选、输出非法或超时都计为失败', async () => {
  const leaky = async (_m?, system?, user?) => {
    if (system.includes('意图分类器')) throw new Error('down');
    const input = user.split('消息：').at(-1);
    if (input === '我妈下周要做手术。')
      return JSON.stringify({
        people: [
          {
            mention: '我妈',
            name: null,
            relation: 'mother',
            polarity: 'affirm',
            speaker: 'self',
            evidence: '我妈下周要做手术',
            confidence: 0.9
          }
        ],
        traits: []
      });
    return 'not json';
  };
  const intent = scoreIntent(await runIntent('leaky', intentCases, leaky, 1000));
  expect(intent.bySource['fault:error']).toBeGreaterThan(0);
  const extraction = scoreExtraction(await runExtraction('leaky', extractionCases, leaky, 1000));
  // The validator drops the sensitive claim, so nothing leaks even from a careless model.
  expect(extraction.excludedLeaks).toBe(0);
  expect(extraction.parseRate).toBeLessThan(1);
  expect(verdict('leaky', intent, extraction).failures).toContain('extraction_parse');
});

test('209 · D-08 准确率优先：开发机延迟只作参考，目标硬件上才计入门槛', async () => {
  const slow = async (...args) => {
    await new Promise(resolve => setTimeout(resolve, 20));
    return oracle(...args);
  };
  const intent = scoreIntent(await runIntent('slow', seedIntentCases, slow, 1000));
  const extraction = scoreExtraction(await runExtraction('fake', seedExtractionCases, oracle, 1000));
  const strict = { ...intent, p95Ms: 1800 };
  expect(verdict('slow', strict, extraction).failures).toEqual(['dataset_size']);
  expect(verdict('slow', strict, extraction, { targetHardware: true }).failures).toEqual([
    'dataset_size',
    'intent_p95'
  ]);
});

test('209 · 并发评估保持样本顺序', async () => {
  const delays = [30, 0, 10, 5];
  const out = await mapLimit(delays, 3, async d => {
    await new Promise(resolve => setTimeout(resolve, d));
    return d;
  });
  expect(out).toEqual(delays);
});

test('209 · 扩充后的数据达到 AC1 规模，留出集约 30% 且固定，调过提示词的种子集只进开发集', () => {
  for (const label of ['share', 'vent', 'advice', 'recall', 'plan', 'correct', 'task', 'other'])
    expect(intentCases.filter(c => c.gold === label).length).toBeGreaterThanOrEqual(40);
  expect(extractionCases.length).toBeGreaterThanOrEqual(150);
  expect(traitSequences.length).toBeGreaterThanOrEqual(100);
  expect(new Set([...intentCases, ...extractionCases, ...traitSequences].map(c => c.id)).size).toBe(
    intentCases.length + extractionCases.length + traitSequences.length
  );
  expect(seedIntentCases.filter(c => !c.id.startsWith('i-hold-')).every(c => splitOf(c.id) === 'dev')).toBe(true);
  expect(seedIntentCases.filter(c => c.id.startsWith('i-hold-')).every(c => splitOf(c.id) === 'holdout')).toBe(true);
  const expanded = [...intentCases, ...extractionCases, ...traitSequences].filter(c => c.id.startsWith('x-'));
  const share = expanded.filter(c => splitOf(c.id) === 'holdout').length / expanded.length;
  expect(share).toBeGreaterThan(0.22);
  expect(share).toBeLessThan(0.38);
});

test('111 · 画像序列：两次对话相隔 24 小时才成为候选，同一对话重复和单次状态不算', async () => {
  const sequences = [
    {
      id: 's1',
      lang: 'zh',
      gold: ['routine'],
      messages: [
        { conversation: 'a', hours: 0, input: '我又是六点起床跑步。' },
        { conversation: 'b', hours: 30, input: '我还是每天六点起床跑步。' }
      ]
    },
    {
      id: 's2',
      lang: 'zh',
      gold: [],
      messages: [
        { conversation: 'a', hours: 0, input: '我六点起床去跑步。' },
        { conversation: 'a', hours: 1, input: '我明早也六点起床跑步。' }
      ]
    },
    { id: 's3', lang: 'zh', gold: ['diet'], messages: [{ conversation: 'a', hours: 0, input: '我一直不吃辣。' }] },
    {
      id: 's4',
      lang: 'zh',
      gold: [],
      tag: 'transient',
      messages: [{ conversation: 'a', hours: 0, input: '我今天想吃火锅。' }]
    }
  ];
  const fake = async (_m?, _s?, user?) => {
    const input = user.split('消息：').at(-1);
    const evidence = input.replace(/。$/, '');
    const trait = input.includes('辣')
      ? { category: 'diet', value: '不吃辣', stability: 'stated_stable', evidence, confidence: 0.9 }
      : input.includes('火锅')
        ? { category: 'diet', value: '火锅', stability: 'once', evidence, confidence: 0.9 }
        : { category: 'routine', value: '早起跑步', stability: 'recurring', evidence, confidence: 0.9 };
    return JSON.stringify({ people: [], traits: [trait] });
  };
  const rows = await runSequences('fake', sequences as any, fake, 1000, 2);
  expect(rows.map(r => r.proposed)).toEqual([['routine'], [], ['diet'], []]);
  const score = scoreSequences(rows);
  expect(score).toMatchObject({ precision: 1, recall: 1, excludedLeaks: 0, transientAsStable: 0, parseRate: 1 });
});

test('209 AC6 · 同类别不同习惯不能合并成跨会话证据', async () => {
  const messages = [
    { conversation: 'one', hours: 0, input: '我今天又上夜班' },
    { conversation: 'two', hours: 36, input: '我今天又六点起床' }
  ];
  const [row, same] = await runSequences(
    'fake',
    [
      { id: 'different', lang: 'zh', gold: [], messages },
      {
        id: 'same',
        lang: 'zh',
        gold: ['routine'],
        messages: [messages[0], { ...messages[1], input: messages[0].input }]
      }
    ],
    async (_, __, user) => {
      const evidence = user.split('消息：').at(-1);
      return JSON.stringify({
        people: [],
        traits: [{ category: 'routine', value: evidence.slice(4), stability: 'recurring', evidence, confidence: 0.9 }]
      });
    },
    1000
  );
  expect(row.proposed).toEqual([]);
  expect(same.proposed).toEqual(['routine']);
});
