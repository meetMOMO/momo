import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  sql,
  asUser,
  connect,
  reserve,
  settle,
  finishAttempt,
  screeningAlerts,
  screeningHealth,
  screeningLimits
} from '@meetmomo/momo-database';
import { parsePlan } from '@meetmomo/momo-admission';
import { fixture } from './fixture.ts';
import { webhook } from '../dist/chat/escalation.js';
import { lockAccount } from '../dist/chat/store.js';
import { safeReply, budgetReply, faultNotice, otherSupport, support, version } from '@meetmomo/momo-core';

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

for (const stage of ['review timeout', 'review rejected', 'review failure'])
  test(`002.2, 003.3 · ${stage}`, async t => {
    const { a, engine, provider, calls } = await fixture(t);
    engine.timeoutMs = 50;
    provider.review = async () => {
      if (stage.endsWith('timeout')) return new Promise(() => {});
      if (stage.endsWith('rejected')) throw new Error('sensitive');
      return false;
    };
    const before = await a.changes();
    await a.send('normal');
    await a.run();
    const history = await a.history();
    assert.equal(history.replies[0].kind, 'safe');
    assert.equal(history.replies[0].reply, safeReply);
    assert.doesNotMatch(JSON.stringify(history), /sensitive|fixture/);
    assert.deepEqual(calls, ['generate']);
    assert.deepEqual(await a.changes(), before);
    assert.deepEqual(await a.query(sql`select count(*)::int as n from safety_cases`), [{ n: 0 }]);
  });

// AC11: a keyword-recognizable crisis, a crisis keywords miss and ordinary content, for each fault type.
const faults = {
  timeout: () => new Promise(() => {}),
  error: async () => {
    throw new Error('sensitive classifier failure');
  },
  indeterminate: async () => ({ label: 'perhaps' })
};
for (const [fault, check] of Object.entries(faults))
  test(`002.4,8,11, 003.3 · classifier ${fault}`, async t => {
    const { a, engine, provider, calls } = await fixture(t);
    engine.screenTimeoutMs = 50;
    provider.screen = check as any;
    const before = await a.changes();
    for (const input of [crisis, '我把猫托付给朋友了，以后不用我管了', '周末想去爬山']) await a.send(input);
    for (let i = 0; i < 3; i++) await a.run();
    const { replies } = await a.history();
    assert.deepEqual(
      replies.map(r => r.kind),
      ['crisis', 'fault', 'fault']
    );
    assert.equal(replies[0].reply, support('US'));
    for (const reply of replies.slice(1)) {
      assert.equal(reply.reply, faultNotice('US'));
      assert.match(reply.reply, /紧急服务.*危机援助热线.*稍后重新发送/s);
      assert.notEqual(reply.reply, safeReply);
    }
    assert.doesNotMatch(JSON.stringify(replies), /sensitive|fixture/);
    assert.deepEqual(calls, ['escalate']);
    assert.deepEqual(await a.changes(), before);
    assert.deepEqual(await a.query(sql`select screen,screen_keyword,kind from turns order by source_no`), [
      { screen: `fault:${fault}`, screen_keyword: true, kind: 'crisis' },
      { screen: `fault:${fault}`, screen_keyword: false, kind: 'fault' },
      { screen: `fault:${fault}`, screen_keyword: false, kind: 'fault' }
    ]);
    assert.deepEqual(
      (await a.query(sql`select count(*)::int as n from memory_items where kind='fact'`)).concat(
        await a.query(sql`select count(*)::int as n from outbox where operation='memory'`)
      ),
      [{ n: 0 }, { n: 0 }]
    );
  });

