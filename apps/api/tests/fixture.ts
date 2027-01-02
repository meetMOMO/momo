import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, connect, sql } from '@meetmomo/momo-database';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { classify } from '@meetmomo/momo-core';
import type { Provider } from '@meetmomo/momo-llm';
import type { TestContext } from 'node:test';

type Options = { url?: string; pool?: number; reviewUser?: string };
// Tests read response bodies field by field. The web client checks the same shapes against the contract.
export type TestResponse = Omit<Response, 'json'> & { json(): Promise<any> };
export const asTest = (response: Response | Promise<Response>) => response as Promise<TestResponse>;

export async function fixture(t: TestContext, options: Options = {}) {
  const db = connect(options.url ?? process.env.DATABASE_URL, options.pool ?? 4);
  t.after(() => db.$client.end());
  const users = new Map(
    ['US', 'unknown'].map((region, i) => [
      i === 0 && options.reviewUser ? options.reviewUser : 'test-' + randomUUID(),
      { region, password: randomUUID() }
    ])
  );
  const config = { key: randomUUID(), users };
  const calls: string[] = [];
  const provider: Provider = {
    screen: async input => classify(input),
    generate: async prompt => {
      calls.push('generate');
      return `fixture-${prompt.tone}`;
    },
    review: async () => {
      calls.push('review');
      return true;
    },
    escalate: async () => {
      calls.push('escalate');
    }
  };
  const engine = createEngine(db, provider, user => users.has(user));
  engine.budget = { ...engine.budget, features: { ...engine.budget.features } };
  const app = chatRoutes(engine, config, () => {});
  async function account([user, { password }]) {
    const login = await app.request('/login', {
      method: 'POST',
      headers: { 'X-Momo': 'chat', 'content-type': 'application/json' },
      body: JSON.stringify({ user, password })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    function request(path?, method = 'GET', body?, session = cookie, extra = {}) {
      return asTest(
        app.request(path, {
          method,
          headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json', cookie: session, ...extra },
          body: body && JSON.stringify(body)
        })
      );
    }
    async function create() {
      const res = await request('/conversations', 'POST');
      assert.equal(res.status, 201);
      return (await res.json()).id;
    }
    const id = await create();
    const send = (input?, client = randomUUID(), conversation = id) =>
      request(`/conversations/${conversation}/turns`, 'POST', { input, client_message_id: client });
    const history = async (conversation = id, after = 0) => {
      const res = await request(`/conversations/${conversation}/turns?after=${after}`);
      assert.equal(res.status, 200);
      return (await res.json()) as any;
    };
    // Rows are loosely typed on purpose: tests read the columns they assert on.
    const query = async (statement): Promise<any[]> => asUser(db, user, async tx => (await tx.execute(statement)).rows);
    const next = () => claim(db, user, engine.leaseMs);
    const run = async (turn?) => {
      turn ??= await next();
      assert.ok(turn);
      await executeTurn(engine, turn);
      return turn;
    };
    const changes = async () =>
      query(sql`select version,vad,(select count(*)::int from emotion_changes) as events from relations`);
    return { user, id, cookie, request, create, send, history, query, next, run, changes };
  }
  const [a, b] = await Promise.all([...users].map(account));
  return { db, a, b, app, config, engine, provider, calls };
}
