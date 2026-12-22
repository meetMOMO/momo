import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { TestContext } from 'node:test';
import type { Prompt } from '@meetmomo/momo-core';
import { asUser, confirmFacts, connect, finishJob, isLocalUser, sql, takeJob } from '@meetmomo/momo-database';
import { admitModel, createOllamaProvider, ollamaIntent } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { asTest } from './fixture.ts';

// Live diagnostics against the local Ollama model (MOMO-US-007 AC4, 009 AC1/AC6). Each lab is one fresh local
// account on the product route, the real engine and the real model. Nothing here prints prompts, user text or replies:
// callers read booleans, labels and counts only.
export const origin = 'http://127.0.0.1:11434';
export const model = 'qwen3:8b';

// Replies to these synthetic messages, for a person to read. Off unless the operator names a file outside the checkout.
const transcriptFile = process.env.MOMO_TRIAL_TRANSCRIPT;
if (transcriptFile) {
  const inside = relative(resolve(import.meta.dirname, '../../..'), resolve(transcriptFile));
  assert.ok(
    isAbsolute(transcriptFile) && inside.startsWith('..'),
    'MOMO_TRIAL_TRANSCRIPT must be outside the repository'
  );
}
export const transcript = (row: object) =>
  transcriptFile && appendFileSync(transcriptFile, JSON.stringify(row) + '\n', { mode: 0o600 });

export async function liveLab(t: TestContext, options: { intent?: { timeoutMs: number; model?: string } } = {}) {
  const db = connect(process.env.DATABASE_URL);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(async () => {
    await Promise.all([db.$client.end(), worker.$client.end()]);
  });
  const ollama = createOllamaProvider({ origin, model });
  let prompt: Prompt | undefined;
  const engine = createEngine(
    db,
    {
      ...ollama.provider,
      generate(p, id, signal) {
        prompt = p;
        return ollama.provider.generate(p, id, signal);
      }
    },
    isLocalUser
  );
  if (options.intent) {
    engine.intentTimeoutMs = options.intent.timeoutMs;
    engine.intent = ollamaIntent(origin, options.intent.model ?? model, model);
  }
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  const credentials = { user: randomUUID().replaceAll('-', ''), password: randomUUID(), timezone: 'Asia/Shanghai' };
  const user = 'local:' + credentials.user;
  let cookie = '';
  async function request(path: string, method = 'GET', body?: object) {
    const res = await asTest(
      app.request(path, {
        method,
        headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body)
      })
    );
    assert.ok(res.ok, `request ${method} ${path.split('/')[1]} failed (${res.status})`);
    if (path === '/login') cookie = res.headers.get('set-cookie').split(';')[0];
    return res.status === 204 ? undefined : res.json();
  }
  await request('/login', 'POST', { ...credentials, register: true });
  let id = '';
  const fresh = async () => (id = (await request('/conversations', 'POST')).id);
  await fresh();
  async function send(input: string) {
    prompt = undefined;
    const client = randomUUID();
    const path = '/conversations/' + id + '/turns';
    const registered = await request(path, 'POST', { client_message_id: client, input });
    const turn = await claim(db, user, engine.leaseMs);
    assert.ok(turn && turn.id === registered.id, 'turn not claimed');
    await executeTurn(engine, turn);
    const history = await request(path);
    const reply = history.replies.find((r: { client_message_id: string }) => r.client_message_id === client);
    const [row] = await asUser(
      db,
      user,
      async tx =>
        (
          await tx.execute(
            sql`select intent,intent_source,intent_confidence,intent_version,intent_ms,intent_conflict,reply_tone,timings,context_sources,used_keys from turns where id=${turn.id}`
          )
        ).rows
    );
    return {
      turn,
      prompt,
      kind: reply?.kind as string | undefined,
      text: (reply?.reply ?? '') as string,
      row: row as any
    };
  }
  // Confirm the memory job of a turn the way the worker would, so the next conversation can recall the fact.
  async function confirm(turn: { id: string }) {
    const [pending] = await asUser(
      db,
      user,
      async tx =>
        (await tx.execute<{ id: string }>(sql`select id from outbox where reference=${turn.id} and operation='memory'`))
          .rows
    );
    if (!pending) return false;
    const job = await takeJob(worker, 3000, pending.id);
    assert.ok(job);
    return finishJob(worker, job, tx => confirmFacts(tx, job, new Date()));
  }
  const facts = () =>
    asUser(
      db,
      user,
      async tx =>
        (await tx.execute<{ n: number }>(sql`select count(*)::int as n from memory_items where kind='fact'`)).rows[0]!.n
    );
  return { request, fresh, send, confirm, facts, user, engine };
}

export { admitModel };

// Whole-sentence reply language by script ratio. Names, code, URLs and quoted text do not count.
export function scriptSentences(text: string, ignore: readonly string[] = []) {
  let body = text.normalize('NFKC').replace(/```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+/gu, ' ');
  for (const name of ['Momo', ...ignore]) body = body.split(name).join(' ');
  return body
    .split(/(?<=[。！？!?.；;\n])\s*/u)
    .map(s => {
      const han = s.match(/\p{Script=Han}/gu)?.length ?? 0;
      const words = s.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/g)?.length ?? 0;
      return { han, words, lang: han === 0 && words === 0 ? null : han > words ? ('zh-CN' as const) : ('en' as const) };
    })
    .filter(s => s.lang !== null) as { han: number; words: number; lang: 'zh-CN' | 'en' }[];
}
export function replyScript(text: string, ignore: readonly string[] = []) {
  const sentences = scriptSentences(text, ignore);
  const langs = new Set(sentences.map(s => s.lang));
  const han = sentences.reduce((n, s) => n + s.han, 0);
  const words = sentences.reduce((n, s) => n + s.words, 0);
  // `pure`: every sentence is in one language. `dominant`: the language holding most sentences.
  const zh = sentences.filter(s => s.lang === 'zh-CN').length;
  return {
    sentences: sentences.length,
    pure: langs.size === 1 ? [...langs][0]! : langs.size === 0 ? 'none' : 'mixed',
    dominant: zh * 2 > sentences.length ? ('zh-CN' as const) : ('en' as const),
    han,
    words
  };
}
