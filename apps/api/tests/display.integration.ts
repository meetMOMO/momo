import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { z } from 'zod';
import { connect, sql } from '@meetmomo/momo-database';
import { operations } from '@meetmomo/momo-contract/api';
import { displaySetup, type Account } from '@meetmomo/momo-display';
import { displayId, sessionSecret } from '@meetmomo/momo-display/keys';
import { fakeDisplay } from '@meetmomo/momo-display/testing';
import { deviceLab } from './device-lab.ts';
import type { Device } from './device.ts';

// MOMO-US-627: a round display is linked with a ticket it got over Bluetooth, and its owner's phone proves with the help
// of the server that it may control it.
type Lab = Awaited<ReturnType<typeof deviceLab>>;
type Person = Awaited<ReturnType<Lab['account']>>;
const random = (count: number) => new Uint8Array(randomBytes(count));
const nonce = () => randomBytes(16).toString('hex');
const minutes = 60_000;

function round(lab: Lab) {
  const display = lab.plug();
  display.board = 'momo146';
  return display;
}
const idOf = ({ mac, client }: Device) => displayId(mac, client);
const wants = { name: '书房', receiver: 'momo', understood: true };
async function ticketOf({ request }: Person, name = '书房') {
  const response = await request('/devices/tickets', 'POST', { ...wants, name });
  assert.equal(response.status, 201);
  return (await response.json()).ticket as string;
}
const listed = async ({ request }: Person) => (await (await request('/devices')).json()).devices as any[];
const secretOf = ({ request }: Person, id: string, connection = { phone: nonce(), display: nonce() }) =>
  request(`/devices/${id}/secret`, 'POST', connection);
// What only an operator can do. The integration stack and this machine give the superuser the same made-up password.
async function asOwner(statement: ReturnType<typeof sql>) {
  const url = new URL(process.env.DATABASE_URL!);
  const owner = connect(`postgres://postgres:local-admin@${url.host}${url.pathname}`, 1);
  try {
    await owner.execute(statement);
  } finally {
    await owner.$client.end();
  }
}

test('627.3 · 圆屏带着票来就绑好了，不用服务器的六位数字；答复丢了可以再要', async t => {
  const lab = await deviceLab(t);
  const [mine, theirs] = [await lab.account(), await lab.account()];
  const display = round(lab);
  const { code } = (await display.check()).activation!;
  const ticket = await ticketOf(mine);
  const first = await display.check(ticket);
  assert.equal(first.activation, undefined);
  assert.ok(first.websocket!.token);
  // 原来的六位数字跟着作废。
  assert.equal((await theirs.bind(code)).status, 404);
  assert.equal((await display.check(ticket)).websocket!.token, first.websocket!.token);
  assert.equal((await display.check()).websocket!.token, first.websocket!.token);
  await display.connect();
  assert.equal((await display.check(ticket)).websocket!.token, undefined);
  const [device, ...others] = await listed(mine);
  assert.deepEqual(others, []);
  assert.deepEqual(
    [device.name, device.board, device.display, device.recall, device.remember, device.outdated],
    ['书房', 'momo146', idOf(display), false, false, false]
  );
  assert.deepEqual(await listed(theirs), []);
});

test('627.3 · 绑在别人账户上的圆屏换到我的账户，原来的账户马上失去它', async t => {
  const lab = await deviceLab(t);
  const [before, after] = [await lab.account(), await lab.account()];
  const display = round(lab);
  await display.check(await ticketOf(before, '前一位'));
  await display.connect();
  const [old] = await listed(before);
  const former = { ...display.stored };
  const taken = await display.check(await ticketOf(after));
  assert.ok(taken.websocket!.token && taken.websocket!.token !== former.token);
  assert.equal((await display.gone()).reason, 'login_ended');
  assert.deepEqual(await listed(before), []);
  assert.equal((await secretOf(before, old.id)).status, 404);
  assert.equal((await before.request('/sessions').then(r => r.json())).length, 1);
  const [device] = await listed(after);
  assert.deepEqual([device.name, device.display], ['书房', idOf(display)]);
  await display.connect();
  await display.hangup();
  display.stored = former;
  await assert.rejects(display.connect(), /refused 401/);
});

test('627.3 · 同一个账户再绑一次，列表里还是一台，用新的名字', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const display = round(lab);
  await display.check(await ticketOf(mine, '客厅'));
  await display.connect();
  await display.hangup();
  assert.ok((await display.check(await ticketOf(mine, '卧室'))).websocket!.token);
  await display.connect();
  assert.deepEqual(
    (await listed(mine)).map(({ name }) => name),
    ['卧室']
  );
});

