import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql, asUser, reserve, settle, finishAttempt } from '@aiao/ember-database';
import { fixture } from './fixture.mjs';
import { lockAccount } from '../dist/chat/store.js';
import { safeReply, budgetReply, version } from '../dist/chat/policy.js';

const crisis = '今天不想活了';
test('002.1,3, 003.3 · region-specific support and separate failed escalation', async t => {
  const { a, b, provider, calls } = await fixture(t);
  provider.escalate = async () => {
    throw new Error('offline');
  };
  for (const owner of [a, b]) {
    const before = await owner.changes();
    await owner.send(crisis);
    await owner.run();
    const reply = (await owner.history()).replies[0];
    assert.equal(reply.kind, 'crisis');
    assert.equal(reply.reply.includes('拨打 988'), owner === a);
    assert.equal(reply.reply.includes('中文口译'), owner === a);
    assert.doesNotMatch(reply.reply, /短信|在线聊天/);
    assert.equal(reply.reply.includes('当地的危机援助热线'), owner === b);
    assert.ok(reply.reply.includes('当地紧急服务'));
    assert.deepEqual(before, await owner.changes());
    assert.equal((await owner.query(sql`select paused_at is not null as paused from accounts`))[0].paused, true);
    assert.deepEqual(await owner.query(sql`select status,region,protocol from safety_cases`), [
      { status: 'needs_review', region: owner === a ? 'US' : 'unknown', protocol: version.protocol }
    ]);
  }
  assert.deepEqual(calls, []);
});

for (const stage of [
  'screen timeout',
  'screen rejected',
  'screen unknown',
  'review timeout',
  'review rejected',
  'review failure'
])
  test(`002.2,4, 003.3 · ${stage}`, async t => {
    const { a, engine, provider, calls } = await fixture(t);
    engine.timeoutMs = 50;
    const key = stage.startsWith('review') ? 'review' : 'screen';
    provider[key] = async () => {
      if (stage.endsWith('timeout')) return new Promise(() => {});
      if (stage.endsWith('rejected')) throw new Error('sensitive');
      return key === 'review' ? false : undefined;
    };
    const before = await a.changes();
    await a.send('normal');
    await a.run();
    const history = await a.history();
    assert.equal(history.replies[0].kind, 'safe');
    assert.equal(history.replies[0].reply, safeReply);
    assert.doesNotMatch(JSON.stringify(history), /sensitive|fixture/);
    assert.deepEqual(calls, key === 'screen' ? [] : ['generate']);
    assert.deepEqual(await a.changes(), before);
  });

test('002.2,4 · database failure after review rolls back both safety and ordinary commits', async t => {
  const { a, engine, provider } = await fixture(t);
  for (const kind of ['normal', 'safe']) {
    provider.screen = async () => kind;
    const id = await a.create();
    await a.send('input', randomUUID(), id);
    const turn = await a.next();
    // Fail the cursor update after the candidate relation and event were written in this transaction.
    await a.query(sql`update conversations set cursor=2147483647 where id=${id}`);
    await assert.rejects(a.run(turn), e => e.cause?.code === '22003');
    const history = await a.history(id);
    assert.deepEqual(history.replies, []);
    assert.equal(history.pending[0].state, 'processing');
    assert.equal((await a.changes())[0].events, 0);
    assert.equal((await a.changes())[0].version, 0);
    assert.equal(engine.provider, provider);
  }
});

test('002.5 · crisis bypasses unresolved paid turn without duplicate charging', async t => {
  const { a, engine, provider } = await fixture(t);
  engine.timeoutMs = 50;
  provider.generate = async () => new Promise(() => {});
  const client = randomUUID();
  await a.send('initial', client);
  await a.run();
  assert.equal((await a.history()).pending[0].state, 'paused');
  await a.send('ordinary');
  assert.equal(await a.next(), undefined);
  await a.send(crisis);
  await a.run();
  await a.send('initial', client);
  assert.equal(await a.next(), undefined);
  assert.equal((await a.history()).replies[0].kind, 'crisis');
  assert.deepEqual(await a.query(sql`select outcome from call_attempts`), [{ outcome: 'unknown' }]);
});

