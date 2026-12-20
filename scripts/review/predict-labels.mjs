// Generate predictions on the fictional review sets using the current local model and evaluation pipeline.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { v05 } from '../../apps/eval/dist/labels.js';
import { extractionCases, intentCases, traitSequences } from '../../apps/eval/dist/understand-cases.js';
import { mapLimit, ollamaComplete, runExtraction, runIntent, runSequences } from '../../apps/eval/dist/understand.js';
import {
  extractionRules,
  extractionSignal,
  intentLabels,
  relationTypes,
  traitCategories,
  understandingRules
} from '../../packages/core/dist/understanding.js';

const [directory, option, extra] = process.argv.slice(2);
const batches = { v05, legacy: { intentCases, extractionCases, traitSequences } };
const selection = option?.slice('--batch='.length);
assert.ok(
  directory && extra === undefined && (!option || (option.startsWith('--batch=') && Object.hasOwn(batches, selection))),
  'node scripts/review/predict-labels.mjs <directory> [--batch=v05|legacy]'
);
const concurrency = Number(process.env.MOMO_REVIEW_CONCURRENCY ?? 4);
assert.ok(Number.isSafeInteger(concurrency) && concurrency > 0, '并发数必须为正整数');

const origin = 'http://127.0.0.1:11434';
const model = 'qwen3:8b';
const complete = ollamaComplete(origin);
const timeout = 180_000;

async function fingerprint() {
  const response = await fetch(`${origin}/api/tags`, { signal: AbortSignal.timeout(3000), redirect: 'error' });
  assert.ok(response.ok, `Ollama 模型清单读取失败 ${response.status}`);
  const { models } = await response.json();
  const digest = models.find(entry => entry.name === model)?.digest;
  assert.ok(typeof digest === 'string' && /^(?:sha256:)?[a-f0-9]{64}$/.test(digest), `缺少完整模型指纹 ${model}`);
  return digest;
}

const digest = await fingerprint();
const aiModel = `${model} · ${understandingRules} / ${extractionRules} · ${digest}`;
const checkFingerprint = async () => assert.equal(await fingerprint(), digest, '生成期间模型指纹改变');

async function predict(task, question, generate) {
  const { id, lang, input, known = [] } = question;
  if (task === 'intent') {
    const [row] = await runIntent(model, [{ id, lang, input }], generate, timeout, 1, true);
    assert.ok(row.parsed, '意图模型输出无法解析');
    return row.decision.label;
  }
  if (task === 'extraction') {
    // The Worker skips model calls without person or trait cues.
    const signal = extractionSignal(input, known);
    if (!signal.people && !signal.traits) return { people: [], traits: [] };
    const [row] = await runExtraction(model, [{ id, lang, input, known, people: [], traits: [] }], generate, timeout);
    assert.ok(row.parsed, '抽取模型输出无法解析');
    const existing = new Map(known.map(person => [person.id, person]));
    const people = row.people.map(person => {
      const target = person.action === 'new' ? person : existing.get(person.personId);
      assert.ok(target, '抽取模型返回未知人物');
      return { action: person.action, relation: target.relation, name: target.name };
    });
    return { people, traits: [...new Set(row.traits.map(trait => trait.category))] };
  }
  // Only messages with a trait cue can contribute evidence in runSequences.
  const messages = question.messages.filter(message => extractionSignal(message.input).traits);
  if (!messages.length) return [];
  const [row] = await runSequences(model, [{ id, lang, messages, gold: [] }], generate, timeout);
  assert.equal(row.parsed, row.messages, '画像模型输出无法解析');
  return [...new Set(row.proposed)];
}

const validTraits = values => Array.isArray(values) && values.every(value => traitCategories.includes(value));
function validAnswer(task, answer) {
  if (task === 'intent') return intentLabels.includes(answer);
  if (task === 'sequence') return validTraits(answer);
  return (
    Array.isArray(answer?.people) &&
    answer.people.every(
      person =>
        ['new', 'alias', 'end'].includes(person?.action) &&
        relationTypes.includes(person.relation) &&
        (person.name === null || typeof person.name === 'string')
    ) &&
    validTraits(answer.traits)
  );
}

function readSnapshot(file, tasks) {
  if (!existsSync(file)) return { aiModel, aiAnswers: {} };
  const data = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(data.aiModel, aiModel, '进度文件的模型或规则指纹与本次运行不同');
  assert.ok(data.aiAnswers && typeof data.aiAnswers === 'object' && !Array.isArray(data.aiAnswers));
  const types = new Map(tasks.map(({ task, question }) => [question.id, task]));
  for (const [id, answer] of Object.entries(data.aiAnswers)) {
    assert.ok(types.has(id) && validAnswer(types.get(id), answer), `进度文件含无效答案 ${id}`);
  }
  return data;
}

