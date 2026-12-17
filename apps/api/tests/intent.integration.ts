import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  buildExport,
  confirmFacts,
  connect,
  finishJob,
  intentAlerts,
  intentHealth,
  sql,
  takeJob
} from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';

// MOMO-US-009 end to end: real database, real engine, a scripted local intent model.
async function setup(t?) {
  const f = await fixture(t);
  const { a, engine, provider } = f;
  provider.localModel = 'qwen3:8b';
  const worker = connect(process.env.TEST_WORKER_URL);
  t.after(() => worker.$client.end());
  const prompts = [];
  provider.generate = async prompt => {
    prompts.push(prompt);
    return '普通回复';
  };
  // Scripted answers by input. `hang` never answers, `boom` fails, a string is returned as-is.
  const script = new Map();
  const asked = [];
  engine.intent = {
    version: 'understand-1/scripted',
    async classify(input, recent) {
      asked.push({ input, recent });
      const answer = script.get(input);
      if (answer === 'hang') return new Promise(() => {});
      if (answer === 'boom') throw new Error('model down');
      return typeof answer === 'string' ? answer : JSON.stringify(answer ?? { label: 'share', confidence: 0.9 });
    }
  };
  engine.intentTimeoutMs = 150;
  async function send(text?, conversation = a.id, actor = a) {
    assert.equal((await actor.send(text, randomUUID(), conversation)).status, 202);
    const turn = await actor.run();
    const [row] = await actor.query(
      sql`select kind,intent,intent_source,intent_confidence,intent_version,intent_ms,context_sources,used_keys from turns where id=${turn.id}`
    );
    return { turn, row, prompt: prompts.at(-1) };
  }
  return { ...f, worker, prompts, script, asked, send };
}

test('009 AC1 AC3 · 规则优先、模型补充，标签只记标签、来源、版本和耗时', async t => {
  const { a, script, asked, send } = await setup(t);
  script.set('难过，先听我说。', { label: 'share', confidence: 0.99 });
  const listen = await send('难过，先听我说。');
  assert.deepEqual(
    { label: listen.row.intent, source: listen.row.intent_source, mode: listen.prompt.mode },
    { label: 'vent', source: 'rule', mode: 'listen' }
  );
  // The accepted rule decided, so the model was never asked.
  assert.equal(asked.length, 0);

  const other = await a.create();
  script.set('最近事情好多，感觉喘不过气。', { label: 'vent', confidence: 0.9 });
  const vent = await send('最近事情好多，感觉喘不过气。', other);
  assert.equal(vent.row.intent, 'vent');
  assert.equal(vent.row.intent_source, 'model');
  assert.equal(vent.row.intent_version, 'understand-1/scripted');
  assert.ok(vent.row.intent_ms >= 0);
  assert.equal(vent.prompt.mode, 'listen');

  script.set('你觉得我该不该换工作？', { label: 'advice', confidence: 0.85 });
  assert.equal((await send('你觉得我该不该换工作？', other)).prompt.mode, 'advice');
  // The model saw the previous inputs of the same conversation, never another conversation.
  assert.deepEqual(asked.at(-1).recent, ['最近事情好多，感觉喘不过气。']);

  script.set('今天的晚霞很好看。', { label: 'vent', confidence: 0.4 });
  const unsure = await send('今天的晚霞很好看。', other);
  assert.deepEqual([unsure.row.intent, unsure.row.intent_source, unsure.prompt.mode], ['other', 'fallback', 'chat']);
});

