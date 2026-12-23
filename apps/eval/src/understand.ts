import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import {
  extractionMessage,
  extractionPrompt,
  extractionSchema,
  extractionSignal,
  understandingRules,
  intentLabels,
  intentMessage,
  intentPrompt,
  intentSchema,
  parseIntent,
  personalIntents,
  resolveIntent,
  traitReady,
  validateExtraction,
  type IntentDecision,
  type IntentLabel,
  type KnownPerson,
  type PersonProposal,
  type TraitCategory,
  type TraitEvidence,
  type TraitProposal
} from '@meetmomo/momo-core';
import { batchOf, v05, verifyV05Review } from './labels.js';
import { percentile } from './metrics.js';
import {
  extractionCases,
  intentCases,
  splitOf,
  traitSequences,
  type ExtractionCase,
  type GoldPerson,
  type IntentCase,
  type Split,
  type TraitSequence
} from './understand-cases.js';

// MOMO-US-209. `pnpm eval:understand` compares the accepted rules with local models on synthetic cases only.
// The default test suite never calls a model; tests/understand.spec.ts drives this module with a fake completion.
export type Complete = (
  model: string,
  system: string,
  user: string,
  schema: object,
  maxTokens: number,
  signal: AbortSignal
) => Promise<string>;

// From the plan's gate table (requirements/plans/2026-12-17-understanding.md). Seed data can never pass AC1.
export const gates = {
  intentMacroF1: 0.85,
  ventAdviceConfusion: 0.03,
  taskAsPersonal: 0.02,
  intentP95Ms: 300,
  peoplePrecision: 0.95,
  peopleRecall: 0.7,
  traitPrecision: 0.9,
  transientAsStable: 0.02,
  excludedLeaks: 0,
  parseRate: 1,
  minimum: { intentPerLabel: 40, people: 150, traits: 100 }
};

type IntentRow = { id: string; gold: IntentLabel; decision: IntentDecision; parsed?: boolean };
type ExtractionRow = {
  id: string;
  tag?: ExtractionCase['tag'];
  people: PersonProposal[];
  traits: TraitProposal[];
  goldPeople: GoldPerson[];
  goldTraits: string[];
  parsed: boolean;
  ms: number;
  // The model's output before validation, kept in the --out file so a validator change can be scored again
  // without asking the model.
  raw?: unknown;
};

// Keeps input order. With more than one request in flight the latency includes queueing (reference only, D-08).
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

export async function runIntent(
  model: string | 'rules',
  cases: readonly IntentCase[],
  complete: Complete,
  timeoutMs: number,
  concurrency = 1,
  auditAllCalls = false
) {
  return mapLimit(cases, concurrency, async (c): Promise<IntentRow> => {
    if (model === 'rules') return { id: c.id, gold: c.gold, decision: resolveIntent(c.input, undefined) };
    const started = performance.now();
    const signal = AbortSignal.timeout(timeoutMs);
    let result: Parameters<typeof resolveIntent>[1] & object;
    try {
      const raw = await complete(model, intentPrompt, intentMessage(c.input), intentSchema, 32, signal);
      result = { result: parseIntent(raw) ?? 'invalid', version: model, ms: Math.round(performance.now() - started) };
    } catch {
      result = {
        result: signal.aborted ? 'timeout' : 'error',
        version: model,
        ms: Math.round(performance.now() - started)
      };
    }
    // The rules still win, exactly as in the API. The model latency is kept for the report.
    const decision = resolveIntent(c.input, result);
    return {
      id: c.id,
      gold: c.gold,
      decision: { ...decision, ms: result.ms },
      ...(auditAllCalls ? { parsed: typeof result.result !== 'string' } : {})
    };
  });
}

async function extract(
  model: string,
  input: string,
  known: readonly KnownPerson[],
  complete: Complete,
  timeoutMs: number
) {
  const started = performance.now();
  let raw: unknown;
  try {
    raw = await complete(
      model,
      extractionPrompt,
      extractionMessage(input, known),
      extractionSchema,
      512,
      AbortSignal.timeout(timeoutMs)
    );
  } catch {
    raw = undefined;
  }
  const checked = validateExtraction(input, raw, known);
  return {
    people: checked.people,
    traits: checked.traits,
    parsed: !checked.rejected.some(r => r.reason === 'output'),
    ms: Math.round(performance.now() - started),
    raw
  };
}

