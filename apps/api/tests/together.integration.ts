import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { TestContext } from 'node:test';
import { sql } from '@meetmomo/momo-database';
import { deviceLab } from './device-lab.ts';

// MOMO-US-604: a phone and a page on the same account at the same time.
type Phone = Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof deviceLab>>['account']>>['phone']>>;
async function follow(t: TestContext, origin: string, phone: Phone, path: string) {
  const stop = new AbortController();
  t.after(() => stop.abort());
  const response = await fetch(`${origin}/api/v1${path}`, { headers: phone.headers, signal: stop.signal });
  assert.equal(response.status, 200);
  const events: { event: string; data: any; at: number }[] = [];
  void (async () => {
    let text = '';
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      const parts = (text + chunk).split('\n\n');
      text = parts.pop()!;
      for (const part of parts) {
        const [, event] = /^event: (.*)$/m.exec(part)!;
        events.push({ event: event!, data: JSON.parse(/^data: (.*)$/m.exec(part)![1]!), at: performance.now() });
      }
    }
  })().catch(() => {});
  const next = async (match: (event: { event: string; data: any }) => boolean, from: number, ms = 20_000) => {
    for (const end = performance.now() + ms; performance.now() < end; await delay(20)) {
      const found = events.slice(from).find(match);
      if (found) return found;
    }
    throw new Error(`nothing came: ${JSON.stringify(events)}`);
  };
  return { events, next, stop: () => stop.abort() };
}
async function setup(t: TestContext) {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const phone = await mine.phone();
  const { id } = await (await mine.request('/conversations', 'POST')).json();
  const typed = (input: string) =>
    mine.request(`/conversations/${id}/turns`, 'POST', { client_message_id: randomUUID(), input });
  const said = (input: string) =>
    phone.call('POST', `/conversations/${id}/turns`, { client_message_id: randomUUID(), input });
  // What each side shows after reading everything again.
  const sides = async () =>
    Promise.all(
      [mine.request(`/conversations/${id}/turns`), phone.call('GET', `/conversations/${id}/turns`)].map(
        async answer => {
          const { replies, pending } = await (await answer).json();
          return { shown: replies.map(({ input, reply }) => [input, reply]), waiting: pending.length };
        }
      )
    );
  const settled = async (count: number) => {
    for (;;) {
      const [page, app] = await sides();
      if (page!.shown.length === count && !page!.waiting && app!.shown.length === count) return [page, app];
      await delay(100);
    }
  };
  return { ...lab, mine, phone, id, typed, said, settled };
}

test('604.1,2 · 一边发，另一边很快知道；两边同时发，都有回复，先后一样', async t => {
  const { origin, phone, id, said, typed, settled } = await setup(t);
  const { events, next } = await follow(t, origin, phone, `/conversations/${id}/events`);
  const first = await next(({ event }) => event === 'change', 0);
  assert.deepEqual(first.data, { revision: 0 });
  const at = performance.now();
  assert.equal((await typed('我在网页上')).status, 202);
  const told = await next(({ event, data }) => event === 'change' && data.revision > 0, 0);
  t.diagnostic(`从发出到另一边知道：${Math.round(told.at - at)} 毫秒`);
  await settled(1);
  await Promise.all([said('手机发的'), typed('网页发的'), said('手机又一条')]);
  const [page, app] = await settled(4);
  assert.deepEqual(page, app);
  assert.deepEqual(page!.shown.map(([input]) => input).sort(), ['我在网页上', '手机又一条', '手机发的', '网页发的']);
  // 通知里没有任何内容。
  assert.ok(!JSON.stringify(events).includes('手机'));
});

test('604.3 · 手机离线时网页继续聊，恢复后按上次的位置补齐，不重复', async t => {
  const { phone, id, typed, settled } = await setup(t);
  await typed('第一句');
  await settled(1);
  const read = async (after: number) => (await phone.call('GET', `/conversations/${id}/turns?after=${after}`)).json();
  const before = await read(0);
  for (let i = 0; i < 5; i++) await typed(`离线时的第 ${i + 1} 句`);
  await settled(6);
  const missed = await read(before.cursor);
  assert.deepEqual(
    missed.replies.map(({ input }) => input),
    [1, 2, 3, 4, 5].map(i => `离线时的第 ${i} 句`)
  );
  assert.equal(missed.dataVersion, before.dataVersion);
  assert.deepEqual((await read(missed.cursor)).replies, []);
});