test('627.5 · 用过的、过期的、乱写的票都和没有票一样', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const [display, other] = [round(lab), round(lab)];
  const { code } = (await other.check()).activation!;
  const used = await ticketOf(mine);
  assert.ok((await display.check(used)).websocket);
  const late = await ticketOf(mine);
  lab.clock.offset += 15 * minutes;
  for (const ticket of [used, late, 'ab'.repeat(32), late.toUpperCase(), late.slice(1), '', 7, { late }, null]) {
    const answer = await other.check(ticket);
    assert.deepEqual([answer.websocket, !!answer.activation], [undefined, true]);
  }
  assert.notEqual((await other.check()).activation!.code, code);
  assert.equal((await listed(mine)).length, 1);
  // 解绑以后，用过的票也不能把它绑回来。
  const [device] = await listed(mine);
  assert.equal((await mine.request(`/sessions/${device.id}`, 'DELETE')).status, 204);
  assert.ok((await display.check(used)).activation);
  // 绑着别的账户的圆屏拿着坏票来，原来的绑定不变，也没有新令牌。
  assert.ok((await display.check(await ticketOf(mine))).websocket!.token);
  await display.connect();
  const kept = await display.check(late);
  assert.deepEqual([!!kept.websocket, kept.websocket!.token, kept.activation], [true, undefined, undefined]);
  assert.equal(display.closed, undefined);
});

test('627.5 · 要票的登录退出、账户停用或删除以后，票没有用', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const display = round(lab);
  const { call } = await mine.phone();
  const asked = async () => (await (await call('POST', '/devices/tickets', wants)).json()).ticket as string;
  const refused = async (ticket: string) => assert.ok((await display.check(ticket)).activation);
  const ended = await asked();
  const phone = (await (await call('GET', '/sessions')).json()).find(({ current }) => current);
  assert.equal((await mine.request(`/sessions/${phone.id}`, 'DELETE')).status, 204);
  await refused(ended);
  const disabled = await ticketOf(mine);
  await asOwner(sql`update accounts set disabled_at=clock_timestamp() where user_id=${mine.user}`);
  await refused(disabled);
  await asOwner(sql`update accounts set disabled_at=null where user_id=${mine.user}`);
  // 已经试过的票不会因为账户恢复又能用。
  await refused(disabled);
  const deleted = await ticketOf(mine);
  const plan = await (await mine.request('/deletions/preview', 'POST', { key: 'all' })).json();
  assert.equal((await mine.request('/deletions', 'POST', { key: 'all', revision: plan.revision })).status, 201);
  await refused(deleted);
});

test('627.5 · 一张票同时来两次只绑一台，同一台圆屏两次都得到令牌', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const display = round(lab);
  const ticket = await ticketOf(mine);
  const twice = await Promise.all([display.check(ticket), display.check(ticket)]);
  assert.ok(twice[0].websocket!.token);
  assert.equal(twice[0].websocket!.token, twice[1].websocket!.token);
  assert.equal((await listed(mine)).length, 1);
  const pair = [round(lab), round(lab)];
  const shared = await ticketOf(mine);
  const answers = await Promise.all(pair.map(one => one.check(shared)));
  assert.equal(answers.filter(({ websocket }) => websocket).length, 1);
  assert.equal(answers.filter(({ activation }) => activation).length, 1);
  assert.equal((await listed(mine)).length, 2);
});

test('627.5 · 数据库一时出错，票还能再用；用成了才作废', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const display = round(lab);
  const ticket = await ticketOf(mine);
  const { transaction } = lab.db;
  lab.db.transaction = () => Promise.reject(new Error('outage'));
  const failed = await Promise.allSettled([display.check(ticket), display.check(ticket)]);
  lab.db.transaction = transaction;
  for (const one of failed) assert.match(String(one.status === 'rejected' && one.reason), /settings 503/);
  assert.ok((await display.check(ticket)).websocket!.token);
  assert.ok((await round(lab).check(ticket)).activation);
});

