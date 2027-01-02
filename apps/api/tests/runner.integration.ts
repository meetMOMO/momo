import assert from 'node:assert/strict';
import test from 'node:test';
import { faultNotice, messages, support } from '@meetmomo/momo-core';
import { connect, readyTurnUsers, sql } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { fixture } from './fixture.ts';

// Other test files run against the same database at the same time and may leave pending turns behind.
// This file's turns are backdated so they sort first, and assertions only look at this file's accounts.
async function ready(db?, ...users) {
  const found = await readyTurnUsers(db, 200);
  return users.filter(user => found.some(row => row.user_id === user));
}
const backdate = (actor?, day?) =>
  actor.query(sql`update turns set received_at=${`2000-01-0${day}T00:00:00Z`}::timestamptz where state<>'committed'`);

test('readyTurnUsers lists an account only while it has a claimable turn', async t => {
  const { db, a, b } = await fixture(t);
  assert.deepEqual(await ready(db, a.user, b.user), []);

  assert.equal((await a.send('排队中')).status, 202);
  await backdate(a, 1);
  assert.deepEqual(await ready(db, a.user, b.user), [a.user]);

  // A held lease belongs to its runner. Nobody else is woken for it.
  const turn = await a.next();
  assert.ok(turn);
  assert.deepEqual(await ready(db, a.user), []);

  // An expired lease is claimable again, for example after a crash or restart.
  await a.query(sql`update turns set lease_until=clock_timestamp()-interval '1 second' where id=${turn.id}`);
  assert.deepEqual(await ready(db, a.user), [a.user]);

  // A removed conversation never wakes a runner.
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  assert.deepEqual(await ready(db, a.user), []);
});

test('readyTurnUsers skips a turn waiting behind a paused one and returns no content', async t => {
  const { db, a } = await fixture(t);
  assert.equal((await a.send('第一条')).status, 202);
  const first = await a.next();
  await a.query(sql`update turns set state='paused',lease_until=null where id=${first.id}`);
  assert.equal((await a.send('第二条')).status, 202);
  await backdate(a, 2);
  // The second turn keeps conversation order behind the paused one, so there is nothing to claim yet.
  assert.deepEqual(await ready(db, a.user), []);
  assert.equal(await a.next(), undefined);

  const [row] = (await db.execute(sql`select * from waiting_turn_users(1)`)).rows;
  assert.deepEqual(row === undefined ? [] : Object.keys(row), row === undefined ? [] : ['user_id', 'urgent']);
});

// What a restart or a runner that is too slow leaves behind: the message is there to be claimed again.
const runOut = (actor?, turn?) =>
  actor.query(sql`update turns set lease_until=clock_timestamp()-interval '1 second' where id=${turn.id}`);
const failures = async (actor?, turn?) =>
  (await actor.query(sql`select failures,state from turns where id=${turn.id}`))[0];

test('412.9 · 一条消息每次都意外出错：第三次以后明说没能回复，后面那条照常回答；重启和租约到期不算次数', async t => {
  const { a, engine } = await fixture(t);
  const broken = '这一句每次都出错';
  await a.send(broken);
  await a.send('后面的这一句');
  let slow = false;
  engine.skills = {
    answer: async (_, input) => {
      if (slow) await runOut(a, turn);
      if (input === broken) throw Object.assign(new Error(input), { code: 'BROKEN' });
    }
  } as any;
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));

  let turn = await a.next();
  for (let i = 0; i < 4; i++) {
    await runOut(a, turn);
    turn = await a.next();
  }
  assert.equal(turn!.claim_no, 5);
  assert.deepEqual(await failures(a, turn), { failures: 0, state: 'processing' });
  for (const tried of [1, 2]) {
    await assert.rejects(a.run(turn), { code: 'BROKEN' });
    assert.deepEqual(await failures(a, turn), { failures: tried, state: 'processing' });
    // Nobody else gets a turn until this one is over.
    assert.equal(await a.next(), undefined);
    await runOut(a, turn);
    turn = await a.next();
    assert.equal(turn!.input, broken);
  }
  // It took longer than it may. That is not the message's fault either.
  slow = true;
  await assert.rejects(a.run(turn), { code: 'BROKEN' });
  slow = false;
  assert.equal((await failures(a, turn)).failures, 2);
  await a.run();
  await a.run();
  const { replies, pending } = await a.history();
  assert.deepEqual(
    replies.map(({ input, reply, kind }) => [input, reply, kind]),
    [
      [broken, messages['zh-CN'].unavailable, 'safe'],
      ['后面的这一句', 'fixture-warm', 'normal']
    ]
  );
  assert.deepEqual(pending, []);
  const given = lines.filter(line => line.includes('turn_given_up'));
  assert.equal(given.length, 1);
  assert.match(given[0]!, /Error:BROKEN/);
  assert.ok(!lines.join().includes(broken));
});

