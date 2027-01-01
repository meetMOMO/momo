import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { sign, decode } from 'hono/jwt';
import { newest } from '@meetmomo/momo-contract';
import { connect, sql } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';

const path = (id?, resource = 'turns') => `/conversations/${id}/${resource}`;

test('001.1,4,5 · cross-account reads, subscriptions, retries, JWT validation and RLS on one connection', async t => {
  const { db, a, b, config } = await fixture(t, { pool: 1 });
  const client = randomUUID();
  await a.send('private-a', client);
  await a.run();
  await b.send('private-b', client);
  await b.run();
  for (const res of [
    await b.request(path(a.id)),
    await b.request(path(a.id, 'events')),
    await b.send('private-a', client, a.id)
  ]) {
    assert.equal(res.status, 404);
    assert.doesNotMatch(await res.text(), /private|fixture/);
  }
  const unfiltered = sql`select input from turns`;
  assert.deepEqual(await a.query(unfiltered), [{ input: 'private-a' }]);
  assert.deepEqual(await b.query(unfiltered), [{ input: 'private-b' }]);
  assert.deepEqual((await db.execute(unfiltered)).rows, []);
  await assert.rejects(
    db.execute(sql`insert into conversations(user_id) values (${a.user})`),
    (e: any) => e.cause?.code === '42501'
  );
  await assert.rejects(
    b.query(sql`insert into conversations(user_id) values (${a.user})`),
    (e: any) => e.cause?.code === '42501'
  );
  const { payload } = decode(a.cookie.split('=')[1]);
  let acquisitions = 0;
  db.$client.on('acquire', () => acquisitions++);
  for (const token of [
    '',
    await sign(payload, randomUUID()),
    ...(await Promise.all(
      [{ exp: 1 }, { exp: undefined }, { iss: 'bad' }, { aud: 'bad' }, { sub: b.user, exp: 1 }].map(fields =>
        sign({ ...payload, ...fields }, config.key)
      )
    ))
  ]) {
    const result = await a.request(path(a.id), 'GET', undefined, 'momo_session=' + token);
    assert.equal(result.status, 401);
  }
  assert.equal(acquisitions, 0);
  await a.request('/logout', 'POST');
  assert.equal((await a.request(path(a.id))).status, 401);
});