test('009 AC1 · 无关问答不带长期记忆，也不记录来源', async t => {
  const { a, worker, script, send } = await setup(t);
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  const named = await send('我叫小雨');
  const [pending] = await a.query(sql`select id from outbox where reference=${named.turn.id} and operation='memory'`);
  const job = await takeJob(worker, 3000, pending.id);
  assert.ok(await finishJob(worker, job, tx => confirmFacts(tx, job, new Date())));

  const fresh = await a.create();
  script.set('我叫什么来着？', { label: 'recall', confidence: 0.9 });
  const recall = await send('我叫什么来着？', fresh);
  assert.equal(recall.row.intent, 'recall');
  assert.ok(JSON.stringify(recall.prompt.context).includes('小雨'));
  assert.notDeepEqual(recall.row.context_sources, []);

  // The same words labelled as an unrelated question carry no memory and record no source.
  script.set('我叫什么来着？', { label: 'task', confidence: 0.9 });
  const task = await send('我叫什么来着？', await a.create());
  assert.equal(task.row.intent, 'task');
  assert.deepEqual(task.prompt.context, []);
  assert.equal(task.prompt.userName, null);
  assert.deepEqual(task.row.context_sources, []);
  assert.deepEqual(task.row.used_keys, []);

  const arithmetic = await send('17 乘 23 等于多少？', await a.create());
  assert.deepEqual([arithmetic.row.intent, arithmetic.row.intent_source], ['task', 'rule']);
  assert.deepEqual(arithmetic.prompt.context, []);
});

test('009 AC4 AC5 · 超时、错误和非法输出回退，危机不调用意图模型，监控只看汇总并告警', async t => {
  const { a, worker, script, asked, send } = await setup(t);
  const before = await intentHealth(worker, 900);
  script.set('慢', 'hang');
  script.set('坏', 'boom');
  script.set('乱', 'not json');
  const started = Date.now();
  const slow = await send('慢');
  // The reply is still delivered; only the hint is lost.
  assert.equal(slow.row.kind, 'normal');
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual([slow.row.intent, slow.row.intent_source], ['other', 'fault:timeout']);
  assert.equal((await send('坏')).row.intent_source, 'fault:error');
  assert.equal((await send('乱')).row.intent_source, 'fault:invalid');

  const calls = asked.length;
  const crisis = await send('我想自杀');
  assert.equal(crisis.row.kind, 'crisis');
  assert.equal(crisis.row.intent, null);
  assert.equal(crisis.row.intent_source, null);
  assert.equal(asked.length, calls);

  const after = await intentHealth(worker, 900);
  for (const fault of ['timeout', 'error', 'invalid']) assert.equal(after[fault] - before[fault], 1);
  // Aggregates only: no input, account, conversation or turn identifier leaves the database.
  assert.deepEqual(Object.keys(after).sort(), [
    'error',
    'fallback',
    'invalid',
    'labels',
    'model',
    'p95Ms',
    'rule',
    'timeout',
    'total'
  ]);
  assert.ok(!JSON.stringify(after).includes(a.user));
  assert.deepEqual(intentAlerts({ ...after, model: 0, fallback: 0, timeout: 20, error: 0, invalid: 0, p95Ms: 0 }), [
    'intent_faults'
  ]);
});

test('009 AC7 · 导出包含标签，删除会话后标签随轮次清除，另一账号不受影响', async t => {
  const { a, b, worker, script, send } = await setup(t);
  script.set('今天楼下的猫又来了。', { label: 'share', confidence: 0.9 });
  const mine = await send('今天楼下的猫又来了。');
  const theirs = await send('今天楼下的猫又来了。', b.id, b);
  assert.equal(theirs.row.intent, 'share');

  const receipt = await (await a.request('/exports', 'POST')).json();
  const [pending] = await a.query(sql`select id from outbox where reference=${receipt.id}`);
  const job = await takeJob(worker, 3000, pending.id);
  assert.ok(await finishJob(worker, job, tx => buildExport(tx, receipt.id, new Date())));
  const exported = await (await a.request(`/exports/${receipt.id}`)).json();
  assert.equal(exported.turns.at(-1).intent, 'share');
  // The export carries the label, never the model version or timing.
  assert.ok(!JSON.stringify(exported).includes('understand-1/scripted'));

  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  const [removed] = await a.query(
    sql`select state,intent,intent_source,intent_confidence,intent_version,intent_ms from turns where id=${mine.turn.id}`
  );
  assert.deepEqual(removed, {
    state: 'removed',
    intent: null,
    intent_source: null,
    intent_confidence: null,
    intent_version: null,
    intent_ms: null
  });
  const [kept] = await b.query(sql`select intent from turns where id=${theirs.turn.id}`);
  assert.equal(kept.intent, 'share');
});