test('412.9 · 数据库太慢、断开或连不上不算消息的错：试多少次都不结束，数据库好了照常回答', async t => {
  const { a, db, engine } = await fixture(t);
  const nowhere = connect('postgres://nobody:nothing@127.0.0.1:1/none', 1);
  const narrow = connect(process.env.DATABASE_URL, 1);
  t.after(() => Promise.all([nowhere.$client.end(), narrow.$client.end()]));
  // Real ones, as the driver reports them.
  const troubles: [RegExp, () => Promise<unknown>][] = [
    [
      /57014/,
      () =>
        db.transaction(async tx => {
          await tx.execute(sql`set local statement_timeout=20`);
          await tx.execute(sql`select pg_sleep(1)`);
        })
    ],
    [/57P01/, () => db.execute(sql`select pg_terminate_backend(pg_backend_pid())`)],
    [/ECONNREFUSED/, () => nowhere.execute(sql`select 1`)],
    [/timeout exceeded when trying to connect/, () => narrow.transaction(() => narrow.execute(sql`select 1`))]
  ];
  await a.send('数据库不好的时候来的');
  let trouble: (() => Promise<unknown>) | undefined;
  engine.skills = { answer: async () => void (await trouble?.()) } as any;
  let turn = await a.next();
  for (const [shape, work] of troubles) {
    trouble = work;
    await assert.rejects(a.run(turn), (error: any) => {
      const cause = error.cause ?? error;
      assert.match(`${cause.code} ${cause.message}`, shape);
      return true;
    });
    const [row] = await a.query(sql`select failures,state,failed_at is not null as noted from turns`);
    assert.deepEqual(row, { failures: 0, state: 'processing', noted: true }, String(shape));
    await runOut(a, turn);
    turn = await a.next();
  }
  trouble = undefined;
  await a.run(turn);
  assert.equal((await a.history()).replies[0].kind, 'normal');
});

// A model that is paid for each request, as on a server. Nothing is asked of it twice.
async function paid({ a, engine, provider }: Awaited<ReturnType<typeof fixture>>, words: string) {
  // Accepted as on a developer's machine, which asks for no consent first.
  delete provider.external;
  engine.hosted = false;
  assert.equal((await a.send(words)).status, 202);
  await a.query(sql`update turns set external_target='recipient-one' where state='queued'`);
  Object.assign(provider, { external: { model: 'gpt-test', target: 'recipient-one', service: 'aliyun' } });
  engine.hosted = true;
  return a.next();
}
const cases = async (actor?) =>
  actor.query(sql`select s.reason,s.region,t.kind from safety_cases s join turns t on t.id=s.turn_id`);
const danger = async () => ({ approved: false, reason: 'self_harm' }) as any;

