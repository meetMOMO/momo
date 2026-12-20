// 209. Export only fictional samples. Original IDs often contain the answer, so use opaque, shuffled IDs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { intentLabels, relationTypes, traitCategories, type IntentLabel } from '@meetmomo/momo-core';
import { extractionCases, intentCases, traitSequences } from './understand-cases.js';
import { v05Intent } from './understand-data/v05-intent.js';
import { v05People } from './understand-data/v05-people.js';
import { v05Sequences } from './understand-data/v05-sequences.js';
import { reviewPredictions } from './understand-data/review-predictions.js';

export const v05 = { intentCases: v05Intent, extractionCases: v05People, traitSequences: v05Sequences };
export type Batch = 'legacy' | 'v05';
export function batchOf(args: string[]): Batch {
  const choices = args.filter(a => a.startsWith('--batch'));
  if (!choices.length) return 'legacy';
  assert.ok(choices.length === 1 && choices[0] === '--batch=v05', '新题仅支持 --batch=v05');
  return 'v05';
}

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function prepare(source: typeof v05, legacy = false) {
  const { intentCases, extractionCases, traitSequences } = source;
  const data = [
    ...intentCases.map(({ id, lang, input, gold }) => ({ id, lang, input, task: 'intent' as const, gold })),
    ...extractionCases.map(({ id, lang, input, known, people, traits }) => ({
      id,
      lang,
      input,
      // Match the issued JSON exactly, which omits absent context.
      ...(known === undefined ? {} : { known }),
      task: 'extraction' as const,
      gold: { people, traits }
    })),
    ...traitSequences.map(({ id, lang, messages, gold }) => ({ id, lang, messages, task: 'sequence' as const, gold }))
  ];
  // Preserve all issued legacy packet IDs. New packets bind the scoring tags and difficulty too.
  const batch = hash(legacy ? data : source);
  const samples = data.map(({ id, gold, ...question }) => ({
    id: hash([batch, id]).slice(0, 16),
    sourceId: id,
    gold,
    question
  }));
  return { batch, samples };
}
const datasets = { legacy: prepare({ intentCases, extractionCases, traitSequences }, true), v05: prepare(v05) };
export function packet(reviewer: 'A' | 'B', which: Batch = 'legacy') {
  const { batch, samples } = datasets[which];
  const { aiModel, aiAnswers } = reviewPredictions[which];
  const sorted = samples
    .map(({ id, sourceId, question }) => ({ id, sourceId, question, order: hash([reviewer, id]) }))
    .sort((a, b) => a.order.localeCompare(b.order));
  const predictions = sorted.map(({ id, sourceId, question }) => {
    const answer = aiAnswers[sourceId];
    assert.ok(answer !== undefined, `缺少 AI 当前答案：${sourceId}`);
    normalize(answer, question.task);
    return [id, answer] as const;
  });
  return {
    batch,
    reviewer,
    intentLabels,
    relationTypes,
    traitCategories,
    questions: sorted.map(({ id, question }) => ({ id, ...question })),
    answers: Object.fromEntries(sorted.map(({ id }) => [id, null])) as Record<string, unknown>,
    aiModel,
    aiAnswers: Object.fromEntries(predictions)
  };
}

export function agreement(left: IntentLabel[], right: IntentLabel[]) {
  assert.ok(left.length && left.length === right.length);
  const n = left.length;
  const same = left.filter((value, i) => right[i] === value).length;
  const chance = intentLabels.reduce(
    (sum, label) => sum + left.filter(x => x === label).length * right.filter(x => x === label).length,
    0
  );
  const kappa = chance === n * n ? null : (same * n - chance) / (n * n - chance);
  return { n, same, kappa, meetsThreshold: kappa !== null && kappa >= 0.8 };
}

function normalize(value: unknown, task: string) {
  if (task === 'intent') {
    assert.ok(intentLabels.includes(value as IntentLabel), '意图缺失或无效');
    return value;
  }
  const row = value as {
    people: { name: string | null; action: string; relation: (typeof relationTypes)[number] }[];
    traits: string[];
  };
  const traits = task === 'sequence' ? value : row?.traits;
  assert.ok(
    Array.isArray(traits) && traits.every(label => traitCategories.includes(label)),
    '缺少画像类别，请用 [] 表示无候选'
  );
  if (task === 'sequence') return [...traits].sort();
  assert.ok(Array.isArray(row?.people), '缺少人物标注，请用 [] 表示无候选');
  const people = row.people.map(p => {
    assert.ok(
      ['new', 'alias', 'end'].includes(p?.action) &&
        relationTypes.includes(p.relation) &&
        (p.name === null || typeof p.name === 'string')
    );
    return JSON.stringify([p.action, p.relation, p.name]);
  });
  return { people: people.sort(), traits: [...traits].sort() };
}

