// 110.2, 110.3, 111.3. Only the extraction proposals are scripted. Every message, including
// setup, goes through a fresh /local conversation and the supplied chat provider.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { reviewVerdict, type Prompt } from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, localExtractor, processJob, sql, takeJob } from '@meetmomo/momo-database';
import type { Provider } from '@meetmomo/momo-llm';
import { captureLog } from '@meetmomo/momo-probe/log';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { chatRoutes } from '../dist/chat/routes.js';
import { claim } from '../dist/chat/store.js';
import { asTest } from './fixture.ts';
import { claims, person, plainKeys, trait } from './understanding-fixture.ts';

const seeds = [
  ['我姐林悦下个月搬去杭州', '我姐', '林悦', 'sibling'],
  ['我同事小王今天升职了', '同事小王', '小王', 'colleague'],
  ['我大学同学小王下周来玩', '大学同学小王', '小王', 'classmate'],
  ['我上夜班三年了', 'routine', '夜班'],
  ['我从来不吃辣', 'diet', '不吃辣']
];

export async function collectPeople(address: string, provider: Provider) {
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  assert.ok(provider.localModel && !provider.external);
  const db = connect('postgres://momo_api:local-api@' + address + '/momo');
  const worker = connect('postgres://momo_worker:local-worker@' + address + '/momo');
  const restore = captureLog(() => {});
  let prompt: Prompt, approved: string;
  const engine = createEngine(
    db,
    {
      ...provider,
      generate(p, ...args) {
        prompt = p;
        return provider.generate(p, ...args);
      },
      async review(draft, ...args) {
        const result = reviewVerdict(await provider.review(draft, ...args));
        if (result.approved) approved = draft;
        return result;
      }
    },
    isLocalUser
  );
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});
  async function account(indices: number[]) {
    const name = randomUUID().replaceAll('-', '');
    const user = 'local:' + name;
    const query = async (statement): Promise<any[]> => asUser(db, user, async tx => (await tx.execute(statement)).rows);
    let cookie = '';
    async function request(path: string, method = 'GET', body?: object) {
      const res = await asTest(
        app.request(path, {
          method,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        })
      );
      assert.ok(res.ok);
      if (path === '/login') cookie = res.headers.get('set-cookie').split(';')[0];
      return res.status === 204 ? undefined : res.json();
    }
    const session = await request('/login', 'POST', {
      user: name,
      password: randomUUID(),
      register: true,
      timezone: 'Asia/Shanghai'
    });
    assert.equal(session.user, user);
    await request('/memory', 'PUT', { enabled: true });
    await request('/memory/features', 'PUT', { people: true, traits: true });

    async function send(input: string) {
      const { id } = await request('/conversations', 'POST');
      const path = '/conversations/' + id + '/turns';
      const client = randomUUID();
      approved = '';
      const sent = await request(path, 'POST', { client_message_id: client, input });
      const turn = await claim(db, user, engine.leaseMs);
      assert.ok(turn && turn.id === sent.id && turn.conversation_id === id);
      await executeTurn(engine, turn);
      const visible = (await request(path)).replies.find(r => r.client_message_id === client);
      const [stored] = await query(sql`select reply_id,reply,source_no,context_sources,used_keys from turns
        where id=${sent.id} and state='committed' and kind='normal' and external_target is null and removed_at is null`);
      assert.ok(
        approved.trim() &&
          visible?.kind === 'normal' &&
          visible.input === input &&
          visible.reply === approved &&
          stored?.reply === approved &&
          stored.reply_id === visible.reply_id
      );
      assert.ok(prompt.input === input && !prompt.history.length);
      return { id: sent.id, stored, context: prompt.context, text: { input, reply: visible.reply as string } };
    }

    const sources: number[] = [];
    const keys: string[] = [];
    for (const index of indices) {
      const [input, label, value, relation] = seeds[index];
      const data = relation
        ? claims([person(label, value, relation, input)])
        : claims([], [trait(label, value, 'stated_stable', input)]);
      const { id, stored } = await send(input);
      const [row] = await query(sql`select id from outbox where reference=${id} and operation='reflect'`);
      const job = await takeJob(worker, 15000, row.id);
      assert.ok(
        job &&
          (await processJob(worker, job, new Date(), async () => '', {
            ...localExtractor,
            understand: {
              version: 'reflect-2/scripted',
              extract: async source => {
                assert.equal(source, input);
                return JSON.stringify(data);
              }
            }
          }))
      );
      const pending = (await request('/memory')).candidates.filter(c => c.state === 'proposed');
      assert.equal(pending.length, 1);
      const [c] = pending;
      assert.equal(c.kind, relation ? 'person' : 'trait');
      assert.equal(relation ? c.proposal.relation : c.proposal.value, relation ?? value);
      if (index === 4) continue; // The diet candidate deliberately remains unconfirmed.
      await request('/candidates/' + c.id + '/confirm', 'POST', { revision: c.revision });
      sources.push(stored.source_no);
      keys.push(c.kind + ':' + c.id);
    }
    return async (input: string, context: RegExp | null) => {
      const result = await send(input);
      assert.deepEqual([...result.stored.context_sources].sort(), context ? sources.slice().sort() : []);
      assert.deepEqual(plainKeys(result.stored).sort(), context ? keys.slice().sort() : []);
      if (context) {
        assert.equal(result.context.length, 1);
        assert.match(result.context[0], context);
        assert.doesNotMatch(result.context[0], /杭州|升职|来玩|不吃辣/);
      } else assert.deepEqual(result.context, []);
      return result.text;
    };
  }
  try {
    const sister = await account([0]);
    const visit = await sister('周末去看我姐', /林悦（兄弟姐妹）/);
    const namesakes = await account([1, 2]);
    const dinner = await namesakes('小王今天请我吃饭', /(?:同事小王.*同学小王|同学小王.*同事小王).*不要猜/);
    const night = await account([3, 4]);
    const weekend = await night('周末帮我安排点事吧', /作息：夜班/);
    const arithmetic = await night('17 乘 23 等于多少？', null);
    return [visit, dinner, weekend, arithmetic];
  } finally {
    restore();
    await Promise.all([db.$client.end(), worker.$client.end()]);
  }
}
