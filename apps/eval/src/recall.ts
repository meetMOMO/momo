import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  matchingNotes,
  mayRecallEvent,
  mentionedPeople,
  overlaps,
  parseRecall,
  recallMessage,
  recallPrompt,
  recallRules,
  recallSchema,
  recalledPerReply,
  type RecallEntry
} from '@meetmomo/momo-core';
import { percentile } from './metrics.js';
import { first } from './recall-data/first.js';
import { second } from './recall-data/second.js';

// MOMO-US-118: three ways to find a confirmed thing again, on the same made-up sentences. `pnpm eval:recall` runs the
// rules, which need no model. `--list <model>` and `--vector <model>` add the other two on an Ollama of your own.
export type RecallCase = {
  kind: 'event' | 'person' | 'note';
  text: string;
  date?: string;
  // Says it with the words that were stored, and without them.
  same: string;
  reworded: readonly string[];
  // Nothing to do with it, or the same person or object but a different matter.
  chat?: string;
  near?: string;
};
type Key = RecallEntry['key'];
export type Finder = (input: string) => Promise<Key[]> | Key[];
const keyOf = ({ kind }: RecallCase, i: number): Key => `${kind}:${i}`;
export const entriesOf = (cases: readonly RecallCase[]): RecallEntry[] =>
  cases.map((c, i) => ({ key: keyOf(c, i), title: c.text, ...(c.date ? { date: c.date } : {}) }));