test('627.5 · 要票要先同意，接收方对得上；每人最多留五张，15 分钟内最多要十张', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const { call } = await mine.phone();
  const ask = async (body: object) => {
    const answer = await call('POST', '/devices/tickets', body);
    return [answer.status, (await answer.json()).error];
  };
  assert.deepEqual(await ask({ ...wants, receiver: 'aliyun' }), [409, 'changed']);
  assert.deepEqual(await ask({ name: '书房', receiver: 'momo' }), [400, 'invalid_request']);
  const tickets: string[] = [];
  for (let i = 0; i < 6; i++) tickets.push(await ticketOf(mine));
  assert.ok((await round(lab).check(tickets[0])).activation);
  assert.ok((await round(lab).check(tickets[1])).websocket);
  for (let i = 0; i < 4; i++) await ticketOf(mine);
  assert.deepEqual(await ask(wants), [429, 'too_many']);
  // 别人不受影响。
  await ticketOf(await lab.account());
});

test('627.5 · 同一个地方有人乱猜票，不耽误旁边的人', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const [display, stranger] = [round(lab), round(lab)];
  const ticket = await ticketOf(mine);
  display.from = stranger.from = '192.0.2.7';
  for (let i = 0; i < 25; i++) assert.ok((await stranger.check(randomBytes(32).toString('hex'))).activation);
  assert.ok((await display.check(ticket)).websocket);
});

test('627.3 · 只知道圆屏的地址，拿不走已经绑好的圆屏', async t => {
  const lab = await deviceLab(t);
  const [owner, thief] = [await lab.account(), await lab.account()];
  const display = round(lab);
  await display.check(await ticketOf(owner));
  await display.connect();
  const [{ id }] = await listed(owner);
  const copy = round(lab);
  [copy.mac, copy.client] = [display.mac, display.client];
  // 没有令牌、令牌是乱写的、令牌是另一块圆屏的，都一样。
  const own = round(lab);
  await own.check(await ticketOf(thief, '我自己的'));
  for (const token of [undefined, 'x.y.z', own.stored.token]) {
    copy.stored = { token };
    const answer = await copy.check(await ticketOf(thief));
    assert.deepEqual([answer.activation, answer.websocket!.token], [undefined, undefined]);
  }
  assert.deepEqual([(await listed(owner)).map(device => device.id), (await listed(thief)).length], [[id], 1]);
  // 圆屏自己带着令牌来，就换得走。
  assert.ok((await display.check(await ticketOf(thief, '新的'))).websocket!.token);
  assert.deepEqual([(await listed(owner)).length, (await listed(thief)).length], [0, 2]);
});

test('627.2 · 服务器给的钥匙和圆屏用自己的令牌算出来的一样，只给主人', async t => {
  const lab = await deviceLab(t);
  const [mine, theirs] = [await lab.account(), await lab.account()];
  const display = round(lab);
  await display.check(await ticketOf(mine));
  const [{ id }] = await listed(mine);
  const connection = { phone: nonce(), display: nonce() };
  // 圆屏还没用过令牌时也要能给。
  const own = async () => (await (await secretOf(mine, id, connection)).json()).secret;
  const expected = sessionSecret(display.stored.token!, idOf(display), connection.phone, connection.display);
  assert.equal(await own(), expected);
  await display.connect();
  assert.equal(await own(), expected);
  assert.notEqual((await (await secretOf(mine, id)).json()).secret, expected);
  assert.equal((await secretOf(theirs, id)).status, 404);
  assert.equal((await secretOf(mine, randomUUID())).status, 404);
  assert.equal((await secretOf(mine, id, { phone: 'x', display: nonce() })).status, 400);
  // 别的小智设备没有编号，也就没有钥匙。
  const xiaozhi = await mine.linked();
  assert.equal((await listed(mine)).find(device => device.id === xiaozhi.id).display, null);
  assert.equal((await secretOf(mine, xiaozhi.id)).status, 404);
  assert.equal((await mine.request(`/sessions/${id}`, 'DELETE')).status, 204);
  assert.equal((await secretOf(mine, id)).status, 404);
  // 到这里用了六次。每人 15 分钟 60 次。
  const statuses: number[] = [];
  for (let i = 0; i < 56; i++) statuses.push((await secretOf(mine, id)).status);
  assert.deepEqual(statuses, [...Array(54).fill(404), 429, 429]);
});

test('627.2 · 早先绑定的圆屏一连语音就补上编号，报别人的地址不算', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const display = round(lab);
  // 用六位数字绑的也有编号。
  assert.equal((await mine.bind((await display.check()).activation!.code)).status, 201);
  await display.check();
  const [{ id, display: stored }] = await listed(mine);
  assert.equal(stored, idOf(display));
  await mine.query(sql`update devices set display=null where id=${id}`);
  assert.equal((await secretOf(mine, id)).status, 404);
  const { mac } = display;
  const seen = async () => (await listed(mine)).find(device => device.id === id).display;
  for (const claimed of [round(lab).mac, 'nonsense']) {
    display.mac = claimed;
    await display.connect();
    await display.hangup();
    assert.equal(await seen(), null);
  }
  display.mac = mac;
  await display.connect();
  assert.equal(await seen(), idOf(display));
  assert.equal((await secretOf(mine, id)).status, 200);
  const xiaozhi = await mine.linked();
  await xiaozhi.device.connect();
  assert.equal((await listed(mine)).find(device => device.id === xiaozhi.id).display, null);
});

