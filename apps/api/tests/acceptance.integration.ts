import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql, connect, takeJob, processJob } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';
import { syntheticProvider } from '@meetmomo/momo-llm';

// The first city wording was promoted to regression after the initial failure. Reserve other wording for verification.
const strata = [
  ['city', '我居住在扬州', '我已经搬去镇江了', '居住城市', '扬州', '镇江'],
  ['name', '请叫我小青', '我改名了，现在叫小兰', '称呼', '小青', '小兰'],
  // Interests can be current together. A change withdraws the earlier one in the same message.
  ['preference', '我平时喜欢游泳', '我不再喜欢游泳了，我一直喜欢爬山', '偏好', '游泳', '爬山'],
  ['job', '我正在求职', '我继续找工作', '求职', '正在求职', '正在求职'],
  ['housing', '我最近在找房子', '我继续找房', '找房', '正在找房', '正在找房']
];
for (const [key, earlier, later, cue, past, current] of strata)
  test(`201.2 · fresh holdout ${key} 20 pairs`, async t => {
    const { a, b, engine } = await fixture(t);
    const worker = connect(process.env.TEST_WORKER_URL);
    t.after(() => worker.$client.end());
    engine.provider = syntheticProvider(new URL('http://mock:3000'));
    const clock = new Date('2041-01-01T04:20:00Z');
    engine.clock = () => new Date(clock);
    await a.request('/memory', 'PUT', { enabled: true });
    const send = async (input?, confirm = false) => {
      const client = randomUUID();
      const { id } = await (await a.send(input, client)).json();
      const turn = await a.run();
      assert.equal(turn.id, id);
      if (confirm) {
        const [event] = await a.query(sql`select id from outbox where reference=${id}`);
        const job = await takeJob(worker, 3000, event.id);
        assert.ok(await processJob(worker, job, clock, async () => ''));
      }
      const [row] = await a.query(sql`select reply,cursor,reply_id from turns where id=${id}`);
      return { ...row, client };
    };
    for (let i = 1; i <= 20; i++) {
      const label = `${key}-${i}`;
      await send(earlier, true);
      clock.setTime(+clock + (i % 2 ? 3600_000 : 86400_000) * i);
      await send(later, true);
      const text = i % 2 ? `我现在的${cue}是什么？` : `你记得我的${cue}吗？`;
      const latest = await send(text);
      const historical = await send(`我以前的${cue}是什么？`);
      assert.ok(latest.reply.includes(current), `${label} current`);
      assert.ok(historical.reply.includes(past), `${label} history`);
      const before = await a.changes();
      const restored = await Promise.all([a.history(a.id, latest.cursor - 1), a.history(a.id, latest.cursor - 1)]);
      for (const page of restored)
        assert.deepEqual(
          page.replies.map(r => r.reply_id),
          [latest.reply_id, historical.reply_id]
        );
      assert.equal((await a.send(text, latest.client)).status, 202);
      assert.deepEqual(await a.changes(), before);
      assert.equal((await b.request(`/conversations/${a.id}/turns`)).status, 404);
      const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
      assert.equal((await a.request('/deletions', 'POST', { key, revision })).status, 201);
      assert.equal((await a.history()).replies.length, 0, `${label} erasure`);
      assert.equal((await a.send(text, latest.client)).status, 410);
    }
  });