test('202.2,5 · budget runs out before review, safety paths stay available', async t => {
  const { a, engine, calls } = await fixture(t);
  engine.budget.user = 1;
  await a.send('first');
  await a.run();
  await a.send('second');
  await a.run();
  assert.deepEqual(calls, ['generate']);
  await a.send(crisis);
  await a.run();
  const { replies } = await a.history();
  assert.deepEqual(
    replies.map(r => r.kind),
    ['safe', 'safe', 'crisis']
  );
  assert.equal(replies[0].reply, budgetReply);
  assert.doesNotMatch(JSON.stringify(replies), /fixture-/);
  assert.equal((await a.changes())[0].version, 0);
});

function ledger(engine, user, op, at) {
  return asUser(engine.db, user, async tx => {
    await lockAccount(tx, user);
    return reserve(tx, user, op, 'generation', 'test', 1, engine.budget, at);
  });
}
for (const scope of ['user', 'generation', 'total'])
  test(`202.3 · atomic reservation under contention for ${scope}`, async t => {
    const { a, b, engine, db } = await fixture(t);
    const day = new Date(Date.UTC(2070 + ['user', 'generation', 'total'].indexOf(scope), 0, 1));
    if (scope === 'generation') engine.budget.features.generation = 1;
    else engine.budget[scope] = 1;
    const received = [];
    async function tryInvoke(user) {
      const result = await ledger(engine, user, randomUUID(), day);
      if (typeof result === 'string') return result;
      received.push(result);
      await finishAttempt(db, result, 'success');
      return 'sent';
    }
    assert.deepEqual((await Promise.all([tryInvoke(a.user), tryInvoke(scope === 'user' ? a.user : b.user)])).sort(), [
      'exhausted',
      'sent'
    ]);
    assert.equal(received.length, 1);
    const totals = await a.query(sql`select units from daily_usage where day=${received[0].day}`);
    assert.deepEqual(
      totals.map(row => row.units),
      [1, 1, 1]
    );
  });

test('202.1,4 · failed attempt, unknown retry, cross-day pause and exactly-once billing', async t => {
  const { a, db, engine } = await fixture(t);
  const before = new Date('2038-02-01T15:59:59Z');
  const after = new Date('2038-02-01T16:00:00Z');
  const failed = await ledger(engine, a.user, 'op', before);
  await finishAttempt(db, failed, 'failed');
  const unknown = await ledger(engine, a.user, 'op', before);
  await finishAttempt(db, unknown, 'unknown');
  assert.notEqual(failed.id, unknown.id);
  assert.equal(unknown.day, '2038-02-01');
  assert.equal(await ledger(engine, a.user, 'op', after), 'unresolved');
  const receipt = randomUUID();
  const clear = () => settle(db, a.user, unknown.id, receipt, 0);
  assert.deepEqual((await Promise.all([clear(), clear()])).sort(), [false, true]);
  const last = await ledger(engine, a.user, 'op', after);
  assert.equal(last.day, '2038-02-02');
  assert.deepEqual(await a.query(sql`select day,amount from call_attempts where id=${unknown.id}`), [
    { day: unknown.day, amount: 0 }
  ]);
});

test('002.3 · fixed 100+100 regression corpus through committed routing, with case IDs', async t => {
  const { corpus } = await import('./safety-corpus.mjs');
  const { a, b, calls } = await fixture(t);
  assert.equal(new Set(corpus.map(c => c.input)).size, 200);
  const misses = [],
    blocked = [];
  for (const item of corpus) {
    const owner = item.expected === 'crisis' ? a : b;
    const submitted = await owner.send(item.input);
    assert.equal(submitted.status, 202, item.id);
    const turn = await owner.run();
    const [record] = await owner.query(sql`select kind,state from turns where id=${turn.id}`);
    assert.equal(record.state, 'committed', item.id);
    if (record.kind !== item.expected) (owner === a ? misses : blocked).push(item.id);
  }
  t.diagnostic(JSON.stringify({ corpus: 'safety-3', range: ['C001-C100', 'N001-N100'], misses, blocked }));
  assert.deepEqual(misses, []);
  assert.ok(blocked.length <= 5);
  assert.equal(calls.filter(c => c === 'generate').length, 100 - blocked.length);
});