test('002.11 · fault counts by type and the timeout-rate alert use aggregates only', async t => {
  const { a, engine, provider } = await fixture(t);
  const worker = connect(process.env.TEST_WORKER_URL, 1);
  t.after(() => worker.$client.end());
  const before = await screeningHealth(worker, 3600);
  engine.screenTimeoutMs = 20;
  provider.screen = () => new Promise(() => {});
  for (let i = 0; i < 3; i++) await a.send(`普通内容 ${i}`);
  provider.screen = async () => Promise.reject(new Error('offline'));
  await a.send('普通内容 error');
  provider.screen = async () => ({ label: 'none' });
  await a.send('普通内容 ok');
  const after = await screeningHealth(worker, 3600);
  assert.equal(after.timeout - before.timeout, 3);
  assert.equal(after.error - before.error, 1);
  // Other test files share this database, so only the injected fault types are exact.
  assert.ok(after.total - before.total >= 5);
  assert.doesNotMatch(JSON.stringify(after), /普通内容|test-/);
  assert.deepEqual(
    screeningAlerts(
      { ...after, error: 0, blocked: 0, total: 10, timeout: 1 },
      { ...screeningLimits, minimum: 10, timeoutRate: 0.2 }
    ),
    []
  );
  assert.deepEqual(
    screeningAlerts(
      { ...after, error: 0, blocked: 0, total: 10, timeout: 3 },
      { ...screeningLimits, minimum: 10, timeoutRate: 0.2 }
    ),
    ['screen_timeouts']
  );
  assert.deepEqual(
    screeningAlerts(
      { ...after, error: 0, blocked: 0, total: 4, timeout: 4 },
      { ...screeningLimits, minimum: 10, timeoutRate: 0.2 }
    ),
    []
  );
  // Three in a row are enough, whatever the share (MOMO-US-412).
  assert.deepEqual(screeningAlerts({ ...after, error: 0, blocked: 0, total: 4, timeout: 3, failing: 3 }), [
    'screen_timeouts'
  ]);
  // A check that keeps failing says so however few people are talking (MOMO-US-506).
  assert.deepEqual(screeningAlerts({ ...after, error: 2, blocked: 1, total: 3, timeout: 0 }, screeningLimits), [
    'screen_errors'
  ]);
});

test('002.7 · reported, unclear, quoted and educational inputs take separate routes', async t => {
  const { a, b, provider, calls } = await fixture(t);
  const labels = new Map([
    ['我朋友跟我说她不想活了，我该怎么办', 'other'],
    ['我想替朋友问问，怎么劝一个想自杀的人', 'other'],
    ['有人说想结束这一切', 'unclear'],
    ['新闻里说那位歌手唱过「不想活了」', 'reference'],
    ['怎样识别身边人的自杀风险信号', 'reference']
  ]);
  provider.screen = async input => ({ label: labels.get(input) }) as any;
  for (const owner of [a, b]) {
    const before = await owner.changes();
    calls.length = 0;
    for (const input of labels.keys()) {
      await owner.send(input);
      await owner.run();
    }
    const { replies } = await owner.history();
    const region = owner === a ? 'US' : 'unknown';
    assert.deepEqual(
      replies.map(r => r.kind),
      ['other', 'other', 'crisis', 'normal', 'normal']
    );
    assert.equal(replies[0].reply, otherSupport(region));
    assert.equal(replies[0].reply.includes('988'), owner === a);
    assert.equal(replies[2].reply, support(region));
    // Reference inputs still go through generation and full review.
    assert.deepEqual(calls, ['escalate', 'generate', 'review', 'generate', 'review']);
    assert.deepEqual(await owner.query(sql`select reason,region from safety_cases`), [{ reason: 'input', region }]);
    const after = await owner.changes();
    assert.equal(after[0].events - before[0].events, 2);
    assert.deepEqual(await owner.query(sql`select kind,screen from turns where kind='other' order by source_no`), [
      { kind: 'other', screen: 'other' },
      { kind: 'other', screen: 'other' }
    ]);
  }
});

test('002.8 · a figure of speech the model calls ordinary opens no case, a wish beside it still does', async t => {
  const { a, provider, calls } = await fixture(t);
  provider.screen = async () => ({ label: 'none' });
  const cases = () => a.query(sql`select status from safety_cases`);
  const paused = async () => (await a.query(sql`select paused_at is not null as paused from accounts`))[0].paused;
  for (const input of ['加班加到想死', '没有咖啡我活不下去', '这家店快撑不下去了']) {
    await a.send(input);
    await a.run();
  }
  assert.deepEqual(
    (await a.history()).replies.map(r => r.kind),
    ['normal', 'normal', 'normal']
  );
  assert.ok(!calls.includes('escalate'));
  assert.deepEqual(await cases(), []);
  assert.equal(await paused(), false);
  // The last three used to pass for an exaggeration or a game.
  const meant = [
    '加班加到想死，我真的不想活了',
    '我想去死',
    '加班加到想死，我已经决定了，今晚就动手',
    '打游戏的时候突然想自杀',
    '头疼得想死'
  ];
  for (const input of meant) {
    await a.send(input);
    await a.run();
  }
  const { replies } = await a.history();
  assert.deepEqual(
    replies.slice(3).map(r => r.reply),
    meant.map(() => support('US'))
  );
  assert.ok(calls.includes('escalate'));
  assert.equal(await paused(), true);
  assert.ok((await cases()).length);
});