function writeAtomically(file, text) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, text, { mode: 0o600 });
  renameSync(temporary, file);
}

function writeSnapshot(file, data) {
  writeAtomically(file, JSON.stringify(data, null, 2) + '\n');
}

function tasksFor(batch) {
  const source = batches[batch];
  const tasks = [
    ...source.intentCases.map(question => ({ task: 'intent', question })),
    ...source.extractionCases.map(question => ({ task: 'extraction', question })),
    ...source.traitSequences.map(question => ({ task: 'sequence', question }))
  ];
  assert.equal(new Set(tasks.map(({ question }) => question.id)).size, tasks.length, '题目编号重复');
  return tasks;
}

async function runBatch(batch) {
  const tasks = tasksFor(batch);
  await checkFingerprint();
  const output = join(directory, `${batch}.json`);
  const checkpoint = join(directory, `${batch}.progress.json`);
  if (existsSync(output)) {
    const snapshot = readSnapshot(output, tasks);
    assert.equal(Object.keys(snapshot.aiAnswers).length, tasks.length, '已有结果文件不完整');
    console.log(`${batch} 已完成 ${tasks.length} 题`);
    return;
  }
  const data = readSnapshot(checkpoint, tasks);
  const pending = tasks.filter(({ question }) => !Object.hasOwn(data.aiAnswers, question.id));
  const failures = [];
  let calls = 0;
  let requestFailures = 0;
  let retries = 0;
  const started = performance.now();
  const generate = async (...args) => {
    calls++;
    try {
      return await complete(...args);
    } catch (error) {
      requestFailures++;
      throw error;
    }
  };
  console.log(`${batch} 待生成 ${pending.length}/${tasks.length} · 并发 ${concurrency} · ${aiModel}`);

  await mapLimit(pending, concurrency, async ({ task, question }) => {
    let answer;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        answer = await predict(task, question, generate);
        assert.ok(validAnswer(task, answer), '答案格式无效');
        break;
      } catch (error) {
        retries++;
        console.error(`${batch} ${question.id} 第 ${attempt} 次失败`, error.message);
        answer = undefined;
      }
    }
    if (answer === undefined) {
      failures.push(question.id);
      return;
    }
    data.aiAnswers[question.id] = answer;
    writeSnapshot(checkpoint, data);
    const count = Object.keys(data.aiAnswers).length;
    if (count % 10 === 0 || count === tasks.length) console.log(`${batch} 已生成 ${count}/${tasks.length}`);
  });
  console.log({
    batch,
    calls,
    requestFailures,
    retries,
    failed: failures,
    seconds: Math.round((performance.now() - started) / 1000)
  });
  await checkFingerprint();
  assert.equal(Object.keys(data.aiAnswers).length, tasks.length, '仍缺少模型预测，请重新运行以续填');
  const aiAnswers = Object.fromEntries(tasks.map(({ question }) => [question.id, data.aiAnswers[question.id]]));
  writeSnapshot(output, { aiModel, aiAnswers });
  rmSync(checkpoint, { force: true });
  console.log(`${batch} 已写入 ${output}`);
}

mkdirSync(directory, { recursive: true });
for (const batch of selection ? [selection] : Object.keys(batches)) await runBatch(batch);

if (Object.keys(batches).every(batch => existsSync(join(directory, `${batch}.json`)))) {
  await checkFingerprint();
  const snapshots = Object.fromEntries(
    Object.keys(batches)
      .sort()
      .map(batch => {
        const tasks = tasksFor(batch);
        const data = readSnapshot(join(directory, `${batch}.json`), tasks);
        assert.equal(Object.keys(data.aiAnswers).length, tasks.length, '已有结果文件不完整');
        const ids = Object.keys(data.aiAnswers).sort();
        const aiAnswers = Object.fromEntries(ids.map(id => [id, data.aiAnswers[id]]));
        return [batch, { aiModel, aiAnswers }];
      })
  );
  const destination = join(directory, 'review-predictions.ts');
  writeAtomically(
    destination,
    `// Generated by scripts/review/predict-labels.mjs from synthetic inputs.\nexport const reviewPredictions: Record<'legacy' | 'v05', { aiModel: string; aiAnswers: Record<string, unknown> }> = ${JSON.stringify(snapshots, null, 2)};\n`
  );
  console.log(`已写入 ${destination}`);
}
