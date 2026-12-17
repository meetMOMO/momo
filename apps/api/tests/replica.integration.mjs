import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { asUser, buildProjection, connect, processJob, renderProjection, sql, takeJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.mjs';
import { executeTurn } from '../dist/chat/engine.js';
import { claim } from '../dist/chat/store.js';
import { replica } from '../dist/chat/replica.js';

// A stand-in for the Letta local backend. It records what an external copy would have received.
function fakeBackend() {
  const state = { agents: new Map(), created: [], purged: [], generated: [], fail: false, purgeFails: false, delay: 0 };
  const backend = {
    name: 'fake-letta',
    async createAgent() {
      await new Promise(resolve => setTimeout(resolve, state.delay));
      const id = `agent-local-${randomUUID()}`;
      state.created.push(id);
      state.agents.set(id, { memory: '' });
      return id;
    },
    async writeMemory(id, text) {
      if (!state.agents.has(id)) throw new Error('gone');
      state.agents.get(id).memory = text;
    },
    async generate(id, messages) {
      if (state.fail) throw new Error('letta offline');
      state.generated.push({ id, messages: JSON.stringify(messages), memory: state.agents.get(id).memory });
      return `replica-draft-${state.generated.length}`;
    },
    async purge(id) {
      if (state.purgeFails) throw new Error('purge failed');
      state.purged.push(id);
      state.agents.delete(id);
    }
  };
  return { state, backend };
}

async function setup(t) {
  const f = await fixture(t);
  const { a, b, engine, provider, db } = f;
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  provider.localModel = 'qwen3:8b';
  const local = [];
  provider.generate = async prompt => {
    local.push(prompt);
    return 'local-draft';
  };
  const { state, backend } = fakeBackend();
  engine.replica = replica(db, backend);
  const clock = new Date();
  async function record(input, actor = a, conversation = actor.id) {
    await actor.send(input, randomUUID(), conversation);
    const turn = await actor.run();
    for (const { id } of await actor.query(sql`select id from outbox where reference=${turn.id} and state='queued'`))
      await processJob(worker, await takeJob(worker, 3000, id), clock, async () => '');
    return turn;
  }
  const bindings = actor => actor.query(sql`select agent_id,revoked_at from companion_agents`);
  const project = actor =>
    asUser(db, actor.user, async tx =>
      buildProjection(tx, (await tx.execute(sql`select * from accounts`)).rows[0], clock)
    );
  for (const actor of [a, b]) await actor.request('/memory', 'PUT', { enabled: true });
  return { ...f, worker, state, backend, local, record, bindings, project, clock };
}

test('006.2 · 同账号同角色只绑定一个身份，并发与重启不重复创建，另一账号读不到', async t => {
  const { a, b, engine, db, state, backend, bindings } = await setup(t);
  state.delay = 200;
  const second = await a.create();
  await a.send('第一件事', randomUUID());
  await a.send('第二件事', randomUUID(), second);
  const turns = [await claim(db, a.user, engine.leaseMs), await claim(db, a.user, engine.leaseMs)];
  assert.ok(turns.every(Boolean));
  // Two API processes: each has its own replica, so only the unique binding keeps them from duplicating.
  const otherProcess = { ...engine, replica: replica(db, backend) };
  await Promise.all([executeTurn(engine, turns[0]), executeTurn(otherProcess, turns[1])]);
  const [bound] = await bindings(a);
  assert.equal((await bindings(a)).length, 1);
  assert.equal(state.created.length, 2);
  assert.deepEqual(
    state.purged,
    state.created.filter(id => id !== bound.agent_id)
  );
  assert.ok(state.generated.every(g => g.id === bound.agent_id));
  // After a restart, a new engine instance reuses the stored binding.
  engine.replica = replica(db, backend);
  await a.send('重启之后', randomUUID());
  await a.run();
  assert.equal(state.created.length, 2);
  assert.equal(state.generated.at(-1).id, bound.agent_id);
  await b.send('另一个账号', randomUUID());
  await b.run();
  const [other] = await bindings(b);
  assert.notEqual(other.agent_id, bound.agent_id);
  assert.equal(state.generated.at(-1).id, other.agent_id);
  assert.deepEqual(
    await b.query(sql`select count(*)::int as n from companion_agents where agent_id=${bound.agent_id}`),
    [{ n: 0 }]
  );
});

test('006.3,4 · 只有已审提交的轮次进入后续输入，新会话不带旧对话和临时倾听，副本故障回本机路径', async t => {
  const { a, provider, state, local, record } = await setup(t);
  await record('我叫夏雨，我喜欢摄影');
  let reviews = 0;
  // Reject the first reviewed draft after the profile turn.
  provider.review = async () => ++reviews !== 1;
  await a.send('我很难过，先听我说', randomUUID());
  await a.run();
  await a.send('我接着说', randomUUID());
  await a.run();
  const history = await a.history();
  assert.deepEqual(
    history.replies.map(r => r.kind),
    ['normal', 'safe', 'normal']
  );
  // The rejected second draft never reaches a later prompt or the replica's memory.
  assert.doesNotMatch(state.generated.at(-1).messages, /replica-draft-2/);
  assert.doesNotMatch(state.generated.at(-1).memory, /replica-draft/);
  const other = await a.create();
  await a.send('后来呢', randomUUID(), other);
  await a.run();
  const fresh = state.generated.at(-1);
  assert.doesNotMatch(fresh.messages, /很难过|我接着说/);
  assert.match(fresh.memory, /name: 夏雨/);
  assert.match(fresh.memory, /preference: 摄影/);
  // The replica is offline: the local path answers and the reply is still reviewed and committed.
  state.fail = true;
  await a.send('今天天气不错', randomUUID(), other);
  await a.run();
  assert.equal(local.at(-1).input, '今天天气不错');
  assert.equal((await a.history(other)).replies.at(-1).reply, 'local-draft');
});

test('108.1 · 副本记忆就是当前授权投影，只含已确认内容和来源编号', async t => {
  const { a, state, record, project } = await setup(t);
  await record('我叫夏雨，我喜欢摄影和跑步');
  await a.send('我住在杭州', randomUUID());
  await a.run();
  const projection = await project(a);
  const memory = state.generated.at(-1).memory;
  assert.equal(memory, renderProjection(projection));
  assert.match(memory, /\[#1\]/);
  assert.doesNotMatch(memory, /杭州/);
});

test('108.2,3 · 撤权或单项遗忘后旧副本被清除并从剩余授权重建，重新授权不恢复', async t => {
  const { a, b, state, record, bindings } = await setup(t);
  await record('我叫夏雨，我喜欢摄影和跑步');
  await record('今天去公园了');
  await record('我叫小舟', b);
  const [first] = await bindings(a);
  const [other] = await bindings(b);
  await record('我不再喜欢摄影了');
  // A withdrawal is an ordinary new version. It reaches the replica at the next reply, rewritten in place.
  await record('再聊一句');
  assert.doesNotMatch(state.agents.get(first.agent_id).memory, /摄影/);
  assert.ok(!state.purged.includes(first.agent_id));
  await a.request('/memory', 'PUT', { enabled: false });
  await a.send('在吗', randomUUID());
  await a.run();
  assert.ok(state.purged.includes(first.agent_id));
  const [revoked] = await bindings(a);
  assert.equal(state.agents.get(revoked.agent_id).memory.split('\n').length, 1);
  await a.request('/memory', 'PUT', { enabled: true });
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'name' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'name', revision })).status, 201);
  await a.send('现在呢', randomUUID());
  await a.run();
  const [rebuilt] = await bindings(a);
  assert.ok(state.purged.includes(revoked.agent_id));
  const memory = state.agents.get(rebuilt.agent_id).memory;
  assert.match(memory, /跑步/);
  assert.doesNotMatch(memory, /夏雨|摄影/);
  assert.deepEqual(await bindings(b), [other]);
  assert.ok(!state.purged.includes(other.agent_id));
});