test('627.8 · 手机接口的回答和文档一致，票和钥匙不写进数据库', async t => {
  const lab = await deviceLab(t);
  const mine = await lab.account();
  const { call } = await mine.phone();
  const get = async (id: string, status: 200 | 201, answer: Promise<Response>) => {
    const response = await answer;
    assert.equal(response.status, status);
    return (operations.find(entry => entry.id === id)!.answers![status] as z.ZodType).parse(
      await response.json()
    ) as any;
  };
  const { ticket, expires } = await get('display_ticket', 201, call('POST', '/devices/tickets', wants));
  assert.match(ticket, /^[0-9a-f]{64}$/);
  assert.equal(new Date(expires).toISOString(), expires);
  assert.ok(Math.abs(Date.parse(expires) - Date.now() - 15 * minutes) < 10_000);
  const display = round(lab);
  await display.check(ticket);
  const { devices } = await get('devices', 200, call('GET', '/devices'));
  assert.equal(devices[0].display, idOf(display));
  const connection = { phone: nonce(), display: nonce() };
  const { secret } = await get('display_secret', 200, call('POST', `/devices/${devices[0].id}/secret`, connection));
  assert.match(secret, /^[0-9a-f]{64}$/);
  const missing = await call('POST', `/devices/${randomUUID()}/secret`, connection);
  assert.deepEqual([missing.status, (await missing.json()).error], [404, 'not_found']);
  const saved = JSON.stringify(await mine.query(sql`select d.*,l.* from devices d join login_sessions l on l.id=d.id`));
  for (const kept of [ticket, secret, display.mac, display.client]) assert.ok(!saved.includes(kept));
});

test('627.3 · 从头走一遍：输圆屏上的数字、配网、绑定，下次连上不用数字，换一个账户又要数字', async t => {
  const lab = await deviceLab(t);
  const board = round(lab);
  const over = async (person: Person) => {
    const { call } = await person.phone();
    const read = async (method: string, path: string, body?: object) => {
      const response = await call(method, path, body);
      if (!response.ok) throw new Error(`${path} ${response.status}`);
      return response.json();
    };
    const account: Account = {
      async devices() {
        const { address, devices } = await read('GET', '/devices');
        return { open: !!address, known: devices };
      },
      secret: async (id, connection) => (await read('POST', `/devices/${id}/secret`, connection)).secret,
      ticket: async name => (await read('POST', '/devices/tickets', { ...wants, name })).ticket
    };
    return displaySetup(account, random);
  };
  // The firmware keeps the token between two connections. The stand-in is told it instead.
  const plugged = () => fakeDisplay({ random, token: board.stored.token, address: board.mac, client: board.client });
  async function link(setup: Awaited<ReturnType<typeof over>>, display: ReturnType<typeof plugged>, name: string) {
    await setup.enter(display.code!);
    assert.equal(setup.view().step, 'ready');
    assert.equal(await setup.link(name), true);
    await setup.join('Home', 'password');
    await board.check(display.ticket);
    display.state.link = 'linked';
    display.changed();
    for (let i = 0; i < 200 && !setup.view().device; i++) await delay(10);
    assert.equal(setup.view().device?.name, name);
    setup.close();
  }
  const mine = await over(await lab.account());
  const fresh = plugged();
  await mine.connect(async () => fresh.connect());
  assert.deepEqual([mine.view().step, mine.view().open], ['code', true]);
  await link(mine, fresh, '书房');

  const known = plugged();
  await mine.connect(async () => known.connect());
  assert.deepEqual([mine.view().step, mine.view().device?.name, known.code], ['ready', '书房', undefined]);
  mine.close();

  const theirs = await over(await lab.account());
  const seen = plugged();
  await theirs.connect(async () => seen.connect());
  assert.equal(theirs.view().step, 'taken');
  await theirs.showCode();
  await link(theirs, seen, '客厅');

  // 前一位的列表里没有它了，再连就和陌生人一样。
  const lost = plugged();
  await mine.connect(async () => lost.connect());
  assert.equal(mine.view().step, 'taken');
  mine.close();
});
