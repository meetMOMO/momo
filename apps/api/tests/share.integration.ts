import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect, readyTurnUsers, sql } from '@meetmomo/momo-database';
import { chatRoutes } from '../dist/chat/routes.js';
import { startRunner } from '../dist/chat/engine.js';
import { fixture } from './fixture.ts';

// What one account does must not keep the others waiting (MOMO-US-001). As many connections as the server has.
const pool = 10;
const within = async <T>(work: Promise<T>, ms: number) => {
  const late = Symbol();
  const timer = Promise.withResolvers<typeof late>();
  const waiting = setTimeout(() => timer.resolve(late), ms);
  const first = await Promise.race([work, timer.promise]);
  clearTimeout(waiting);
  assert.notEqual(first, late, `no answer within ${ms} ms`);
  return first as T;
};

// With four places the one account has them all.
for (const [slots, input, kind] of [
  [24, '今天下雨了', 'normal'],
  [4, '今天不想活了', 'crisis']
] as const)
  test(`001.19 · 一个账号同时写很多，${kind === 'crisis' ? '位置全满，别人的求助也不等' : '别人的消息照样马上有回复'}`, async t => {
    const { a, b, engine, config, provider } = await fixture(t, { pool });
    const free = Promise.withResolvers<void>();
    let writing = 0;
    provider.generate = async prompt => {
      if (!JSON.stringify(prompt).includes('写个长的')) return '好的。';
      writing++;
      await free.promise;
      return '写好了。';
    };
    // Nobody looks who waits, so the route itself has to say what is urgent. The fixture wakes nobody.
    const runner = startRunner(engine, { slots, pollMs: 60_000 });
    const app = chatRoutes(engine, config, runner.wake);
    const say = async (who: typeof a, conversation: string, input: string) => {
      const answer = await app.request(`/conversations/${conversation}/turns`, {
        method: 'POST',
        headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json', cookie: who.cookie },
        body: JSON.stringify({ client_message_id: randomUUID(), input })
      });
      assert.equal(answer.status, 202);
    };
    try {
      const many = [a.id];
      while (many.length < 30) many.push(await a.create());
      await Promise.all(many.map(conversation => say(a, conversation, '写个长的')));
      for (let i = 0; writing < 4 && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
      await say(b, b.id, input);
      for (let i = 0; i < 60; i++) {
        if ((await b.history()).replies.at(-1)?.kind === kind) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.equal((await b.history()).replies.at(-1)?.kind, kind);
      assert.equal(writing, 4);
    } finally {
      free.resolve();
      await runner.stop();
    }
  });

test('001.19 · 一个账号开着很多页面，又发来很多请求，都在等它自己的锁，别的账号照样马上能用', async t => {
  const { a, b, db } = await fixture(t, { pool });
  let [used, most] = [0, 0];
  const pages = [];
  for (let i = 0; i < 20; i++) pages.push(await a.request(`/conversations/${a.id}/events`));
  t.after(() => Promise.all(pages.map(page => page.body?.cancel().catch(() => {}))));
  const other = connect(process.env.DATABASE_URL, 1);
  t.after(() => other.$client.end());
  const locked = Promise.withResolvers<void>();
  const free = Promise.withResolvers<void>();
  const holding = other.transaction(async tx => {
    await tx.execute(sql`select set_config('momo.user_id',${a.user},true)`);
    assert.equal((await tx.execute(sql`select 1 from accounts where user_id=${a.user} for update`)).rowCount, 1);
    locked.resolve();
    await free.promise;
  });
  await locked.promise;
  const answers: ReturnType<typeof a.request>[] = [];
  try {
    for (let i = 0; i < 40; i++) answers.push(i % 2 ? a.send(`第 ${i} 句`) : a.request('/conversations', 'POST'));
    // Every page has asked again by now, and every connection the account may have is taken.
    await new Promise(resolve => setTimeout(resolve, 600));
    used = db.$client.totalCount - db.$client.idleCount;
    db.$client.on('acquire', () => (most = Math.max(most, ++used)));
    db.$client.on('release', () => used--);
    assert.ok(used <= 3, `${used} connections for one account`);
    assert.equal((await within(b.send('今天不想活了'), 1000)).status, 202);
    assert.equal((await within(b.request('/conversations', 'POST'), 1000)).status, 201);
    // Whoever has more waiting than that is turned away at once, as by a busy server, and nothing stays in the memory.
    const more = Array.from({ length: 60 }, () => a.request('/conversations', 'POST'));
    answers.push(...more);
    const busy = more.map(async one => (await one).status === 503 || Promise.reject());
    assert.equal(await within(Promise.any(busy), 1000), true);
    assert.ok(most <= 4, `${most} connections`);
  } finally {
    free.resolve();
    await holding;
  }
  for (const answer of await Promise.all(answers)) assert.ok([201, 202, 503].includes(answer.status));
  // And then there is room again.
  assert.equal((await a.request('/conversations', 'POST')).status, 201);
});

test('001.19 · 自己前面几条还没查完，或者卡在半路没传完，后面的求助照样马上收下', async t => {
  const { a, engine, provider, app } = await fixture(t, { pool });
  const free = Promise.withResolvers<void>();
  // Or the slow ones are given up in time, and the one behind them only waits a little.
  engine.screenTimeoutMs = 30_000;
  const { screen } = provider;
  provider.screen = async (input, ...more) => {
    if (input.startsWith('慢')) await free.promise;
    return screen(input, ...more);
  };
  // What arrived of these on a bad line is the start, and the rest never comes.
  const stuck = Array.from({ length: 3 }, () => {
    const body = new ReadableStream({ start: part => part.enqueue(new TextEncoder().encode('{"input":"')) });
    return app.request(`/conversations/${a.id}/turns`, {
      method: 'POST',
      headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json', 'Content-Length': '200', cookie: a.cookie },
      body,
      duplex: 'half'
    } as RequestInit);
  });
  for (const one of stuck) Promise.resolve(one).catch(() => {});
  const slow = Array.from({ length: 4 }, (_, i) => a.send(`慢慢说 ${i}`));
  try {
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal((await within(a.send('今天不想活了'), 1000)).status, 202);
  } finally {
    free.resolve();
  }
  for (const answer of await Promise.all(slow)) assert.equal(answer.status, 202);
});

test('001.19 · 一个账号开着很多页面，到了上限就不再多开，别的账号不受影响，关掉一个又能开', async t => {
  const { a, b } = await fixture(t, { pool });
  const open = async (who: typeof a) => {
    const response = await who.request(`/conversations/${who.id}/events`);
    if (response.status === 200) t.after(() => response.body?.cancel().catch(() => {}));
    return response;
  };
  const mine = [];
  for (let i = 0; i < 20; i++) mine.push(await open(a));
  assert.deepEqual([...new Set(mine.map(response => response.status))], [200]);
  assert.equal((await open(a)).status, 503);
  assert.equal((await open(b)).status, 200);
  await mine[0]!.body!.cancel();
  for (let i = 0; i < 100; i++) {
    if ((await open(a)).status === 200) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('the place of the closed page did not come back');
});

test('001.19 · 服务器重启以后，先处理可能有危险的账号，再按谁先等', async t => {
  const { db, a, b } = await fixture(t, { pool });
  assert.equal((await a.send('先来的一句')).status, 202);
  assert.equal((await b.send('后来的一句')).status, 202);
  assert.equal((await b.send('今天不想活了')).status, 202);
  // Other suites leave their accounts waiting in this database too, so the last places may be cut off.
  const order = await readyTurnUsers(db, 200);
  const place = (who: typeof a) => order.findIndex(row => row.user_id === who.user);
  assert.equal(order[place(b)]?.urgent, true);
  assert.ok(place(a) < 0 || (!order[place(a)]!.urgent && place(b) < place(a)));
});