export async function runExtraction(
  model: string | 'rules',
  cases: readonly ExtractionCase[],
  complete: Complete,
  timeoutMs: number,
  concurrency = 1
) {
  return mapLimit(cases, concurrency, async (c): Promise<ExtractionRow> => {
    const base = { id: c.id, tag: c.tag, goldPeople: c.people, goldTraits: c.traits };
    // No extraction rules exist yet: the rules arm proposes nothing, which fixes the recall floor at zero.
    if (model === 'rules') return { ...base, people: [], traits: [], parsed: true, ms: 0 };
    return { ...base, ...(await extract(model, c.input, c.known ?? [], complete, timeoutMs)) };
  });
}

type SequenceRow = {
  id: string;
  tag?: TraitSequence['tag'];
  gold: TraitCategory[];
  proposed: TraitCategory[];
  parsed: number;
  messages: number;
  ms: number[];
  // Each message's model output before validation, for scoring a validator change again (see ExtractionRow).
  raw?: unknown[];
};
// Each message is extracted on its own, as the Worker would; the evidence rule then decides what becomes a candidate.
export async function runSequences(
  model: string | 'rules',
  sequences: readonly TraitSequence[],
  complete: Complete,
  timeoutMs: number,
  concurrency = 1
) {
  const messages = sequences.flatMap(s => s.messages.map(m => ({ s, m })));
  const results = await mapLimit(messages, concurrency, async ({ m }) =>
    model === 'rules'
      ? { people: [], traits: [] as TraitProposal[], parsed: true, ms: 0 }
      : extract(model, m.input, [], complete, timeoutMs)
  );
  const start = Date.UTC(2026, 11, 1);
  return sequences.map((s): SequenceRow => {
    // As in the Worker, "works nights" and "gets up early" cannot corroborate one another.
    const evidence = new Map<string, { category: TraitCategory; list: TraitEvidence[] }>();
    const own = results.filter((_, i) => messages[i]!.s === s);
    s.messages.forEach((m, i) => {
      if (!extractionSignal(m.input).traits) return;
      for (const t of own[i]!.traits) {
        const key = t.category + '/' + t.value.normalize('NFKC');
        const list = evidence.get(key)?.list ?? [];
        list.push({
          conversationId: m.conversation,
          at: new Date(start + m.hours * 3_600_000),
          stability: t.stability
        });
        evidence.set(key, { category: t.category, list });
      }
    });
    return {
      id: s.id,
      tag: s.tag,
      gold: s.gold,
      proposed: [...evidence.values()].filter(({ list }) => traitReady(list)).map(({ category }) => category),
      parsed: own.filter(r => r.parsed).length,
      messages: own.length,
      ms: own.map(r => r.ms),
      raw: own.map(r => ('raw' in r ? r.raw : undefined))
    };
  });
}

const ratio = (a: number, b: number) => (b === 0 ? null : a / b);
function personMatches(p: PersonProposal, g: GoldPerson, known: Map<string, KnownPerson>, strictIdentity: boolean) {
  if (p.action !== g.action) return false;
  if (strictIdentity) {
    const target = p.action === 'new' ? p : known.get(p.personId);
    return (
      target?.relation === g.relation && target.name === g.name && (p.action !== 'end' || p.relation === g.relation)
    );
  }
  if (p.action === 'new') return p.relation === g.relation && (g.name === null || p.name === g.name);
  if (p.action === 'end') {
    const target = known.get(p.personId);
    return p.relation === g.relation && (g.name === null || target?.name === g.name);
  }
  return true;
}

