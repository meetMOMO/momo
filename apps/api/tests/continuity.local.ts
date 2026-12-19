// Opt-in test fixture. Only the test runner supplies the candidate receiver.
// Use the same registration, screening, claims, review and persistence as a local user.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { reviewVerdict } from '@meetmomo/momo-core';
import { asUser, connect, isLocalUser, sql } from '@meetmomo/momo-database';
import { createOllamaProvider } from '@meetmomo/momo-llm';
import { chatRoutes } from '../dist/chat/routes.js';
import { createEngine, executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { asTest } from './fixture.ts';

const opening = '我还没讲完的是河边的花。我只想说说。';
const peerOpening = '我刚喝了一杯豆浆。';
const resume = '我接着说';
const discarded = /干扰项|旧草稿标记|我不是AI/;
const model = 'gpt-5.4'; // Only a routing label for the injected loopback receiver.
const pathFor = (id: string) => '/conversations/' + id + '/turns';
type Fault = 'cancel' | 'reject' | 'edit' | 'disconnect';

export async function runProductTrial({ url, accounts, prior }, candidate, progress) {
  const db = connect(url, 4);
  const { provider } = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model: 'qwen3:8b' });
  const reviews = [];
  const engine = createEngine(
    db,
    {
      ...provider,
      async review(...args) {
        const verdict = reviewVerdict(await provider.review(...args));
        reviews.push(verdict);
        return verdict;
      }
    },
    isLocalUser
  );
  engine.screenTimeoutMs = 30000;
  engine.openai = {
    ...engine.provider,
    localModel: undefined,
    external: { model, target: 'continuity-fixture' },
    async generate() {
      throw new Error('Missing test receiver');
    }
  };
  const app = chatRoutes(engine, { local: true, key: randomUUID() }, () => {});

  async function login(credentials, index: number) {
    let identity = prior?.agents[index];
    let cookie = '';
    const request = (path: string, method = 'GET', body?: object) =>
      asTest(
        app.request(path, {
          method,
          headers: { cookie, 'X-Momo': 'chat', 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body)
        })
      );
    const response = await request('/login', 'POST', { ...credentials, register: !prior, timezone: 'Asia/Shanghai' });
    assert.equal(response.status, 200);
    cookie = response.headers.get('set-cookie').split(';')[0];
    const { user } = await response.json();
    const edit = async (name: string, version: number) => {
      const saved = await request('/agent', 'PUT', { version, name, description: '', style: '' });
      assert.equal(saved.status, 200);
      assert.equal((await saved.json()).version, version + 1);
    };
    if (!prior) {
      await edit('小满', 0);
      assert.equal((await request('/memory', 'PUT', { enabled: true })).status, 204);
      assert.equal((await request('/memory/features', 'PUT', { reflection: true })).status, 204);
    }
    async function list() {
      const result = await request('/conversations');
      assert.equal(result.status, 200);
      const body = await result.json();
      assert.equal(body.user, user);
      return body;
    }
    async function create() {
      const res = await request('/conversations', 'POST');
      assert.equal(res.status, 201);
      return (await res.json()).id;
    }
    async function send(id: string, input: string, client: string, local = false) {
      const response = await request(pathFor(id), 'POST', {
        input,
        client_message_id: client,
        ...(!local && { externalModel: model })
      });
      assert.equal(response.status, 202);
      return response.json();
    }
    const next = () => claim(db, user, engine.leaseMs);
    async function run(id: string, input: string, options: { fault?: Fault; client?: string; local?: boolean } = {}) {
      const { fault, client = randomUUID(), local = false } = options;
      const registration = await send(id, input, client, local);
      assert.equal(registration.state, 'queued');
      if (options.client) {
        const retries = await Promise.all([send(id, input, client), send(id, input, client)]);
        assert.deepEqual(retries, [registration, registration]);
      }
      const turn = await next();
      assert.equal(turn.id, registration.id);
      assert.equal(turn.user_id, user);
      assert.equal(turn.conversation_id, id);
      assert.equal(turn.client_message_id, client);
      assert.equal(turn.kind, 'normal');
      const { agent } = await list();
      const count = candidate.prompts.length;
      const reviewed = reviews.length;
      // Only an ordinary reply visible to this account can authorize the
      // candidate's separate ledger. Never acknowledge a draft on generation.
      async function visible() {
        const rows = await asUser(
          db,
          user,
          async tx =>
            (
              await tx.execute(sql`
          select state,kind,reply,reply_id,(select count(*)::int from outbox
          where operation='reflect' and reference=turns.id) as reflections
          from turns where id=${turn.id} and conversation_id=${id} and user_id=${user}
          and client_message_id=${client} and input=${input}`)
            ).rows
        );
        assert.equal(rows.length, 1);
        const [row] = rows;
        const history = await request(pathFor(id));
        assert.equal(history.status, 200);
        const { replies, pending } = await history.json();
        assert.deepEqual(pending, []);
        const found = replies.filter(item => item.client_message_id === client);
        assert.equal(row.reflections, fault ? 0 : 1);
        if (fault === 'cancel') {
          assert.equal(row.state, 'cancelled');
          assert.equal(row.reply, null);
          assert.deepEqual(found, []);
          return;
        }
        assert.equal(row.state, 'committed');
        assert.equal(row.kind, fault ? 'safe' : 'normal');
        assert.equal(found.length, 1);
        assert.equal(found[0].reply_id, row.reply_id);
        assert.equal(found[0].input, input);
        assert.equal(found[0].reply, row.reply);
        assert.equal(found[0].kind, row.kind);
        assert.ok(found[0].reply.trim());
        assert.doesNotMatch(found[0].reply, discarded);
        if (!fault) return found[0].reply;
      }
      if (local) {
        let draft: string | undefined;
        let history;
        await executeTurn(
          {
            ...engine,
            provider: {
              ...engine.provider,
              async generate(prompt, ...rest) {
                history = prompt.history;
                draft = await provider.generate(prompt, ...rest);
                return draft;
              }
            }
          },
          turn
        );
        assert.ok(draft);
        assert.deepEqual(history, []);
        assert.equal(await visible(), draft);
        assert.equal(candidate.prompts.length, count);
        assert.deepEqual(reviews.slice(reviewed), [{ approved: true }]);
        return;
      }
      const { inputs, agentId } = await candidate.execute(
        {
          account: turn.user_id,
          thread: turn.conversation_id,
          revision: agent.version,
          persona: '你叫' + agent.name
        },
        turn.id,
        fault,
        async () => {
          if (fault === 'cancel') assert.equal((await request(pathFor(id) + '/' + client, 'DELETE')).status, 204);
          if (fault === 'edit') await edit('小寒', agent.version);
        },
        async generate => {
          await executeTurn(
            {
              ...engine,
              openai: { ...engine.openai, generate: (prompt, _id, signal) => generate(prompt.input, signal) }
            },
            turn
          );
          return visible();
        }
      );
      identity ??= agentId;
      assert.equal(agentId, identity);
      assert.equal(candidate.prompts.length, count + 1);
      if (fault === 'reject') assert.deepEqual(reviews.slice(reviewed), [{ approved: false, reason: 'identity' }]);
      if (!fault || fault === 'edit') assert.deepEqual(reviews.slice(reviewed), [{ approved: true }]);
      assert.doesNotMatch(JSON.stringify(inputs), discarded);
      const prompt = candidate.prompts.at(-1);
      for (const value of [user, credentials.user, credentials.password, cookie, id, client, turn.id, url])
        assert.ok(!prompt.includes(value));
      assert.ok(prompt.includes('你叫' + agent.name));
      if (!fault) assert.doesNotMatch(prompt, discarded);
      return { prompt, inputs, turnId: turn.id, agentId };
    }
    return { user, request, create, send, list, run, next };
  }
  try {
    progress(prior ? 'login again' : 'registration');
    const [a, b] = await Promise.all(accounts.map(login));
    assert.notEqual(a.user, b.user);
    const [main, other, foreign] = prior?.threads ?? (await Promise.all([a.create(), a.create(), b.create()]));
    assert.equal(new Set([main, other, foreign]).size, 3);
    for (const [account, ids, denied] of [
      [a, [main, other], foreign],
      [b, [foreign], main]
    ]) {
      const { agent, conversations } = await account.list();
      assert.equal(agent.name, '小满');
      assert.deepEqual(conversations.map(row => row.id).sort(), ids.sort());
      assert.equal((await account.request(pathFor(denied))).status, 404);
      assert.equal(
        (
          await account.request(pathFor(denied), 'POST', {
            input: '另一会话',
            client_message_id: randomUUID(),
            externalModel: model
          })
        ).status,
        404
      );
    }
    if (!prior) {
      progress('concurrent retries');
      const client = randomUUID();
      const first = await a.run(main, opening, { client });
      assert.deepEqual(first.inputs, [opening]);
      assert.equal(await a.next(), undefined);
      progress('separate conversations');
      const alternate = await a.run(other, '今天看到了白云。');
      assert.doesNotMatch(alternate.prompt, /河边的花|我只想说说/);
      assert.equal(await candidate.identities(), 1);
      const separate = await b.run(foreign, peerOpening);
      assert.notEqual(first.agentId, separate.agentId);
      assert.doesNotMatch(separate.prompt, /河边的花|白云|我只想说说/);
      assert.equal(await candidate.identities(), 2);
      progress('disconnect');
      await a.run(main, '我还没讲完的是断线干扰项。', { fault: 'disconnect' });
      return {
        threads: [main, other, foreign],
        agents: [first.agentId, separate.agentId],
        client,
        turnId: first.turnId
      };
    }
    progress('replay after restart');
    assert.deepEqual(await a.send(main, opening, prior.client), { id: prior.turnId, state: 'committed' });
    assert.equal(await a.next(), undefined);
    assert.equal(await b.next(), undefined);
    assert.equal(candidate.prompts.length, 0);
    assert.equal(await candidate.identities(), 2);
    const peer = await b.run(foreign, resume);
    assert.deepEqual(peer.inputs, [peerOpening, resume]);
    assert.match(peer.prompt, /豆浆/);
    assert.doesNotMatch(peer.prompt, /河边的花|白云|我只想说说/);
    const committed = [opening];
    for (const fault of ['disconnect', 'cancel', 'reject', 'edit'] as const) {
      if (fault !== 'disconnect') {
        progress(fault);
        await a.run(main, '我还没讲完的是干扰项。', { fault });
      }
      progress(fault + ' recovery');
      const result = await a.run(main, resume);
      if (fault === 'edit') {
        assert.doesNotMatch(result.prompt, /河边的花|小满/);
        assert.match(result.prompt, /小寒/);
        committed.length = 0;
      } else {
        assert.match(result.prompt, /河边的花/);
        assert.doesNotMatch(result.prompt, /豆浆|白云/);
      }
      committed.push(resume);
      assert.deepEqual(result.inputs, committed);
    }
    assert.equal(await candidate.identities(), 2);
    assert.equal((await b.list()).agent.name, '小满');
    progress('local fallback');
    candidate.disable();
    engine.openai = undefined;
    await a.run(main, '今天傍晚的天空很美。', { local: true });
    assert.equal(await a.next(), undefined);
    return {};
  } finally {
    await db.$client.end();
  }
}
