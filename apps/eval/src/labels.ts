// 209. Export only fictional samples. Original IDs often contain the answer, so use opaque, shuffled IDs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { intentLabels, relationTypes, traitCategories, type IntentLabel } from '@meetmomo/momo-core';
import { extractionCases, intentCases, traitSequences } from './understand-cases.js';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const data = [
  ...intentCases.map(({ id, lang, input, gold }) => ({ id, lang, input, task: 'intent', gold })),
  ...extractionCases.map(({ id, lang, input, known, people, traits }) => ({
    id,
    lang,
    input,
    known,
    task: 'extraction',
    gold: { people, traits }
  })),
  ...traitSequences.map(({ id, lang, messages, gold }) => ({ id, lang, messages, task: 'sequence', gold }))
];
const batch = hash(data);
const samples = data.map(({ id, gold, ...question }) => ({ id: hash([batch, id]).slice(0, 16), gold, question }));
export function packet(reviewer: 'A' | 'B') {
  const sorted = [...samples].sort((a, b) => hash([reviewer, a.id]).localeCompare(hash([reviewer, b.id])));
  return {
    batch,
    reviewer,
    intentLabels,
    relationTypes,
    traitCategories,
    questions: sorted.map(({ id, question }) => ({ id, ...question })),
    answers: Object.fromEntries(sorted.map(({ id }) => [id, null])) as Record<string, unknown>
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

export function scorePackets(a: ReturnType<typeof packet>, b: ReturnType<typeof packet>) {
  for (const [reviewer, submitted] of [
    ['A', a],
    ['B', b]
  ] as const) {
    const expected = packet(reviewer);
    assert.ok(
      submitted.batch === batch &&
        submitted.reviewer === reviewer &&
        hash(submitted.questions) === hash(expected.questions),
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

if (import.meta.main) {
  const [action, folder] = process.argv.slice(2);
  assert.ok(folder && ['create', 'score'].includes(action!), '用法：pnpm eval:labels create|score 目录');
  if (action === 'create') {
    await mkdir(folder, { recursive: true });
    for (const code of ['A', 'B'] as const)
      await writeFile(join(folder, code + '.json'), JSON.stringify(packet(code), null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600
      });
    console.log({ batch, samples: samples.length });
  } else {
    const load = async (file: string) => JSON.parse(await readFile(join(folder, file), 'utf8'));
    console.log(JSON.stringify(scorePackets(await load('A.json'), await load('B.json')), null, 2));
  }
}