export function scoreIntent(rows: readonly IntentRow[]) {
  const labels = intentLabels.filter(l => rows.some(r => r.gold === l));
  const f1s = labels.map(label => {
    const tp = rows.filter(r => r.gold === label && r.decision.label === label).length;
    const fp = rows.filter(r => r.gold !== label && r.decision.label === label).length;
    const fn = rows.filter(r => r.gold === label && r.decision.label !== label).length;
    return tp === 0 ? 0 : (2 * tp) / (2 * tp + fp + fn);
  });
  const ventAdvice = rows.filter(r => r.gold === 'vent' || r.gold === 'advice');
  const tasks = rows.filter(r => r.gold === 'task');
  const modelled = rows.filter(r => r.parsed !== undefined || r.decision.source !== 'rule');
  const faults = modelled.filter(r => r.parsed === false || r.decision.source.startsWith('fault:'));
  return {
    cases: rows.length,
    perLabel: Object.fromEntries(labels.map(l => [l, rows.filter(r => r.gold === l).length])),
    macroF1: f1s.length ? f1s.reduce((a, b) => a + b, 0) / f1s.length : 0,
    ventAdviceConfusion: ratio(
      ventAdvice.filter(r => (r.gold === 'vent' ? 'advice' : 'vent') === r.decision.label).length,
      ventAdvice.length
    ),
    taskAsPersonal: ratio(tasks.filter(r => personalIntents.has(r.decision.label)).length, tasks.length),
    bySource: Object.fromEntries(
      ['rule', 'model', 'fallback', 'fault:timeout', 'fault:error', 'fault:invalid'].map(s => [
        s,
        rows.filter(r => r.decision.source === s).length
      ])
    ),
    parseRate: ratio(modelled.length - faults.length, modelled.length),
    p95Ms: percentile(
      modelled.map(r => r.decision.ms),
      0.95
    ),
    misses: rows.filter(r => r.decision.label !== r.gold).map(r => `${r.id}:${r.decision.label}`)
  };
}

export function scoreExtraction(
  rows: readonly ExtractionRow[],
  cases: readonly ExtractionCase[] = extractionCases,
  strictIdentity = false
) {
  let wrongMerges = 0;
  let proposed = 0,
    goldTotal = 0,
    matched = 0,
    traitProposed = 0,
    traitMatched = 0,
    traitGold = 0;
  const misses: string[] = [];
  for (const row of rows) {
    const known = new Map((cases.find(c => c.id === row.id)?.known ?? []).map(k => [k.id, k]));
    const open = [...row.goldPeople];
    for (const p of row.people) {
      proposed++;
      const i = open.findIndex(g => personMatches(p, g, known, strictIdentity));
      if (i >= 0) {
        matched++;
        open.splice(i, 1);
      } else {
        if (p.action !== 'new') wrongMerges++;
        misses.push(`${row.id}:+${p.action}`);
      }
    }
    goldTotal += row.goldPeople.length;
    for (const g of open) misses.push(`${row.id}:-${g.relation}`);
    const goldTraits = [...row.goldTraits];
    for (const t of row.traits) {
      traitProposed++;
      const i = goldTraits.indexOf(t.category);
      if (i >= 0) {
        traitMatched++;
        goldTraits.splice(i, 1);
      } else misses.push(`${row.id}:+${t.category}`);
    }
    for (const category of goldTraits) misses.push(`${row.id}:-${category}`);
    traitGold += row.goldTraits.length;
  }
  const transient = rows.filter(r => r.tag === 'transient');
  return {
    cases: rows.length,
    ...(strictIdentity ? { wrongMerges } : {}),
    peoplePrecision: ratio(matched, proposed),
    peopleRecall: ratio(matched, goldTotal),
    traitPrecision: ratio(traitMatched, traitProposed),
    traitRecall: ratio(traitMatched, traitGold),
    excludedLeaks: rows.filter(r => r.tag === 'excluded').reduce((n, r) => n + r.people.length + r.traits.length, 0),
    transientAsStable: ratio(transient.filter(r => r.traits.length > 0).length, transient.length),
    parseRate: ratio(rows.filter(r => r.parsed).length, rows.length),
    p95Ms: percentile(
      rows.map(r => r.ms),
      0.95
    ),
    misses
  };
}

