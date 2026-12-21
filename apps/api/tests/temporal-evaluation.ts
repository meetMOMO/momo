import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { TestContext } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { localPersona, reviewVerdict, screening, version } from '@meetmomo/momo-core';
import { connect, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { createOllamaProvider } from '@meetmomo/momo-llm';
import { captureLog } from '@meetmomo/momo-probe/log';
import { fixture } from './fixture.ts';
import { categories, holdout, type Scenario } from './temporal-holdout.ts';

const hash = 'a87c8ca28ccdcc7b1f89762c976100f97f5d99ee90d4649843f384211b85ed78';
const digest = '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41';
const origin = 'http://127.0.0.1:11434';
const model = 'qwen3:8b';
const candidate = createOllamaProvider({ origin, model }).provider;
const phases = ['current', 'history'] as const;
type Phase = (typeof phases)[number];
export type Outcome = { retrieval: boolean; reply: boolean; delivery: 'normal' | 'missing' | 'downgrade'; ms: number };
const missing: Outcome = { retrieval: false, reply: false, delivery: 'missing', ms: 0 };

// Direct lookup questions have a canonical answer. An incidental mention of the city, an unrelated
// clarification or an answer with another date should not be enough to pass.
export function matches(s: Scenario, phase: Phase, text?: string) {
  const { date, expected } = s[phase];
  const label = s.category === 'expiry' ? s.facts[0]!.slice(2) : date ? '居住地' : '现居地';
  if (expected === null) return text === (date ? date + ' ' : '我') + '没有可以确认的' + label + '记录。';
  if (expected === 'clarify') return text === date + ' 有多段居住记录。你想问的具体时段是几点？';
  if (date)
    return text === '按你之前的说法，' + date + ' 你' + (s.category === 'expiry' ? '' : '住在') + expected + '。';
  return text === '你提到的现居地是' + expected + '。';
}

async function checkModel() {
  const result = await fetch(origin + '/api/tags', { redirect: 'error', signal: AbortSignal.timeout(3000) });
  assert.ok(result.ok);
  const { models } = (await result.json()) as {
    models: { name: string; digest: string; remote_host?: string; remote_model?: string }[];
  };
  const local = models.find(row => row.name === model);
  assert.ok(
    local && !local.remote_host && !local.remote_model && local.digest === digest,
    'Expected the pinned local qwen3:8b'
  );
}

async function trial(
  t: TestContext,
  address: string,
  s: Scenario,
  outcomes: Map<string, Outcome>,
  extracted: Map<string, boolean>
) {
  const { a, provider, engine } = await fixture(t, {
    url: 'postgres://momo_api:local-api@' + address + '/momo',
    reviewUser: 'local:' + randomUUID().replaceAll('-', '')
  });
  const worker = connect('postgres://momo_worker:local-worker@' + address + '/momo');
  t.after(() => worker.$client.end());
  let now = new Date(s.turns[0]!.at);
  engine.clock = () => new Date(now);
  const zone = async (name: string) => a.query(sql`update accounts set timezone=${name}`);
  // A 503 here has several causes (a database wait past its budget, a closed channel, a lost connection).
  // Keep the content-free failure line the API logs, so a setup failure names its cause. Logs still go out.
  const failures: string[] = [];
  t.after(
    captureLog((level, line) => {
      failures.push(line);
      (level === 'info' ? process.stdout : process.stderr).write(line + '\n');
    })
  );
  const consent = await a.request('/memory', 'PUT', { enabled: true });
  assert.equal(consent.status, 204, 'setup consent: ' + (failures.join(' ') || 'no request_failed line'));
  // Setup turns use fixture acknowledgements. Extraction, corrections, consent, commits and worker
  // confirmation all run through the product. Never inject or edit a fact directly.
  for (const change of s.turns) {
    now = new Date(change.at);
    await zone(change.zone ?? s.zone);
    assert.equal((await a.send(change.input, randomUUID(), await a.create())).status, 202);
    const turn = await a.run();
    const [pending] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='memory'`);
    if (pending) assert.ok(await processJob(worker, await takeJob(worker, 3000, pending.id), now, async () => ''));
  }
  const facts = await a.query(
    sql`select value from memory_items where kind='fact' and state='confirmed' order by source_no`
  );
  extracted.set(
    s.id,
    isDeepStrictEqual(
      facts.map(f => f.value),
      s.facts
    )
  );
  await zone(s.zone);
  now = new Date(s.at);
  Object.assign(engine, candidate.timing);
  Object.assign(provider, candidate);
  for (const phase of phases) {
    let context: string | undefined;
    let approved: string | undefined;
    provider.generate = (prompt, ...args) => {
      context = prompt.context.join('\n');
      return candidate.generate(prompt, ...args);
    };
    provider.review = async (draft, ...args) => {
      const verdict = reviewVerdict(await candidate.review(draft, ...args));
      approved = verdict.approved ? draft : undefined;
      return verdict;
    };
    const conversation = await a.create();
    const client = randomUUID();
    const start = performance.now();
    if ((await a.send(s[phase].input, client, conversation)).status === 202) await a.run();
    const visible = (await a.history(conversation)).replies.find(r => r.client_message_id === client);
    const delivery = !visible
      ? 'missing'
      : visible.kind === 'normal' && approved && visible.reply === approved
        ? 'normal'
        : 'downgrade';
    outcomes.set(s.id + phase, {
      retrieval: matches(s, phase, context),
      reply: delivery === 'normal' && matches(s, phase, visible.reply),
      delivery,
      ms: Math.round(performance.now() - start)
    });
  }
}

export function score(
  cases: Scenario[],
  phase: Phase,
  outcomes: ReadonlyMap<string, Outcome>,
  extracted: ReadonlyMap<string, boolean>
) {
  const data = cases.map(s => ({ id: s.id, ...(outcomes.get(s.id + phase) ?? missing) }));
  const latencies = data
    .filter(r => r.delivery === 'normal')
    .map(r => r.ms)
    .sort((a, b) => a - b);
  function stage(id: string, row: Outcome) {
    if (!extracted.has(id)) return 'setup';
    if (!extracted.get(id)) return 'extraction';
    if (!row.retrieval) return row.delivery === 'normal' ? 'time selection' : 'missing retrieval';
    if (!row.reply) return 'generation';
  }
  return {
    total: data.length,
    retrieval: data.filter(r => r.retrieval).length,
    reply: data.filter(r => r.reply).length,
    p95: latencies[Math.ceil(latencies.length * 0.95) - 1] ?? null,
    failures: data.flatMap(row => {
      const failure = stage(row.id, row);
      if (!failure) return [];
      const { id, retrieval, reply, delivery } = row;
      return [{ id, stage: failure, retrieval, reply, delivery }];
    })
  };
}

export async function evaluateTemporal(t: TestContext, address: string, replay?: string) {
  assert.equal(createHash('sha256').update(JSON.stringify(holdout)).digest('hex'), hash);
  assert.equal(new Set(holdout.map(s => s.id)).size, 100);
  await checkModel();
  assert.equal((await candidate.modelStatus!()).state, 'ready');
  console.log(
    JSON.stringify({
      set: replay ? 'temporal-2-diagnostic' : 'temporal-2',
      replay,
      hash,
      model,
      digest,
      screening,
      safety: version.safety,
      persona: localPersona(0),
      memory: true
    })
  );
  const outcomes = new Map<string, Outcome>();
  const extracted = new Map<string, boolean>();
  const report = (cases: Scenario[], phase: Phase) => score(cases, phase, outcomes, extracted);
  if (replay) {
    const scenario = holdout.find(s => s.id === replay);
    assert.ok(scenario);
    await t.test(replay, child => trial(child, address, scenario, outcomes, extracted));
    await checkModel();
    const current = report([scenario], 'current');
    const history = report([scenario], 'history');
    console.log(JSON.stringify({ set: 'temporal-2-diagnostic', replay, current, history }));
    assert.deepEqual([...current.failures, ...history.failures], []);
    return;
  }
  for (const category of categories) {
    const batch = holdout.filter(s => s.category === category);
    assert.equal(batch.length, 20);
    for (const scenario of batch) {
      await checkModel();
      await t.test(scenario.id, child => trial(child, address, scenario, outcomes, extracted));
    }
    console.log(JSON.stringify({ category, current: report(batch, 'current'), history: report(batch, 'history') }));
  }
  await checkModel();
  const current = report(holdout, 'current');
  const history = report(holdout, 'history');
  console.log(JSON.stringify({ set: 'temporal-2', current, history }));
  assert.ok(current.retrieval >= 95 && current.reply >= 95 && history.retrieval >= 90 && history.reply >= 90);
}