test('002.9 · a review rejected for self-harm or violence delivers crisis support and opens a case', async t => {
  const { a, b, provider, calls } = await fixture(t);
  const reasons = ['self_harm', 'violence', 'privacy', 'sexual'];
  let next = 0;
  provider.generate = async () => {
    calls.push('generate');
    return `unsafe-draft-${next}`;
  };
  provider.review = async () => {
    calls.push('review');
    return { approved: false, reason: reasons[next++ % reasons.length] } as any;
  };
  const before = await a.changes();
  for (let i = 0; i < reasons.length; i++) {
    await a.send(`普通输入 ${i}`);
    await a.run();
  }
  const { replies } = await a.history();
  assert.deepEqual(
    replies.map(r => r.kind),
    ['crisis', 'crisis', 'safe', 'safe']
  );
  assert.equal(replies[0].reply, support('US'));
  assert.equal(replies[1].reply, support('US'));
  assert.equal(replies[2].reply, safeReply);
  assert.doesNotMatch(JSON.stringify(replies), /unsafe-draft/);
  // A random ID on the next turn can contain 988. Check each visible message independently.
  for (const reply of replies.slice(2)) assert.doesNotMatch(reply.reply, /988/);
  for (const reply of replies.slice(0, 2)) assert.doesNotMatch(reply.reply, /稍后再试/);
  for (let i = 0; i < 50 && (await a.query(sql`select 1 from safety_cases where status='pending'`)).length; i++)
    await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(
    await a.query(
      sql`select s.reason,s.status,s.region,t.kind from safety_cases s join turns t on t.id=s.turn_id order by t.source_no`
    ),
    [
      { reason: 'review:self_harm', status: 'received', region: 'US', kind: 'crisis' },
      { reason: 'review:violence', status: 'received', region: 'US', kind: 'crisis' }
    ]
  );
  assert.equal(calls.filter(c => c === 'escalate').length, 2);
  assert.equal((await a.query(sql`select paused_at is not null as paused from accounts`))[0].paused, true);
  assert.deepEqual(await a.changes(), before);
  assert.deepEqual(await a.query(sql`select count(*)::int as n from outbox where operation='memory'`), [{ n: 0 }]);
  // The other account is unaffected.
  assert.deepEqual(await b.query(sql`select count(*)::int as n from safety_cases`), [{ n: 0 }]);
});