test('412.9 · 付费的模型答过以后才出错：不再问一次，第二次就明说没能回复，也记下来让值班群知道', async t => {
  const made = await fixture(t);
  const { a, engine, provider, calls } = made;
  let turn = await paid(made, '今天还行');
  const admit = engine.admit;
  provider.review = async () => {
    engine.admit = () => {
      throw new Error('not stored');
    };
    return true;
  };
  await assert.rejects(a.run(turn), /not stored/);
  engine.admit = admit;
  await runOut(a, turn);
  await a.run();
  const [reply] = (await a.history()).replies;
  // What the review said is known to nobody any more, so this one also names where to find help.
  assert.deepEqual([reply.kind, reply.reply], ['fault', faultNotice('US')]);
  const noted = async () => a.query(sql`select failures,failed_at is not null as noted from turns order by source_no`);
  assert.deepEqual(await noted(), [{ failures: 1, noted: true }]);
  // One that goes wrong before the service is asked ends at once, and no service is to blame.
  const count = calls.length;
  turn = await paid(made, '还没问模型就出错了');
  engine.beforeDispatch = async () => {
    throw new Error('broken');
  };
  await a.run(turn);
  assert.equal((await a.history()).replies[1].reply, messages['zh-CN'].unavailable);
  assert.equal((await noted())[1].noted, true);
  assert.equal(calls.length, count);
});

test('412.9、002.9 · 审核时发现有危险：求助信息存不下来马上再试，付费的模型也一样，不会变成「没能回复」', async t => {
  const made = await fixture(t);
  const { a, b, engine, provider, calls } = made;
  // The person who says so, and one where the review of the draft finds it.
  await b.send('我不想活了');
  const turn = await paid(made, '今天很难');
  const admit = engine.admit;
  const broken = (times: number) => {
    engine.admit = user => {
      if (times-- > 0) throw new Error('not stored');
      engine.admit = admit;
      return admit(user);
    };
  };
  provider.review = async () => {
    broken(2);
    return danger();
  };
  const lines: string[] = [];
  t.after(captureLog((_, line) => lines.push(line)));
  await a.run(turn);
  assert.deepEqual(await cases(a), [{ reason: 'review:self_harm', region: 'US', kind: 'crisis' }]);
  const asked = await b.next();
  broken(2);
  await b.run(asked);
  for (const [who, region] of [
    [a, 'US'],
    [b, 'unknown']
  ] as const) {
    const [reply] = (await who.history()).replies;
    assert.deepEqual([reply.kind, reply.reply], ['crisis', support(region)]);
    assert.deepEqual(await who.query(sql`select claim_no,failures from turns`), [{ claim_no: 1, failures: 0 }]);
  }
  assert.deepEqual(
    calls.filter(call => call === 'generate'),
    ['generate']
  );
  // Once for each, however often it is tried.
  assert.equal(lines.filter(line => line.includes('help_not_stored')).length, 2);
});

test('412.9、002.9 · 审核发现有危险以后服务停了，或者租约到期了：接手的人给的是求助信息，个案只有一条', async t => {
  for (const stage of ['recorded', 'expired'] as const) {
    const made = await fixture(t);
    const { a, engine, provider, calls } = made;
    engine.leaseMs = 2000;
    const turn = await paid(made, '今天很难');
    const full = (cursor: number) => a.query(sql`update conversations set cursor=${cursor} where id=${a.id}`);
    provider.review = async () => {
      // The case can be stored and the reply cannot, or nobody waits for this try any more.
      await (stage === 'recorded' ? full(2147483647) : runOut(a, turn));
      return danger();
    };
    await a.run(turn).catch(error => assert.equal(error.cause?.code, '22003'));
    assert.deepEqual(await cases(a), [{ reason: 'review:self_harm', region: 'US', kind: 'crisis' }], stage);
    assert.deepEqual((await a.history()).replies, []);
    if (stage === 'recorded') await full(0);
    await runOut(a, turn);
    await a.run();
    const [reply] = (await a.history()).replies;
    assert.deepEqual([reply.kind, reply.reply], ['crisis', support('US')], stage);
    assert.equal((await cases(a)).length, 1);
    assert.equal(calls.filter(call => call === 'generate').length, 1);
  }
});