type IssuedPacket = ReturnType<typeof packet>;
type Packet = Omit<IssuedPacket, 'aiModel' | 'aiAnswers'> & Partial<Pick<IssuedPacket, 'aiModel' | 'aiAnswers'>>;
export function scorePackets(a: Packet, b: Packet, which: Batch = 'legacy') {
  const { batch, samples } = datasets[which];
  for (const [reviewer, submitted] of [
    ['A', a],
    ['B', b]
  ] as const) {
    const expected = packet(reviewer, which);
    // Ignore object key order, but keep array order and every question field, including nested context.
    assert.ok(
      submitted.batch === batch &&
        submitted.reviewer === reviewer &&
        hash(submitted.intentLabels) === hash(expected.intentLabels) &&
        hash(submitted.relationTypes) === hash(expected.relationTypes) &&
        hash(submitted.traitCategories) === hash(expected.traitCategories) &&
        isDeepStrictEqual(submitted.questions, expected.questions),
      '请使用同一批未经修改的独立试题'
    );
    assert.equal(Object.keys(submitted.answers).length, samples.length);
  }
  const left: IntentLabel[] = [],
    right: IntentLabel[] = [];
  const adjudicate: string[] = [];
  const differsFromSource: string[] = [];
  for (const { id, question, gold } of samples) {
    const l = normalize(a.answers[id], question.task),
      r = normalize(b.answers[id], question.task);
    if (question.task === 'intent') {
      left.push(l as IntentLabel);
      right.push(r as IntentLabel);
    }
    if (hash(l) !== hash(r)) adjudicate.push(id);
    else if (hash(l) !== hash(normalize(gold, question.task))) differsFromSource.push(id);
  }
  return { batch, total: samples.length, intent: agreement(left, right), adjudicate, differsFromSource };
}

type Review = ReturnType<typeof scorePackets>;

// A third reviewer receives only items needing a decision, without either reviewer's answers or the source key.
export function adjudication(report: Review, which: Batch = report.batch === datasets.legacy.batch ? 'legacy' : 'v05') {
  const pending = new Set([...report.adjudicate, ...report.differsFromSource]);
  const { batch, questions, aiModel, aiAnswers } = packet('A', which);
  assert.equal(report.batch, batch);
  assert.ok(report.intent.meetsThreshold, '意图双人标注 κ 未达到 0.8');
  const disputed = questions.filter(q => pending.has(q.id));
  assert.equal(disputed.length, pending.size, '裁决题目不属于本批');
  return {
    batch,
    reviewer: 'C',
    questions: disputed,
    answers: Object.fromEntries(disputed.map(({ id }) => [id, null])) as Record<string, unknown>,
    aiModel,
    aiAnswers: Object.fromEntries(disputed.map(({ id }) => [id, aiAnswers[id]]))
  };
}

async function readPacket(folder: string, code: 'A' | 'B'): Promise<Packet> {
  return JSON.parse(await readFile(join(folder, code + '.json'), 'utf8'));
}
async function readReviews(folder: string, which: Batch) {
  return scorePackets(await readPacket(folder, 'A'), await readPacket(folder, 'B'), which);
}

export async function verifyReview(folder: string, which: Batch = 'legacy') {
  // Always recompute agreement from the original packets. Never trust a pasted summary or threshold flag.
  const report = await readReviews(folder, which);
  const expected = adjudication(report, which);
  // A prior round's C must not silently count as evidence after A or B is replaced.
  const submitted = await readFile(join(folder, 'C.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && !expected.questions.length) return null;
    throw error;
  });
  if (submitted !== null) {
    const c: ReturnType<typeof adjudication> = JSON.parse(submitted);
    assert.ok(
      c.reviewer === 'C' &&
        c.batch === report.batch &&
        isDeepStrictEqual(c.questions, expected.questions) &&
        c.answers &&
        typeof c.answers === 'object' &&
        !Array.isArray(c.answers) &&
        Object.keys(c.answers).length === expected.questions.length,
      '请使用本批两份标注对应的裁决题卡'
    );
    const key = new Map(datasets[which].samples.map(sample => [sample.id, sample.gold]));
    for (const { id, task } of expected.questions) {
      assert.ok(
        hash(normalize(c.answers[id], task)) === hash(normalize(key.get(id), task)),
        '裁决与冻结答案不同，请修正题库后重新制卡和复核'
      );
    }
  }
  return { ...report, adjudicated: expected.questions.length };
}

export function verifyV05Review(folder: string) {
  return verifyReview(folder, 'v05');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const which = batchOf(args);
  const [action, folder, extra] = args.filter(a => !a.startsWith('--batch='));
  assert.ok(
    folder && extra === undefined && ['create', 'score', 'adjudicate', 'verify'].includes(action!),
    '用法：pnpm eval:labels create|score|adjudicate|verify 目录 [--batch=v05]'
  );
  const save = async (code: string, value: unknown) =>
    writeFile(join(folder, code + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (action === 'create') {
    await mkdir(folder, { recursive: true });
    for (const code of ['A', 'B'] as const) await save(code, packet(code, which));
    console.log({ batch: datasets[which].batch, samples: datasets[which].samples.length });
  } else {
    const report = action === 'verify' ? await verifyReview(folder, which) : await readReviews(folder, which);
    if (action === 'adjudicate') await save('C', adjudication(report, which));
    console.log(JSON.stringify(report, null, 2));
  }
}