test('108.4 · 全删后副本被吊销，清除完成前在线删除核验不通过，完成后通过', async t => {
  const { a, engine, worker, state, record, bindings, clock } = await setup(t);
  await record('我叫夏雨，我喜欢摄影');
  const [bound] = await bindings(a);
  state.purgeFails = true;
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
  const receipt = await (await a.request('/deletions', 'POST', { key: 'all', revision })).json();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok((await bindings(a))[0].revoked_at);
  const [online] = await a.query(sql`select id from outbox where reference=${receipt.id} and operation='online'`);
  await assert.rejects(
    processJob(worker, await takeJob(worker, 3000, online.id), clock, async () => ''),
    /cleanup_incomplete/
  );
  state.purgeFails = false;
  await engine.replica.sweep(a.user);
  assert.deepEqual(await bindings(a), []);
  assert.ok(state.purged.includes(bound.agent_id));
  await a.query(sql`update outbox set state='queued',due_at=now(),lease_until=null where id=${online.id}`);
  assert.equal(await processJob(worker, await takeJob(worker, 3000, online.id), clock, async () => ''), true);
});

test('006.9 · 同账号并发回复时，副本写入互斥，且相同投影只写一次', async t => {
  const { a, db, state, backend } = await setup(t);
  let active = 0;
  let peak = 0;
  let writes = 0;
  const write = backend.writeMemory;
  backend.writeMemory = async (id, text) => {
    active++;
    writes++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 50));
    await write(id, text);
    active--;
  };
  const projection = await asUser(db, a.user, async tx =>
    buildProjection(tx, (await tx.execute(sql`select * from accounts`)).rows[0], new Date())
  );
  const engineReplica = replica(db, backend);
  const messages = [{ role: 'user', content: 'hi' }];
  await Promise.all(
    [1, 2, 3].map(() => engineReplica.generate(a.user, projection, messages, AbortSignal.timeout(5000)))
  );
  assert.equal(peak, 1);
  assert.equal(writes, 1);
  assert.equal(state.created.length, 1);
});