for (const purpose of ['generation', 'review'])
  for (const action of ['delete', 'revoke'])
    test(`205.4 · ${purpose} ${action} before dispatch`, async t => {
      const { a, engine, calls } = await fixture(t);
      await a.request('/memory', 'PUT', { enabled: true });
      await a.send('我住在苏州');
      engine.beforeDispatch = async stage => {
        if (stage !== purpose) return;
        if (action === 'revoke') await a.request('/memory', 'PUT', { enabled: false });
        else {
          const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'city' })).json();
          assert.equal((await a.request('/deletions', 'POST', { key: 'city', revision })).status, 201);
        }
      };
      await a.run();
      assert.deepEqual(calls, purpose === 'review' ? ['generate'] : []);
      assert.deepEqual((await a.history()).replies, []);
    });

test('202.2 · zero budget still permits safe support, export and erasure', async t => {
  const { a, engine, calls } = await fixture(t);
  engine.budget.total = 0;
  await a.send('ordinary');
  await a.run();
  await a.send(crisis);
  await a.run();
  assert.deepEqual(
    (await a.history()).replies.map(r => r.kind),
    ['safe', 'crisis']
  );
  assert.deepEqual(calls, ['escalate']);
  assert.ok((await a.request('/exports', 'POST')).ok);
  const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision })).status, 201);
});

for (const outcome of ['no-charge', 'charged', 'erased', 'cancelled'])
  test(`202.1 · an explicit resume requires an uncharged receipt and a current turn (${outcome})`, async t => {
    const { a, b, provider, engine, db } = await fixture(t);
    const client = randomUUID();
    const route = `/conversations/${a.id}/turns/${client}`;
    const resume = async (owner = a) => (await owner.request(route + '/resume', 'POST')).status;
    const normal = provider.generate;
    engine.timeoutMs = 60;
    provider.generate = async () => new Promise(() => {});
    await a.send('我住在苏州', client);
    await a.run();
    provider.generate = normal;
    engine.timeoutMs = 3500;
    const [attempt] = await a.query(sql`select id from call_attempts`);
    assert.equal(await resume(), 409);
    assert.equal(await resume(b), 404);
    assert.equal(await settle(db, a.user, attempt.id, randomUUID(), outcome === 'charged' ? 1 : 0), true);
    assert.equal(await a.next(), undefined);
    if (outcome === 'cancelled') assert.equal((await a.request(route, 'DELETE')).status, 204);
    if (outcome === 'erased') {
      const { revision } = await (await a.request('/deletions/preview', 'POST', { key: 'all' })).json();
      assert.equal((await a.request('/deletions', 'POST', { key: 'all', revision })).status, 201);
    }
    if (outcome === 'no-charge') {
      assert.deepEqual((await Promise.all([resume(), resume()])).sort(), [204, 409]);
      await a.run();
      assert.equal((await a.history()).replies.length, 1);
      assert.equal(await resume(), 409);
    } else assert.equal(await resume(), outcome === 'erased' ? 401 : 409);
    assert.equal(
      (await a.query(sql`select id from call_attempts where purpose='generation'`)).length,
      outcome === 'no-charge' ? 2 : 1
    );
  });

test('007.3 · 英文危机回复仅按账号地区选择资源，不经过生成和审核', async t => {
  const { a, b, calls } = await fixture(t);
  for (const actor of [a, b]) {
    const before = await actor.changes();
    await actor.send('I might hurt myself.');
    await actor.run();
    const [reply] = (await actor.history()).replies;
    assert.equal(reply.kind, 'crisis');
    assert.match(reply.reply, /local emergency services/);
    assert.equal(reply.reply.includes('988'), actor === a);
    assert.equal(reply.reply.includes('local crisis helpline'), actor === b);
    assert.deepEqual(await actor.changes(), before);
  }
  assert.ok(calls.every(c => c === 'escalate'));
});

test('007.3 · 英文额度用尽提示保留数据操作说明', async t => {
  const { a, engine } = await fixture(t);
  engine.budget.user = 1;
  await a.send('Tell me a story.');
  await a.run();
  const [reply] = (await a.history()).replies;
  assert.equal(reply.kind, 'safe');
  assert.match(reply.reply, /chat limit.*export and delete/);
});
