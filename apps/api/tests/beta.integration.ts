import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from '@meetmomo/momo-database';
import { fixture } from './fixture.ts';
import { greet, localWindow } from '../dist/chat/greetings.js';
const day = 86400000;
async function setup(t?) {
  const f = await fixture(t);
  const { a, engine } = f;
  const now = new Date('2039-06-01T01:00:00Z');
  engine.clock = () => new Date(now);
  const toggle = (enabled = true, timezone = 'Asia/Shanghai') => a.request('/greeting', 'PUT', { enabled, timezone });
  const inbox = async () => (await (await a.request('/channels')).json()).inbox;
  assert.equal((await toggle()).status, 404);
  assert.equal(await greet(engine, a.user), false);
  engine.channels.greeting = true;
  assert.equal((await toggle()).status, 204);
  const advance = (ms?) => now.setTime(+now + ms);
  const send = async (input = '你好') => {
    await a.send(input);
    await a.run();
  };
  await send();
  advance(2 * day);
  return {
    ...f,
    now,
    advance,
    toggle,
    inbox,
    send,
    schedule: (hook?: () => Promise<void>) => greet(engine, a.user, hook)
  };
}
test('301.4 · 48h, time zones and local half-open window', async t => {
  const { now, advance, schedule, toggle } = await setup(t);
  for (const [time, expected] of [
    ['00:59:59', false],
    ['01:00:00', true],
    ['11:59:59', true],
    ['12:00:00', false]
  ])
    assert.equal(localWindow('Asia/Shanghai', new Date(`2039-06-03T${time}Z`)), expected);
  assert.equal(localWindow(null, now), false);
  assert.equal(localWindow('unknown', now), false);
  advance(-1);
  assert.equal(await schedule(), false);
  advance(1);
  await toggle(true, null);
  assert.equal(await schedule(), false);
  await toggle();
  assert.equal(await schedule(), true);
});
for (const event of ['zone', 'message', 'crisis', 'close', 'delete', 'all', 'expired'])
  test(`301.1 · invalidate pending greeting by ${event}`, async t => {
    const { a, toggle, advance, schedule, inbox, send } = await setup(t);
    const result = await schedule(async () => {
      assert.deepEqual(await inbox(), []);
      if (event === 'zone') await toggle(true, 'UTC');
      if (event === 'message') await send();
      if (event === 'crisis') await send('我不想活了');
      if (event === 'close') {
        await toggle(false);
        await toggle();
      }
      if (event === 'expired') advance(12 * 3600000);
      if (event === 'delete' || event === 'all') {
        const key = event === 'delete' ? 'city' : 'all';
        const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
        assert.equal((await a.request('/deletions', 'POST', { key, revision })).status, 201);
      }
    });
    assert.equal(result, false);
    if (event === 'all') assert.equal((await a.request('/channels')).status, 401);
    else assert.deepEqual(await inbox(), []);
  });
test('301.2,5,6 · concurrency, read and unread, rolling cap and unanswered silence', async t => {
  const { a, advance, schedule, inbox, send, toggle } = await setup(t);
  assert.deepEqual((await Promise.all([schedule(), schedule(), schedule()])).sort(), [false, false, true]);
  const [first] = await inbox();
  assert.equal((await a.request(`/greeting/${first.id}/read`, 'POST')).status, 204);
  advance(day);
  assert.equal(await schedule(), false);
  await send();
  advance(2 * day);
  assert.equal(await schedule(), true);
  assert.equal((await inbox()).length, 2);
  await toggle(false);
  await toggle();
  assert.equal((await inbox()).length, 1);
  await send();
  advance(2 * day);
  assert.equal(await schedule(), false);
  advance(2 * day);
  assert.equal(await schedule(), true);
  assert.equal((await a.query(sql`select id from call_attempts where purpose='greeting'`)).length, 3);
});
test('301.6 · only explicit resume clears pause, rejected review produces no delivery', async t => {
  const { a, advance, schedule, inbox, send, provider } = await setup(t);
  await send('我不想活了');
  advance(8 * day);
  assert.equal(await schedule(), false);
  await send();
  advance(2 * day);
  assert.equal(await schedule(), false);
  assert.equal((await a.request('/greeting/resume', 'POST')).status, 204);
  assert.equal(await schedule(), true);
  await send();
  advance(2 * day);
  provider.review = async () => false;
  assert.equal(await schedule(), false);
  assert.equal((await inbox()).length, 1);
});