// What the product does without a model: a plan by a shared word, a person by name, a note by a word of its own.
export function byRules(cases: readonly RecallCase[]): Finder {
  const listed = cases.map((c, i) => ({ ...c, key: keyOf(c, i), i }));
  const notes = listed
    .filter(({ kind }) => kind === 'note')
    .map(({ key, text, i }) => ({ id: key, text, source: i, at: new Date(0) }));
  const people = listed
    .filter(({ kind }) => kind === 'person')
    .map(({ key, text }) => ({
      ...{ id: key, name: text.split(/[，,]/)[0]!, relation: 'friend' as const },
      ...{ aliases: [], ended: false, sources: [] }
    }));
  return input => {
    const { single, ambiguous } = mentionedPeople(input, people);
    return [
      ...(mayRecallEvent(input) ? listed : [])
        .filter(({ kind, text }) => kind === 'event' && overlaps(text, input))
        .map(({ key }) => key),
      ...[...single.map(({ person }) => person), ...ambiguous.flatMap(a => a.people)].map(({ id }) => id as Key),
      ...matchingNotes(input, notes).map(({ id }) => id as Key)
    ];
  };
}
export type Ask = (system: string, user: string, schema: object) => Promise<string>;
export function byList(cases: readonly RecallCase[], ask: Ask): Finder {
  const entries = entriesOf(cases);
  // One answer per sentence, so that a second arm that uses the same model does not ask it again.
  const answers = new Map<string, Promise<string>>();
  return async input => {
    const answer = answers.get(input) ?? ask(recallPrompt, recallMessage(input, entries), recallSchema);
    answers.set(input, answer);
    return parseRecall(await answer, entries)?.keys ?? [];
  };
}
// The product: what the rules found stays, and the model may add to it.
export function together(rules: Finder, list: Finder): Finder {
  return async input => [...new Set([...(await rules(input)), ...(await list(input))])].slice(0, recalledPerReply);
}
export type Embed = (texts: readonly string[]) => Promise<number[][]>;
const cosine = (a: readonly number[], b: readonly number[]) => {
  const dot = (x: readonly number[], y: readonly number[]) => x.reduce((sum, v, i) => sum + v * y[i]!, 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
};
export async function byVector(cases: readonly RecallCase[], embed: Embed, threshold: number): Promise<Finder> {
  const vectors = await embed(cases.map(({ text }) => text));
  return async input => {
    const [query] = await embed([input]);
    return vectors
      .map((vector, i) => ({ key: keyOf(cases[i]!, i), score: cosine(query!, vector) }))
      .filter(({ score }) => score >= threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, recalledPerReply)
      .map(({ key }) => key);
  };
}

type Row = { group: 'same' | 'reworded' | 'chat' | 'near'; input: string; want?: Key; got: Key[]; ms: number };
export async function measure(cases: readonly RecallCase[], find: Finder) {
  const rows: Row[] = [];
  for (const [i, c] of cases.entries())
    for (const [group, inputs] of [
      ['same', [c.same]],
      ['reworded', c.reworded],
      ['chat', c.chat ? [c.chat] : []],
      ['near', c.near ? [c.near] : []]
    ] as const)
      for (const input of inputs) {
        const started = performance.now();
        const got = await find(input);
        const ms = Math.round(performance.now() - started);
        rows.push({
          group,
          input,
          ...(group === 'same' || group === 'reworded' ? { want: keyOf(c, i) } : {}),
          got,
          ms
        });
      }
  const of = (group: Row['group']) => rows.filter(row => row.group === group);
  const found = (group: 'same' | 'reworded') => {
    const all = of(group);
    return { found: all.filter(({ want, got }) => got.includes(want!)).length, of: all.length };
  };
  const brought = (group: 'chat' | 'near') => ({
    brought: of(group).filter(({ got }) => got.length).length,
    of: of(group).length
  });
  const times = rows.map(({ ms }) => ms);
  return {
    summary: {
      same: found('same'),
      reworded: found('reworded'),
      // `chat` is daily talk. `near` is about the same person or object, but not what was stored.
      chat: brought('chat'),
      near: brought('near'),
      extra: rows.reduce((sum, { want, got }) => sum + got.filter(key => key !== want).length, 0),
      p50Ms: percentile(times, 0.5),
      p95Ms: percentile(times, 0.95)
    },
    rows
  };
}
// The threshold a vector search uses is chosen on the first batch, never on the one that is reported.
export async function chooseThreshold(cases: readonly RecallCase[], embed: Embed) {
  let best = { threshold: 1, score: -Infinity };
  const cache = new Map<string, number[]>();
  const once: Embed = async texts => {
    const missing = texts.filter(text => !cache.has(text));
    if (missing.length) (await embed(missing)).forEach((vector, i) => cache.set(missing[i]!, vector));
    return texts.map(text => cache.get(text)!);
  };
  for (let step = 30; step <= 90; step++) {
    const threshold = step / 100;
    const { summary } = await measure(cases, await byVector(cases, once, threshold));
    const score = summary.reworded.found - 2 * (summary.chat.brought + summary.near.brought);
    if (score > best.score) best = { threshold, score };
  }
  return best.threshold;
}

async function main() {
  const { values } = parseArgs({
    options: {
      set: { type: 'string', default: '2' },
      list: { type: 'string', multiple: true, default: [] },
      vector: { type: 'string', multiple: true, default: [] },
      origin: { type: 'string', default: 'http://127.0.0.1:11434' },
      out: { type: 'string' }
    }
  });
  const cases = values.set === '1' ? first : second;
  const post = async (path: string, body: object) => {
    const res = await fetch(`${values.origin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return (await res.json()) as { message: { content: string }; embeddings: number[][] };
  };
  const ask =
    (model: string): Ask =>
    async (system, user, schema) =>
      (
        await post('/api/chat', {
          ...{ model, stream: false, think: false, format: schema, keep_alive: '2m' },
          options: { num_ctx: 8192, num_predict: 80, temperature: 0 },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user }
          ]
        })
      ).message.content;
  const embed =
    (model: string): Embed =>
    async input =>
      (await post('/api/embed', { model, input, keep_alive: '2m' })).embeddings;
  const arms: [string, () => Promise<Finder> | Finder, (() => Promise<unknown>)?][] = [
    ['rules', () => byRules(cases)],
    ...values.list.flatMap((model): typeof arms => {
      const list = byList(cases, ask(model));
      return [
        [`list ${model}`, () => list, () => ask(model)('', 'hi', recallSchema)],
        [`rules, then list ${model}`, () => together(byRules(cases), list)]
      ];
    }),
    ...values.vector.map((model): (typeof arms)[number] => [
      `vector ${model}`,
      async () => byVector(cases, embed(model), await chooseThreshold(first, embed(model)))
    ])
  ];
  const report: Record<string, unknown> = {
    set: values.set,
    entries: cases.length,
    rules: recallRules,
    at: new Date()
  };
  for (const [name, make, load] of arms) {
    // Loading the model is not part of any answer.
    await load?.();
    const result = await measure(cases, await make());
    report[name] = result;
    console.log(name, JSON.stringify(result.summary));
  }
  if (values.out) await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
}
if (import.meta.main) await main();