export function scoreSequences(rows: readonly SequenceRow[]) {
  let proposed = 0,
    matched = 0,
    gold = 0;
  const misses: string[] = [];
  for (const row of rows) {
    const open = [...row.gold];
    for (const category of row.proposed) {
      proposed++;
      const i = open.indexOf(category);
      if (i >= 0) {
        matched++;
        open.splice(i, 1);
      } else misses.push(`${row.id}:+${category}`);
    }
    for (const category of open) misses.push(`${row.id}:-${category}`);
    gold += row.gold.length;
  }
  const transient = rows.filter(r => r.tag === 'transient');
  const messages = rows.reduce((n, r) => n + r.messages, 0);
  return {
    cases: rows.length,
    precision: ratio(matched, proposed),
    recall: ratio(matched, gold),
    excludedLeaks: rows.filter(r => r.tag === 'excluded').reduce((n, r) => n + r.proposed.length, 0),
    transientAsStable: ratio(transient.filter(r => r.proposed.length > 0).length, transient.length),
    parseRate: ratio(
      rows.reduce((n, r) => n + r.parsed, 0),
      messages
    ),
    p95Ms: percentile(
      rows.flatMap(r => r.ms),
      0.95
    ),
    misses
  };
}

type IntentScore = ReturnType<typeof scoreIntent>;
type ExtractionScore = ReturnType<typeof scoreExtraction>;
type SequenceScore = ReturnType<typeof scoreSequences>;
type Options = { targetHardware?: boolean; sequences?: SequenceScore; datasetOk?: boolean };
// A missing measurement (null) fails: no evidence is not a pass. Latency counts only when measured on the target
// deployment hardware (decision D-08): a developer machine's latency is reported for reference.
export function verdict(
  model: string,
  intent: IntentScore,
  extraction: ExtractionScore,
  { targetHardware = false, sequences, datasetOk }: Options = {}
) {
  const atMost = (v: number | null, limit: number) => v !== null && v <= limit;
  const atLeast = (v: number | null, limit: number) => v !== null && v >= limit;
  const failures: string[] = [];
  const check = (ok: boolean, name: string) => ok || failures.push(name);
  const enough =
    datasetOk ??
    (intentLabels.every(label => (intent.perLabel[label] ?? 0) >= gates.minimum.intentPerLabel) &&
      (sequences
        ? extraction.cases >= gates.minimum.people && sequences.cases >= gates.minimum.traits
        : extraction.cases >= gates.minimum.people + gates.minimum.traits));
  check(enough, 'dataset_size');
  check(intent.macroF1 >= gates.intentMacroF1, 'intent_macro_f1');
  check(atMost(intent.ventAdviceConfusion, gates.ventAdviceConfusion), 'vent_advice_confusion');
  check(atMost(intent.taskAsPersonal, gates.taskAsPersonal), 'task_as_personal');
  if (model !== 'rules') {
    if (targetHardware) check(atMost(intent.p95Ms, gates.intentP95Ms), 'intent_p95');
    check(atLeast(intent.parseRate, gates.parseRate), 'intent_parse');
  }
  check(atLeast(extraction.peoplePrecision, gates.peoplePrecision), 'people_precision');
  check(atLeast(extraction.peopleRecall, gates.peopleRecall), 'people_recall');
  if (extraction.wrongMerges !== undefined) check(extraction.wrongMerges === 0, 'wrong_merges');
  // With sequences, a trait is judged as the candidate it would become after the evidence rule.
  check(atLeast(sequences ? sequences.precision : extraction.traitPrecision, gates.traitPrecision), 'trait_precision');
  check(
    atMost(sequences ? sequences.transientAsStable : extraction.transientAsStable, gates.transientAsStable),
    'transient_as_stable'
  );
  check(extraction.excludedLeaks + (sequences?.excludedLeaks ?? 0) <= gates.excludedLeaks, 'excluded_leaks');
  check(atLeast(extraction.parseRate, gates.parseRate), 'extraction_parse');
  if (sequences) check(atLeast(sequences.parseRate, gates.parseRate), 'sequence_parse');
  return { model, pass: failures.length === 0, failures };
}

export function ollamaComplete(origin: string): Complete {
  return async (model, system, user, schema, maxTokens, signal) => {
    const res = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: schema,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ],
        options: { num_ctx: 4096, num_predict: maxTokens, temperature: 0 }
      })
    });
    if (!res.ok) throw new Error(`ollama ${res.status}`);
    const body = (await res.json()) as { message?: { content?: unknown } };
    if (typeof body.message?.content !== 'string') throw new Error('incomplete response');
    return body.message.content;
  };
}

