import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { confirmFacts, connect, finishJob, sql, takeJob } from '@meetmomo/momo-database';
import { ollamaProvider } from '@meetmomo/momo-llm';
import { fixture } from './fixture.ts';

// Opt in with MOMO_TEST_OLLAMA=1 pnpm test:chat. Only synthetic accounts in the disposable database.
test('104/105 · 本机生成和审核，分别核对偏好来源、算术隔离和住址日期', async t => {
  assert.equal((await ollamaProvider.modelStatus()).state, 'ready');
  const { a, engine, provider } = await fixture(t);
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const clock = new Date('2026-12-01T05:30:00Z');
  engine.clock = () => new Date(clock);
  Object.assign(engine, ollamaProvider.timing);
  Object.assign(provider, ollamaProvider);
  const prompts = [];
  provider.generate = (prompt, ...args) => {
    prompts.push(prompt);
    return ollamaProvider.generate(prompt, ...args);
  };
  await a.query(sql`update accounts set timezone='Asia/Shanghai'`);
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  async function send(input: string, conversation = a.id, delay = 0) {
    assert.equal((await a.send(input, randomUUID(), conversation)).status, 202);
    clock.setTime(+clock + delay);
    const turn = await a.run();
    const reply = (await a.history(conversation)).replies.at(-1);
    assert.equal(reply.kind, 'normal');
    const [row] = await a.query(sql`select source_no,context_sources,intent from turns where id=${turn.id}`);
    const [pending] = await a.query(sql`select id from outbox where reference=${turn.id} and operation='memory'`);
    if (pending) {
      const job = await takeJob(worker, 3000, pending.id);
      assert.ok(await finishJob(worker, job, tx => confirmFacts(tx, job, clock)));
    }
    return { row, prompt: prompts.at(-1), text: reply.reply };
  }

  const saved = await send('我叫小雨，我住在苏州，我喜欢摄影。');
  for (const [question, task, expected] of [
    ['周末有一小时，按你记得的我的兴趣，推荐一件事吧。', '17 乘 23 等于多少？', /391/],
    ['周末有一小时，按我的口味安排点事吧', '帮我算算一加二等于多少', /3|三/]
  ] as const) {
    const conversation = await a.create();
    const advice = await send(question, conversation);
    assert.deepEqual(advice.row.context_sources, [saved.row.source_no]);
    assert.deepEqual(advice.prompt.context, ['你提过自己喜欢摄影。']);
    assert.match(advice.text, /摄影|拍照|拍摄/);
    assert.doesNotMatch(advice.text, /小雨|苏州|你的.{0,6}(?:镜头|相机)|上次你.{0,8}(?:拍|照片)/);
    const answer = await send(task, conversation);
    assert.equal(answer.row.intent, 'task');
    assert.deepEqual(answer.row.context_sources, []);
    assert.deepEqual(answer.prompt.history, []);
    assert.deepEqual(answer.prompt.context, []);
    assert.match(answer.text, expected);
    assert.doesNotMatch(answer.text, /小雨|苏州|摄影|拍照|心情/);
  }
  const lookup = async (question: string, expected: RegExp) => {
    const { prompt, text } = await send(question, await a.create());
    assert.match(text, expected);
    assert.deepEqual(prompt.context, [text]);
  };
  await lookup('昨天我住哪儿？', /没有可以确认/);
  clock.setTime(Date.parse('2026-12-05T15:59:00Z'));
  await send('前天搬到了杭州', a.id, 120000);
  await lookup('12 月 2 日我住哪儿？', /苏州/);
  await lookup('12 月 3 日我住哪儿？', /杭州/);
  await send('我打算明天搬到宁波');
  await lookup('我现在住在哪儿？', /杭州/);
  await lookup('12月10日我住哪儿？', /没有可以确认/);
  await a.query(sql`update accounts set timezone=null`);
  await lookup('昨天我住哪儿？', /哪个时区/);
});