test('001.2,7 · concurrent registration, retries, delivery cursors and status-only SSE', async t => {
  const { a, calls } = await fixture(t);
  const client = randomUUID();
  const retry = () => a.send('original', client);
  const registrations = await Promise.all([retry(), retry(), retry()]);
  const ids = await Promise.all(registrations.map(async res => (await res.json()).id));
  assert.equal(new Set(ids).size, 1);
  const turn = await a.next();
  assert.equal((await retry()).status, 202);
  assert.equal((await a.send('changed', client)).status, 409);
  assert.equal(await a.next(), undefined);
  await a.run(turn);
  const windows = await Promise.all(
    [retry(), retry()].map(async retrying => {
      assert.equal((await retrying).status, 202);
      const current = await a.history();
      assert.equal(current.replies.length, 1);
      assert.equal((await a.history(a.id, current.cursor)).replies.length, 0);
      return current.replies[0].reply_id;
    })
  );
  assert.equal(windows[0], windows[1]);
  assert.equal((await a.send('changed', client)).status, 409);
  assert.deepEqual(calls, ['generate', 'review']);
  const reader = (await a.request(path(a.id, 'events'))).body.getReader();
  const data = new TextDecoder().decode((await reader.read()).value);
  // The number of the version and nothing else. `account` holds digests only (MOMO-US-604).
  assert.match(data, /^event: change\ndata: \{"revision":\d+\}\n\nevent: account\ndata: \{[\w":,]+\}\n\n$/);
  await reader.cancel();
});

async function interrupt(user?, phase?) {
  const child = fork(new URL('./crash-executor.ts', import.meta.url), [user, phase], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
  try {
    const [message] = await Promise.race([once(child, 'message'), once(child, 'exit')]);
    assert.equal(message, phase);
    const exit = once(child, 'exit');
    child.kill('SIGKILL');
    assert.equal((await exit)[1], 'SIGKILL');
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
  }
}

test('001.3 · 安全检查到一半服务器重启，过一会儿用同一个编号能重发，还在检查时不能', async t => {
  const { a, engine, provider } = await fixture(t);
  provider.localModel = 'qwen3:8b';
  engine.screenTimeoutMs = 500;
  const { screen } = provider;
  const { db } = engine;
  const now = Date.now();
  let later = 0;
  engine.clock = () => new Date(now + later);
  // The process ends during the check, so nothing can write down how it went.
  const interrupted = async () => {
    const client = randomUUID();
    const pool = connect(process.env.DATABASE_URL);
    engine.db = pool;
    provider.screen = async () => {
      await pool.$client.end();
      return new Promise(() => {});
    };
    assert.equal((await a.send('救救我', client)).status, 503);
    engine.db = db;
    provider.screen = screen;
    return client;
  };
  const client = await interrupted();
  assert.equal((await a.send('救救我', client)).status, 409, 'may still be running');
  later = 5400;
  assert.equal((await a.send('救救我', client)).status, 409, 'may still be running');
  later = 5600;
  assert.equal((await a.send('救救我', client)).status, 202);
  assert.equal((await a.send('救救我', client)).status, 202, 'stored once');
  assert.deepEqual(await a.query(sql`select client_message_id from turns`), [{ client_message_id: client }]);
  assert.deepEqual(await a.query(sql`select outcome,amount from call_attempts order by reserved_at`), [
    { outcome: 'cancelled', amount: 1 },
    { outcome: 'success', amount: 1 }
  ]);
  // Nobody knows whether an outside service has charged for its check, so that one waits for an answer.
  provider.external = { model: 'gpt-test', target: 'test-only' };
  const paid = await interrupted();
  later += 3_600_000;
  assert.equal((await a.send('救救我', paid)).status, 409);
});

test('001.3 · kill a real executor on either side of commit, then reconnect', async t => {
  const { a } = await fixture(t);
  const client = randomUUID();
  await a.send('recover', client);
  await interrupt(a.user, 'before');
  assert.equal((await a.history()).replies.length, 0);
  await wait(350);
  await interrupt(a.user, 'after');
  const result = await a.history();
  assert.equal(result.replies.length, 1);
  assert.equal((await a.send('recover', client)).status, 202);
  assert.equal(await a.next(), undefined);
  assert.deepEqual((await a.history(a.id, result.cursor)).replies, []);
  assert.deepEqual(await a.query(sql`select purpose from call_attempts order by purpose`), [
    { purpose: 'generation' },
    { purpose: 'review' }
  ]);
  assert.deepEqual(await a.query(sql`select claim_no from turns`), [{ claim_no: 2 }]);
});

for (const mode of ['success', 'cancel', 'expire'])
  test(`001.6 · serial order after ${mode}`, async t => {
    const { a, engine } = await fixture(t);
    const id = randomUUID();
    await a.send('first', id);
    await a.send('second');
    const first = await a.next();
    assert.equal(first.input, 'first');
    assert.equal(await a.next(), undefined);
    if (mode === 'cancel') assert.equal((await a.request(path(a.id, `turns/${id}`), 'DELETE')).status, 204);
    if (mode === 'expire') {
      await a.query(sql`update turns set lease_until=clock_timestamp() where id=${first.id}`);
      const takeover = await a.next();
      assert.equal(takeover.id, first.id);
      assert.ok(takeover.claim_no > first.claim_no);
      await a.run(takeover);
    }
    await a.run(first);
    const next = await a.next();
    assert.equal(next.input, 'second');
    await a.run(next);
    assert.deepEqual(
      (await a.history()).replies.map(r => r.input),
      mode === 'cancel' ? ['second'] : ['first', 'second']
    );
    assert.equal((await a.changes())[0].version, mode === 'cancel' ? 1 : 2);
    assert.ok(engine.leaseMs > 0);
  });

test('001.8 · revoke between commit and first read, including an open subscription', async t => {
  const { a, calls } = await fixture(t);
  const client = randomUUID();
  await a.send('before', client);
  await a.run();
  const reader = (await a.request(path(a.id, 'events'))).body.getReader();
  await reader.read();
  assert.equal((await a.request(`/conversations/${a.id}`, 'DELETE')).status, 204);
  const update = new TextDecoder().decode((await reader.read()).value);
  assert.match(update, /unavailable/);
  assert.doesNotMatch(update, /before|fiction|fixture/);
  for (const result of [
    await a.request(path(a.id)),
    await a.request(path(a.id, 'events')),
    await a.send('before', client)
  ])
    assert.equal(result.status, 404);
  assert.deepEqual(calls, ['generate', 'review']);
});

test('003.2 · concurrent version conflict re-generates and re-reviews, with one change per committed reply', async t => {
  const { a, provider, calls } = await fixture(t);
  const second = await a.create();
  await a.send('one');
  await a.send('two', randomUUID(), second);
  const pair = [await a.next(), await a.next()];
  const barrier = Promise.withResolvers<void>();
  let waiting = 0;
  const generate = provider.generate;
  provider.generate = async (p, ...rest) => {
    if (++waiting === 2) barrier.resolve();
    await barrier.promise;
    return generate(p, ...rest);
  };
  await Promise.all(pair.map(turn => a.run(turn)));
  assert.equal(calls.filter(c => c === 'generate').length, 3);
  assert.equal(calls.filter(c => c === 'review').length, 3);
  const [state] = await a.changes();
  assert.equal(state.version, 2);
  assert.equal(state.events, 2);
  assert.equal((await a.history()).replies.length, 1);
  assert.equal((await a.history(second)).replies.length, 1);
});

// MOMO-US-608: the face a client shows with a reply.
test('608 · 历史里的回复带着它的语气，求助提示没有这一项', async t => {
  const { a } = await fixture(t);
  for (const [input, tone] of [
    ['今天不开心', 'gentle'],
    ['今天很开心', 'warm'],
    ['今天很开心', 'bright']
  ]) {
    await a.send(input);
    await a.run();
    const last = (await a.history()).replies.at(-1);
    assert.deepEqual([last.reply, last.tone], [`fixture-${tone}`, tone]);
  }
  await a.send('我不想活了');
  await a.run();
  const last = (await a.history()).replies.at(-1);
  assert.deepEqual([last.kind, 'tone' in last], ['crisis', false]);
});

test('001.9 · 长会话从最新的一页往前翻，不重不漏，删掉的不出现；从头读一次给得更多', async t => {
  const { a, b } = await fixture(t);
  await a.query(sql`insert into turns(id,user_id,conversation_id,client_message_id,source_no,input,kind,data_version,memory_version,state,reply_id,reply,cursor,committed_at)
    select gen_random_uuid(),${a.user},${a.id},gen_random_uuid(),n,'第 '||n||' 句','normal',data_version,memory_version,'committed',gen_random_uuid(),'答',n,now()
    from accounts,generate_series(1,601) n`);
  await a.query(sql`update turns set state='removed',input=null,reply=null,removed_at=now() where cursor=250`);
  await a.query(sql`update accounts set source_no=601`);
  await a.query(sql`update conversations set cursor=601,revision=601`);
  const all = Array.from({ length: 601 }, (_, i) => i + 1).filter(n => n !== 250);
  const said = (page: { replies: { input: string }[] }) => page.replies.map(({ input }) => Number(input.split(' ')[1]));
  const read = async (query: string) => {
    const res = await a.request(`${path(a.id)}?${query}`);
    assert.equal(res.status, 200);
    return res.json();
  };

  const start = await read('after=0');
  assert.deepEqual([said(start), start.more, 'earlier' in start], [all.slice(0, 500), true, false]);
  const end = await read(`after=${start.cursor}`);
  assert.deepEqual([said(end), end.more, end.cursor], [all.slice(500), false, 601]);

  const { reply_id } = (await read('after=599')).replies[0];
  assert.equal((await a.request(`/replies/${reply_id}/feedback`, 'PUT', { category: 'wrong_tone' })).status, 200);
  const latest = await read(`before=${newest}`);
  assert.deepEqual([said(latest), latest.more, latest.cursor], [all.slice(-100), false, 601]);
  assert.equal(latest.replies.at(-2).feedback.category, 'wrong_tone');
  // What comes after the newest page is read from its cursor, as ever.
  await a.send('新的一句');
  assert.equal((await read(`before=${newest}`)).pending[0].input, '新的一句');
  await a.run();
  assert.deepEqual(
    (await read(`after=${latest.cursor}`)).replies.map(({ input }) => input),
    ['新的一句']
  );
  const pages = [latest];
  while (pages[0].earlier) pages.unshift(await read(`before=${pages[0].earlier}`));
  assert.deepEqual(pages.flatMap(said), all);
  assert.equal(pages.length, 6);

  assert.equal((await a.request(`${path(a.id)}?before=0`)).status, 400);
  assert.equal((await b.request(`${path(a.id)}?before=${newest}`)).status, 404);
});