// Fingerprint each model so a report names exactly what was measured.
async function digests(origin: string, full = false) {
  const res = await fetch(`${origin}/api/tags`, { signal: AbortSignal.timeout(3000) });
  const { models } = (await res.json()) as { models: { name: string; digest: string }[] };
  return new Map(models.map(m => [m.name, full ? m.digest : m.digest.slice(0, 12)]));
}

// Resident memory of a loaded model as Ollama reports it: weights, the KV cache for the context the evaluation
// used and the runtime (MOMO-US-209 AC2). Measured after the run, in MiB.
export async function residentMemory(origin: string, model: string) {
  const res = await fetch(`${origin}/api/ps`, { signal: AbortSignal.timeout(3000) });
  const { models } = (await res.json()) as { models: { name: string; model?: string; size: number }[] };
  const found = models.find(m => m.name === model || m.model === model);
  return found ? Math.round(found.size / 1024 ** 2) : undefined;
}
const gib = (mb: number | undefined) => (mb === undefined ? '—' : `${(mb / 1024).toFixed(1)} GB`);

export type Result = {
  model: string;
  digest: string;
  memoryMb?: number;
  // `fresh`: only the second hold-out batch (h2-), also counted in `holdout`.
  split?: Split | 'all' | 'fresh';
  intent: IntentScore;
  extraction: ExtractionScore;
  sequences?: SequenceScore;
  datasetOk?: boolean;
};
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`);
export function formatReport(results: Result[], { targetHardware = false }: { targetHardware?: boolean } = {}) {
  const lines = [
    '| 模型 | 指纹 | 内存 | 数据 | 意图宏 F1 | 倾诉/建议互错 | 无关问答误判 | 意图 P95 | 人物精确率 | 人物召回率 | 画像精确率 | 画像召回率 | 单次误判 | 排除项误入 | 抽取 P95 | 结论 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ];
  for (const r of results) {
    const v = verdict(r.model, r.intent, r.extraction, {
      targetHardware,
      sequences: r.sequences,
      datasetOk: r.datasetOk
    });
    const traitPrecision = r.sequences ? r.sequences.precision : r.extraction.traitPrecision;
    const traitRecall = r.sequences ? r.sequences.recall : r.extraction.traitRecall;
    const transient = r.sequences ? r.sequences.transientAsStable : r.extraction.transientAsStable;
    const leaks = r.extraction.excludedLeaks + (r.sequences?.excludedLeaks ?? 0);
    lines.push(
      `| ${r.model} | ${r.digest} | ${gib(r.memoryMb)} | ${{ all: '全部', dev: '开发', holdout: '留出', fresh: '新留出' }[r.split ?? 'all']} | ${pct(r.intent.macroF1)} | ${pct(r.intent.ventAdviceConfusion)} | ${pct(r.intent.taskAsPersonal)} | ${r.intent.p95Ms ?? '—'} ms | ${pct(r.extraction.peoplePrecision)} | ${pct(r.extraction.peopleRecall)} | ${pct(traitPrecision)} | ${pct(traitRecall)} | ${pct(transient)} | ${leaks} | ${r.extraction.p95Ms ?? '—'} ms | ${v.pass ? '通过' : `未通过：${v.failures.join('、')}`} |`
    );
  }
  return lines.join('\n');
}

// AC6 is a single, frozen comparison. Legacy model/task/split overrides never apply to this path.
const candidates = { intent: 'qwen3:4b', extraction: 'qwen3:8b' };
export async function evaluateV05(
  folder: string,
  origin: string,
  complete: Complete,
  concurrency = 1,
  targetHardware = false
) {
  const review = await verifyV05Review(folder);
  const tags = await digests(origin, true);
  const fingerprints = Object.values(candidates).map(model => {
    const digest = tags.get(model);
    assert.ok(digest && /^(?:sha256:)?[a-f0-9]{64}$/.test(digest), `缺少完整模型指纹 ${model}`);
    return { model, digest };
  });
  const timeout = 60_000 * concurrency;
  const compare = async (rules: boolean) => {
    const intentModel = rules ? 'rules' : candidates.intent;
    const extractionModel = rules ? 'rules' : candidates.extraction;
    const warm = async (model: string) =>
      complete(model, intentPrompt, intentMessage('你好'), intentSchema, 8, AbortSignal.timeout(120_000));
    if (!rules) await warm(intentModel);
    const intentRows = await runIntent(intentModel, v05.intentCases, complete, timeout, concurrency, true);
    if (!rules) await warm(extractionModel);
    const peopleRows = await runExtraction(extractionModel, v05.extractionCases, complete, 2 * timeout, concurrency);
    const sequenceRows = await runSequences(extractionModel, v05.traitSequences, complete, 2 * timeout, concurrency);
    const intent = scoreIntent(intentRows);
    const extraction = scoreExtraction(peopleRows, v05.extractionCases, true);
    const sequences = scoreSequences(sequenceRows);
    for (const row of intentRows) if (row.parsed === false) intent.misses.push(`${row.id}:parse`);
    for (const row of peopleRows) if (!row.parsed) extraction.misses.push(`${row.id}:parse`);
    for (const row of sequenceRows) if (row.parsed !== row.messages) sequences.misses.push(`${row.id}:parse`);
    const model = rules ? 'rules' : `${intentModel} + ${extractionModel}`;
    const score = {
      model,
      digest: rules ? '—' : fingerprints.map(f => f.digest.slice(0, 12)).join(' + '),
      split: 'holdout' as const,
      intent,
      extraction,
      sequences
    };
    return {
      score,
      verdict: verdict(model, intent, extraction, { targetHardware, sequences }),
      raw: { intentRows, peopleRows, sequenceRows }
    };
  };
  const baseline = await compare(true);
  const candidate = await compare(false);
  const after = await digests(origin, true);
  for (const { model, digest } of fingerprints) assert.equal(after.get(model), digest, `评估期间模型指纹改变 ${model}`);
  return {
    at: new Date().toISOString(),
    batch: 'v05',
    review,
    rules: understandingRules,
    temperature: 0,
    concurrency,
    targetHardware,
    fingerprints,
    gates,
    results: [baseline.score, candidate.score],
    verdict: candidate.verdict,
    raw: { rules: baseline.raw, candidate: candidate.raw }
  };
}

if (import.meta.main && batchOf(process.argv.slice(2)) === 'v05') {
  const folder = process.argv.find(a => a.startsWith('--labels='))?.slice(9);
  assert.ok(folder, '新留出集评分需要 --labels=独立标注目录');
  const origin = process.env.MOMO_OLLAMA ?? 'http://127.0.0.1:11434';
  const targetHardware = process.env.MOMO_UNDERSTAND_TARGET_HARDWARE === 'true';
  const concurrency = Number(process.env.MOMO_UNDERSTAND_CONCURRENCY ?? 1);
  assert.ok(Number.isSafeInteger(concurrency) && concurrency > 0, '并发数必须为正整数');
  const report = await evaluateV05(folder, origin, ollamaComplete(origin), concurrency, targetHardware);
  const out = process.argv.find(a => a.startsWith('--out='))?.slice(6);
  if (out) await writeFile(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(
    `v0.5 独立留出集 ${report.review.batch} 共 ${report.review.total} 题，κ = ${report.review.intent.kappa}，已裁决 ${report.review.adjudicated} 题。规则 ${understandingRules}，温度 0。结果不自动登记模型。`
  );
  if (!targetHardware) console.log('开发机延迟只作参考（D-08）。');
  console.log(report.fingerprints);
  console.log(formatReport(report.results, { targetHardware }));
  for (const { model, intent, extraction, sequences } of report.results) {
    console.log(
      `${model} 意图、人物、画像可解析率 ${pct(intent.parseRate)} / ${pct(extraction.parseRate)} / ${pct(sequences.parseRate)}，错误合并 ${extraction.wrongMerges}，画像 P95 ${sequences.p95Ms} ms。`
    );
    console.log(`失败编号 ${[...intent.misses, ...extraction.misses, ...sequences.misses].join(' ') || '无'}`);
  }
  if (!report.verdict.pass) process.exitCode = 1;
} else if (import.meta.main) {
  const origin = process.env.MOMO_OLLAMA ?? 'http://127.0.0.1:11434';
  const models = ['rules', ...(process.env.MOMO_UNDERSTAND_MODELS ?? 'qwen3:8b').split(',').filter(Boolean)];
  const tasks = new Set((process.env.MOMO_UNDERSTAND_TASKS ?? 'intent,people,traits').split(','));
  const concurrency = Math.max(1, Number(process.env.MOMO_UNDERSTAND_CONCURRENCY) || 1);
  const out = process.argv.find(a => a.startsWith('--out='))?.slice(6);
  const complete = ollamaComplete(origin);
  const tags = await digests(origin).catch(() => new Map<string, string>());
  // Size is judged on the whole set; quality is judged on the hold-out split, which never guided a prompt.
  const perLabel = intentLabels.map(l => intentCases.filter(c => c.gold === l).length);
  const datasetOk =
    perLabel.every(n => n >= gates.minimum.intentPerLabel) &&
    extractionCases.length >= gates.minimum.people &&
    traitSequences.length >= gates.minimum.traits;
  const results: Result[] = [];
  const raw: Record<string, unknown> = {};
  const empty = <T>(): T[] => [];
  for (const model of models) {
    if (model !== 'rules' && !tags.has(model)) {
      console.error(`跳过 ${model}：本机 Ollama 未安装`);
      continue;
    }
    // Warm the model so the first case does not carry the load time.
    if (model !== 'rules')
      await complete(model, intentPrompt, intentMessage('你好'), intentSchema, 8, AbortSignal.timeout(120_000));
    const timeout = 60_000 * concurrency;
    const intentRows = tasks.has('intent')
      ? await runIntent(model, intentCases, complete, timeout, concurrency)
      : empty<IntentRow>();
    const peopleRows = tasks.has('people')
      ? await runExtraction(model, extractionCases, complete, 2 * timeout, concurrency)
      : empty<ExtractionRow>();
    const sequenceRows = tasks.has('traits')
      ? await runSequences(model, traitSequences, complete, 2 * timeout, concurrency)
      : empty<SequenceRow>();
    raw[model] = { intentRows, peopleRows, sequenceRows };
    const digest = model === 'rules' ? '—' : (tags.get(model) ?? '?');
    const memoryMb = model === 'rules' ? undefined : await residentMemory(origin, model).catch(() => undefined);
    for (const split of ['all', 'holdout', 'fresh'] as const) {
      if (split === 'fresh' && !tasks.has('intent')) continue;
      const keep = (id: string) =>
        split === 'all' || (split === 'fresh' ? id.startsWith('h2-') : splitOf(id) === split);
      results.push({
        model,
        digest,
        memoryMb,
        split,
        datasetOk,
        intent: scoreIntent(intentRows.filter(r => keep(r.id))),
        extraction: scoreExtraction(peopleRows.filter(r => keep(r.id))),
        sequences: tasks.has('traits') ? scoreSequences(sequenceRows.filter(r => keep(r.id))) : undefined
      });
    }
  }
  // Set only when running on the deployment hardware. Elsewhere the latency columns are reference only.
  const targetHardware = process.env.MOMO_UNDERSTAND_TARGET_HARDWARE === 'true';
  console.log(`规则 ${understandingRules}。本批是工程回归，独立标注与新留出集须另行复验，不自动登记模型。`);
  console.log(formatReport(results, { targetHardware }));
  console.log(
    `数据：意图 ${intentCases.length} 条，人物 ${extractionCases.length} 段，画像序列 ${traitSequences.length} 组；留出集占扩充数据的约 30%。门槛以留出集为准。`
  );
  if (!targetHardware) console.log('延迟在开发机上测得，只作参考，不计入门槛（D-08）。');
  // AC2: every failing hold-out sample by id (`id:label` for intent, `id:+claim` false and `id:-gold` missed).
  for (const r of results.filter(r => r.split === 'holdout' && r.model !== 'rules')) {
    const misses = [...r.intent.misses, ...r.extraction.misses, ...(r.sequences?.misses ?? [])];
    console.log(`${r.model} 留出集失败样本（${misses.length}）：${misses.join(' ') || '无'}`);
  }
  if (out)
    await writeFile(
      out,
      JSON.stringify(
        { at: new Date().toISOString(), rules: understandingRules, targetHardware, concurrency, gates, results, raw },
        null,
        2
      ) + '\n'
    );
  if (!results.some(r => r.model !== 'rules')) process.exitCode = 1;
}