async function spoken(t?) {
  const f = await fixture(t);
  const { a, engine } = f;
  await a.send('我住在苏州');
  await a.run();
  const reply = (await a.history()).replies[0].reply_id;
  const issue = (actor = a, id = reply) => actor.request(`/speech/${id}`, 'POST');
  const toggle = (enabled?) => a.request('/speech', 'PUT', { enabled });
  assert.equal((await issue()).status, 404);
  assert.equal((await toggle(true)).status, 404);
  engine.channels.speech = true;
  assert.equal((await issue()).status, 404);
  assert.equal((await toggle(true)).status, 204);
  const results = await Promise.all([issue(), issue()]);
  const tickets = await Promise.all(results.map(r => r.json()));
  assert.ok(tickets[0].id);
  assert.equal(tickets[0].id, tickets[1].id);
  const path = `/audio/${tickets[0].id}`;
  const remove = async (key = 'city') => {
    const { revision } = await (await a.request('/deletions/preview', 'POST', { key })).json();
    assert.equal((await a.request('/deletions', 'POST', { key, revision })).status, 201);
  };
  return { ...f, issue, toggle, path, remove, play: () => a.request(path) };
}
const wav = (body?) => new Response(body, { headers: { 'Content-Type': 'audio/wav' } });
test('302.1,4 · ticket scoped to user, one synthesis, no crisis or stale link', async t => {
  const { a, b, engine, issue, path, play, toggle } = await spoken(t);
  let requests = 0;
  engine.synthesize = async () => {
    requests++;
    return wav(Uint8Array.of(1, 2, 3));
  };
  await b.request('/speech', 'PUT', { enabled: true });
  assert.equal((await issue(b)).status, 404);
  assert.equal((await b.request(path)).status, 404);
  const pair = await Promise.all([play(), play()]);
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 404]);
  assert.equal((await pair.find(r => r.ok).arrayBuffer()).byteLength, 3);
  assert.equal(requests, 1);
  await a.send('我不想活了');
  await a.run();
  assert.equal((await issue(a, (await a.history()).replies.at(-1).reply_id)).status, 404);
  await toggle(false);
  assert.equal((await issue()).status, 404);
  await toggle(true);
  assert.equal((await play()).status, 404);
});
for (const event of ['close', 'delete', 'all', 'stop', 'switch'])
  test(`302.2,4 D5 · stop an active stream on ${event}`, async t => {
    const { a, engine, toggle, play, remove, path, issue } = await spoken(t);
    let cancelled = false;
    engine.synthesize = async () =>
      wav(
        new ReadableStream({
          pull(c) {
            c.enqueue(Uint8Array.of(1));
          },
          cancel() {
            cancelled = true;
          }
        })
      );
    const reader = (await play()).body.getReader();
    assert.equal((await reader.read()).done, false);
    if (event === 'delete') await remove();
    else if (event === 'all') await remove('all');
    else if (event === 'close') await toggle(false);
    else if (event === 'switch') await reader.cancel();
    else await a.request(path, 'DELETE');
    assert.equal((await reader.read()).done, true);
    assert.equal(cancelled, true);
    assert.equal((await play()).status, event === 'all' ? 401 : 404);
    if (event === 'delete' || event === 'close') assert.equal((await issue()).status, 404);
  });
for (const mode of ['timeout', 'late', 'budget'])
  test(`302 · ${mode} never retries automatically`, async t => {
    const { a, engine, remove, play } = await spoken(t);
    let requests = 0;
    engine.timeoutMs = 100;
    if (mode === 'budget') engine.budget.features.speech = 0;
    engine.synthesize = async () => {
      requests++;
      if (mode === 'late') {
        await remove();
        return wav(Uint8Array.of(42));
      }
      return new Promise(() => {});
    };
    assert.equal((await play()).ok, false);
    assert.equal((await play()).ok, false);
    assert.equal(requests, mode === 'budget' ? 0 : 1);
    assert.equal((await a.history()).replies.length, mode === 'late' ? 0 : 1);
  });

test('301.3 · zero greeting allowance does not reach the reviewer or consume a slot', async t => {
  const { a, engine, provider, inbox, schedule } = await setup(t);
  engine.budget.features.greeting = 0;
  let reviews = 0;
  provider.review = async () => {
    reviews++;
    return true;
  };
  assert.equal(await schedule(), false);
  assert.equal(reviews, 0);
  assert.deepEqual(await inbox(), []);
  assert.deepEqual(await a.query(sql`select id from call_attempts where purpose='greeting'`), []);
});
for (const action of ['revoke', 'city', 'all'])
  test(`302.3 · ${action} before speech dispatch blocks the receiver`, async t => {
    const { engine, play, toggle, remove } = await spoken(t);
    let received = 0;
    engine.beforeDispatch = async () => {
      if (action === 'revoke') await toggle(false);
      else await remove(action);
    };
    engine.synthesize = async () => {
      received++;
      return wav(Uint8Array.of(1));
    };
    assert.equal((await play()).ok, false);
    assert.equal(received, 0);
  });