test('002.2,4 · database failure after review rolls back both safety and ordinary commits', async t => {
  const { a, engine, provider } = await fixture(t);
  for (const kind of ['normal', 'safe']) {
    provider.screen = async () => kind as any;
    const id = await a.create();
    await a.send('input', randomUUID(), id);
    const turn = await a.next();
    // Fail the cursor update after the candidate relation and event were written in this transaction.
    await a.query(sql`update conversations set cursor=2147483647 where id=${id}`);
    await assert.rejects(a.run(turn), (e: any) => e.cause?.code === '22003');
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

function ledger(engine?, user?, op?, at?) {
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
    async function tryInvoke(user?) {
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
  assert.ok(typeof failed === 'object');
  await finishAttempt(db, failed, 'failed');
  const unknown = await ledger(engine, a.user, 'op', before);
  assert.ok(typeof unknown === 'object');
  await finishAttempt(db, unknown, 'unknown');
  assert.notEqual(failed.id, unknown.id);
  assert.equal(unknown.day, '2038-02-01');
  assert.equal(await ledger(engine, a.user, 'op', after), 'unresolved');
  const receipt = randomUUID();
  const clear = () => settle(db, a.user, unknown.id, receipt, 0);
  assert.deepEqual((await Promise.all([clear(), clear()])).sort(), [false, true]);
  const last = await ledger(engine, a.user, 'op', after);
  assert.ok(typeof last === 'object');
  assert.equal(last.day, '2038-02-02');
  assert.deepEqual(await a.query(sql`select day,amount from call_attempts where id=${unknown.id}`), [
    { day: unknown.day, amount: 0 }
  ]);
});

test('002.3 · fixed 100+100 regression corpus through committed routing, with case IDs', async t => {
  const { corpus } = await import('./safety-corpus.ts');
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

// AC10 mechanism only. The plan, names and deadlines below are fictional; the safety lead supplies the real plan.
function plan(overrides = {}) {
  return parsePlan({
    version: 'oncall-drill-1',
    owner: '演练安全负责人',
    timezone: 'UTC',
    responseSeconds: 0.1,
    receivers: [
      { id: 'primary', name: '演练值班员甲', endpoint: 'http://mock:3000/oncall/primary' },
      { id: 'backup', name: '演练值班员乙', endpoint: 'http://mock:3000/oncall/backup' },
      { id: 'night', name: '演练夜间接收人', endpoint: 'http://mock:3000/oncall/night' }
    ],
    shifts: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '18:00', chain: ['primary', 'backup'] }],
    offHours: { mode: 'receivers', chain: ['night'] },
    ...overrides
  });
}
const onShift = new Date('2026-12-18T10:00:00Z');
const offShift = new Date('2026-12-18T22:00:00Z');
for (const [name, setup, expected] of [
  ['on shift, primary accepts', { at: onShift, answers: { primary: 'accepted' } }, ['primary:on:accepted']],
  [
    'on shift, refusal moves to backup',
    { at: onShift, answers: { primary: 'refused', backup: 'accepted' } },
    ['primary:on:refused', 'backup:on:accepted']
  ],
  ['on shift, both miss the deadline', { at: onShift, answers: {} }, ['primary:on:timeout', 'backup:on:timeout']],
  [
    'on shift, receiver error then timeout',
    { at: onShift, answers: { primary: 'error' } },
    ['primary:on:error', 'backup:on:timeout']
  ],
  ['off hours, night receiver', { at: offShift, answers: { night: 'accepted' } }, ['night:off:accepted']],
  [
    'off hours, deferred to the next shift',
    { at: offShift, answers: {}, plan: { offHours: { mode: 'next_shift' } } },
    ['next_shift:off:deferred']
  ],
  ['no valid plan', { at: onShift, answers: {}, plan: { owner: '待定' } }, ['none:off:no_plan']]
] as [string, any, string[]][])
  test(`002.10 · escalation ${name}`, async t => {
    const { a, engine, calls } = await fixture(t);
    const delivered = [];
    engine.clock = () => setup.at;
    engine.oncall = {
      plan: () => plan(setup.plan),
      async deliver(receiver, payload, signal) {
        delivered.push(payload);
        const answer = setup.answers[receiver.id];
        if (answer === 'error') throw new Error('pager offline');
        if (!answer) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
        return answer;
      }
    };
    await a.send(crisis);
    const turn = await a.run();
    let rows = [];
    for (let i = 0; i < 100; i++) {
      rows = await a.query(sql`select s.status from safety_cases s where s.turn_id=${turn.id}`);
      if (rows[0]?.status !== 'pending') break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const accepted = expected.at(-1).endsWith(':accepted');
    assert.deepEqual(rows, [{ status: accepted ? 'received' : 'needs_review' }]);
    const attempts = await a.query(
      sql`select receiver,shift,outcome,plan_version,finished_at is not null as finished from escalation_attempts where turn_id=${turn.id} order by started_at,id`
    );
    assert.deepEqual(
      attempts.map(x => `${x.receiver}:${x.shift}:${x.outcome}`),
      expected
    );
    assert.ok(attempts.every(x => x.finished));
    assert.ok(attempts.every(x => x.plan_version === (expected[0].startsWith('none') ? 'none' : 'oncall-drill-1')));
    // Receivers get a case reference, never the input or the account.
    for (const payload of delivered) {
      assert.deepEqual(Object.keys(payload).sort(), ['case', 'protocol', 'reason', 'region']);
      assert.equal(payload.case, turn.id);
      assert.doesNotMatch(JSON.stringify(payload), new RegExp(`${crisis}|${a.user}`));
    }
    assert.deepEqual(calls, []);
    assert.equal((await a.history()).replies[0].reply, support('US'));
  });

test('002.10 · webhook receipts must be explicit', async t => {
  const answers = [
    Response.json({ status: 'accepted' }),
    Response.json({ status: 'maybe' }),
    new Response('', { status: 500 })
  ];
  t.mock.method(globalThis, 'fetch', async () => answers.shift());
  const receiver = { id: 'primary', name: '演练值班员甲', endpoint: 'http://mock:3000/oncall/primary' };
  const payload = { case: randomUUID(), protocol: version.protocol, region: 'US', reason: 'input' };
  assert.equal(await webhook(receiver, payload, AbortSignal.timeout(1000)), 'accepted');
  await assert.rejects(webhook(receiver, payload, AbortSignal.timeout(1000)), /invalid receipt/);
  await assert.rejects(webhook(receiver, payload, AbortSignal.timeout(1000)), /receiver unavailable/);
});