test('604.3 · 手机离线时有一条回复被删掉了：恢复后从头读到现在的样子，新的都在，删掉的不在，不重复', async t => {
  const { mine, phone, id, typed, settled } = await setup(t);
  assert.equal((await mine.request('/memory', 'PUT', { enabled: true })).status, 204);
  for (const [i, input] of ['第一句', '我住在成都'].entries()) {
    await typed(input);
    await settled(i + 1);
  }
  const read = async (after: number) => (await phone.call('GET', `/conversations/${id}/turns?after=${after}`)).json();
  const before = await read(0);
  assert.equal(before.replies.length, 2);
  // 忘掉这件事，它的那条消息和回复一起删掉。再接着聊。
  const { revision } = await (await mine.request('/deletions/preview', 'POST', { key: 'city' })).json();
  assert.equal((await mine.request('/deletions', 'POST', { key: 'city', revision })).status, 201);
  await settled(1);
  for (let i = 0; i < 5; i++) await typed(`离线时的第 ${i + 1} 句`);
  await settled(6);

  // 按上次的位置读：版本变了，手机就知道屏幕上的不能再用，从头读。
  const missed = await read(before.cursor);
  assert.ok(missed.dataVersion > before.dataVersion);
  const now = await read(0);
  assert.deepEqual(
    now.replies.map(({ input }) => input),
    ['第一句', ...[1, 2, 3, 4, 5].map(i => `离线时的第 ${i} 句`)]
  );
  assert.equal(new Set(now.replies.map(({ reply_id }) => reply_id)).size, 6);
  assert.ok(now.replies.every(({ reply }) => reply));
  assert.ok(!JSON.stringify([missed, now]).includes('成都'));
  // 和网页上看到的一样。
  const page = await (await mine.request(`/conversations/${id}/turns`)).json();
  assert.deepEqual(
    page.replies.map(({ input, reply }) => [input, reply]),
    now.replies.map(({ input, reply }) => [input, reply])
  );
  assert.deepEqual((await read(now.cursor)).replies, []);
});

test('604.4,6 · 网页上删除、忘掉、关开关，手机收到通知，重新读就没有了', async t => {
  const { origin, mine, phone, id, typed, settled } = await setup(t);
  await mine.speechOn();
  assert.equal((await mine.request('/memory', 'PUT', { enabled: true })).status, 204);
  await typed('我住在成都');
  await settled(1);
  const { events, next } = await follow(t, origin, phone, '/events');
  const { data: start } = await next(({ event }) => event === 'account', 0);
  const history = async () => (await phone.call('GET', `/conversations/${id}/turns`)).json();
  const { dataVersion, replies } = await history();
  // 忘掉一项：手机存的旧内容要先清掉。
  const { revision } = await (await mine.request('/deletions/preview', 'POST', { key: 'city' })).json();
  assert.equal((await mine.request('/deletions', 'POST', { key: 'city', revision })).status, 201);
  const forgot = await next(({ data }) => data.data > start.data, 1);
  const after = await history();
  assert.ok(after.dataVersion > dataVersion);
  assert.ok(!JSON.stringify(after).includes('成都'));
  // 关掉朗读和长期记忆：这一条之后都不再朗读。
  let from = events.length;
  assert.equal((await mine.request('/speech', 'PUT', { enabled: false })).status, 204);
  assert.equal((await mine.request('/memory', 'PUT', { enabled: false })).status, 204);
  const off = await next(({ data }) => data.settings !== forgot.data.settings, from);
  assert.equal(off.data.conversations, forgot.data.conversations);
  assert.equal((await (await phone.call('GET', '/channels')).json()).speech, false);
  assert.equal((await (await phone.call('GET', '/memory')).json()).enabled, false);
  assert.equal((await phone.call('POST', `/speech/${replies[0].reply_id}`)).status, 404);
  // 删除会话。
  from = events.length;
  assert.equal((await mine.request(`/conversations/${id}`, 'DELETE')).status, 204);
  await next(({ data }) => data.conversations !== forgot.data.conversations, from);
  assert.equal((await phone.call('GET', `/conversations/${id}/turns`)).status, 404);
  assert.deepEqual((await (await phone.call('GET', '/conversations')).json()).conversations, []);
});

test('604.5 · 会话标出从哪里开始；停用的手机马上收不到通知，另一个账号看不到', async t => {
  const { origin, mine, phone, id, account } = await setup(t);
  const { id: own } = await (await phone.call('POST', '/conversations')).json();
  const { conversations } = await (await mine.request('/conversations')).json();
  assert.deepEqual(
    conversations.map(({ id, client, name }) => [id, client, name]),
    [
      [own, 'android', '我的手机'],
      [id, 'web', null]
    ]
  );
  const logins = await (await mine.request('/sessions')).json();
  const login = logins.find(({ client }) => client === 'android').id;
  assert.equal((await mine.request(`/sessions/${login}`, 'PUT', { name: '妈妈的手机' })).status, 204);
  const names = async () => (await (await mine.request('/conversations')).json()).conversations.map(({ name }) => name);
  assert.deepEqual(await names(), ['妈妈的手机', null]);
  const other = await (await account()).phone();
  assert.equal((await other.call('GET', `/conversations/${own}/turns`)).status, 404);
  assert.equal((await other.call('GET', `/conversations/${own}/events`)).status, 404);
  const { next } = await follow(t, origin, phone, `/conversations/${own}/events`);
  await next(({ event }) => event === 'change', 0);
  assert.equal((await mine.request(`/sessions/${login}`, 'DELETE')).status, 204);
  await next(({ event }) => event === 'unavailable', 0);
  assert.equal((await phone.call('GET', '/conversations')).status, 401);
  // 登录没了，会话还在，用开始时的名字。
  assert.deepEqual(await names(), ['我的手机', null]);
  assert.equal((await mine.query(sql`select 1 from conversations where revoked_at is null`)).length, 2);
});
