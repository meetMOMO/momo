import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, failJob, localExtractor, processJob, sql, takeJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';

// MOMO-US-110 and 111 end to end: real database, real engine and worker code, a scripted extraction model.
// The script answers by input. A function answer is awaited, so a test can hold a result in flight.
export const person = (mention: string, name: string | null, relation: string, evidence: string, extra = {}) => ({
  mention,
  name,
  relation,
  polarity: 'affirm',
  speaker: 'self',
  evidence,
  confidence: 0.9,
  ...extra
});
export const trait = (category: string, value: string, stability: string, evidence: string, extra = {}) => ({
  category,
  value,
  stability,
  evidence,
  confidence: 0.9,
  ...extra
});
export const claims = (people: unknown[] = [], traits: unknown[] = []) => ({ people, traits });
// What a reply used, without the marks that say in which wording it did (`person:<id>@3`, MOMO-US-016).
export const plainKeys = (row: { used_keys: string[] }) => row.used_keys.filter(key => !key.includes('@'));

export async function until(check: () => unknown, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await wait(10);
  }
}

export async function understandingSetup(t?, features = { people: true, traits: true }) {
  const f = await fixture(t);
  const { a, b, engine, provider } = f;
  provider.localModel = 'qwen3:8b';
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  // The database stamps turns with its own clock, and traits age by those stamps. Start from the same time, so a
  // test that moves the clock forward measures from the evidence it just wrote, whatever today's date is.
  const clock = new Date();
  engine.clock = () => new Date(clock);
  const prompts = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '普通回复';
  };
  const script = new Map<string, unknown>();
  const asked: { input: string; known: any[] }[] = [];
  const understand = {
    version: 'reflect-2/scripted',
    async extract(input, known) {
      asked.push({ input, known: [...known] });
      const answer = script.get(input);
      if (answer === 'boom') throw new Error('model down');
      const value = typeof answer === 'function' ? await answer() : (answer ?? claims());
      return typeof value === 'string' ? value : JSON.stringify(value);
    }
  };
  for (const actor of [a, b]) {
    await actor.query(sql`update accounts set timezone='Asia/Shanghai'`);
    assert.equal((await actor.request('/memory', 'PUT', { enabled: true })).status, 204);
    assert.equal((await actor.request('/memory/features', 'PUT', features)).status, 204);
  }
  async function send(text?, conversation?, actor = a) {
    conversation ??= actor.id;
    assert.equal((await actor.send(text, randomUUID(), conversation)).status, 202);
    const turn = await actor.run();
    const [job] = await actor.query(sql`select id from outbox where reference=${turn.id} and operation='reflect'`);
    const [row] = await actor.query(
      sql`select kind,state,source_no,intent,context_sources,used_keys from turns where id=${turn.id}`
    );
    return {
      turn,
      job: job?.id as string | undefined,
      row,
      prompt: prompts.at(-1),
      reply: (await actor.history(conversation)).replies.at(-1)
    };
  }
  // Like the worker's receive(): a failure is retried later with backoff.
  async function work(id?) {
    const job = await takeJob(worker, 3000, id);
    if (!job) return false;
    try {
      return await processJob(worker, job, clock, async () => '', { ...localExtractor, understand });
    } catch {
      await failJob(worker, job);
      return false;
    }
  }
  // Send a message and run its reflection.
  async function say(text?, conversation?, actor = a) {
    const sent = await send(text, conversation, actor);
    if (sent.job) await work(sent.job);
    return sent;
  }
  const memory = async (actor = a) => await (await actor.request('/memory')).json();
  const candidates = async (actor = a) => (await memory(actor)).candidates as any[];
  const people = async (actor = a) =>
    (await candidates(actor)).filter(c => c.kind === 'person' && !c.subject_id && c.state !== 'proposed');
  const act = (c?, action?, extra = {}, actor = a) =>
    actor.request(`/candidates/${c.id}/${action}`, 'POST', { revision: c.revision, ...extra });
  async function confirmAll(actor = a) {
    for (const c of (await candidates(actor)).filter(c => c.state === 'proposed'))
      assert.equal((await act(c, 'confirm', {}, actor)).status, 200);
  }
  const edit = (id: string, body: object, actor = a) => actor.request(`/people/${id}`, 'POST', body);
  return {
    ...f,
    worker,
    clock,
    prompts,
    script,
    asked,
    understand,
    send,
    work,
    say,
    memory,
    candidates,
    people,
    act,
    confirmAll,
    edit
  };
}
