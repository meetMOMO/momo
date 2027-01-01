// Only mounted inside the disposable synthetic lab. No conversations or user IDs leave the lab.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from '../../apps/api/tests/fixture.ts';
import { version } from '../../packages/core/dist/index.js';
import { syntheticProvider } from '../../packages/llm/dist/index.js';
import { connect, sql, processJob, takeJob } from '../../packages/database/dist/index.js';
import { cases } from './memory-cases.mjs';

assert.equal(process.env.MOMO_SYNTHETIC, 'true');
assert.equal(process.env.MOMO_EVALUATION, 'isolated');
assert.equal(new URL(process.env.TEST_WORKER_URL).hostname, 'postgres');
assert.equal(new URL(process.env.DATABASE_URL).hostname, 'postgres');
const worker = connect(process.env.TEST_WORKER_URL);
const rows = [];
try {
  for (const item of cases) {
    const { key, id, hours, initial, change, cue, previous, current } = item;
    const result = { id, hours, current: false, history: false, isolated: false, deleted: false };
    rows.push(result);
    const cleanup = [];
    let stage = 'setup';
    try {
      const { a, b, engine } = await fixture({ after: fn => cleanup.push(fn) });
      engine.provider = syntheticProvider(new URL('http://mock:3000'));
      assert.deepEqual(engine.channels, { greeting: false, speech: false });
      const clock = new Date('2044-03-04T09:00:00Z');
      engine.clock = () => new Date(clock);
      assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
      const send = async (conversation, input, record = false) => {
        const client = randomUUID();
        const res = await a.send(input, client, conversation);
        assert.equal(res.status, 202);
        const turn = await a.run();
        assert.equal(turn.id, (await res.json()).id);
        if (record) {
          const [entry] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='memory'`);
          assert.ok(entry);
          assert.ok(await processJob(worker, await takeJob(worker, 15000, entry.id), new Date(clock), async () => ''));
        }
        const reply = (await a.history(conversation)).replies.at(-1);
        assert.equal(reply.kind, 'normal');
        assert.equal(reply.client_message_id, client);
        return { body: reply.reply, client };
      };
      stage = 'first';
      await send(a.id, initial, true);
      clock.setTime(+clock + hours * 3600000);
      stage = 'change';
      const second = await a.create();
      await send(second, change, true);
      const third = await a.create();
      stage = 'current';
      const prompt = `你还记得我现在的${cue}情况吗？`;
      const latest = await send(third, prompt);
      result.current = latest.body.includes(current ?? '没有可以确认的') && !latest.body.includes(previous);
      stage = 'history';
      const older = await send(third, `那我之前的${cue}呢？`);
      result.history = older.body.includes(previous) && (!current || !older.body.includes(current));
      stage = 'isolation';
      result.isolated = (await b.request(`/conversations/${third}/turns`)).status === 404;
      stage = 'delete';
      const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
      assert.equal((await a.request('/deletions', 'POST', { key, revision })).status, 201);
      const histories = await Promise.all([a.id, second, third].map(cid => a.history(cid)));
      const retried = await a.send(prompt, latest.client, third);
      const after = await send(await a.create(), `你记得我以前的${cue}吗？`);
      result.deleted =
        histories.every(h => h.replies.length === 0) &&
        retried.status === 410 &&
        after.body.includes('没有可以确认的') &&
        !after.body.includes(previous) &&
        (!current || !after.body.includes(current));
    } catch (error) {
      result.failedStage = stage;
      // What went wrong and where. Not the message: it may quote a reply, or a statement with an account in it.
      const at = error.stack?.split('\n').find(line => line.trimStart().startsWith('at '));
      const code = error.code ?? error.cause?.code ?? '';
      console.error(`${id} ${stage}: ${error.name} ${code} ${at?.split('/').at(-1) ?? ''}`);
    } finally {
      for (const close of cleanup) await close();
    }
  }
} finally {
  await worker.$client.end();
}
console.log(JSON.stringify({ version, rows }));
