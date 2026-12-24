import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, sql } from '@meetmomo/momo-database';
import { deviceLab } from './device-lab.ts';

// MOMO-US-621: a xiaozhi device is linked with a code from its own screen and can be unlinked at any time.
test('没绑定的设备拿到六位码，绑定后拿到令牌，连上以后令牌不再下发', async t => {
  const { account, plug } = await deviceLab(t);
  const { bind, request } = await account();
  const device = plug();
  const first = await device.check();
  assert.match(first.activation!.code, /^\d{6}$/);
  assert.ok(first.activation!.message.includes(first.activation!.code));
  assert.equal(first.websocket, undefined);
  assert.deepEqual(first.firmware, { version: '2.0.5', url: '' });
  assert.equal(await device.activate(), 202);
  assert.equal((await device.check()).activation!.code, first.activation!.code);

  assert.equal((await bind(first.activation!.code, ' 客厅 ')).status, 201);
  assert.equal(await device.activate(), 200);
  const second = await device.check();
  assert.equal(second.activation, undefined);
  assert.match(second.websocket!.url, /^ws:\/\/127\.0\.0\.1:\d+\/api\/device\/voice$/);
  // 响应丢了也能再拿，直到设备真的用过。
  assert.ok((await device.check()).websocket!.token);
  await device.connect();
  assert.equal((await device.check()).websocket!.token, undefined);
  assert.ok(device.stored.token);

  const listed = await (await request('/devices')).json();
  assert.equal(listed.trial, true);
  assert.equal(listed.receiver, 'momo');
  assert.deepEqual(
    listed.devices.map(({ name, board, firmware, recall, remember, outdated }) => ({
      name,
      board,
      firmware,
      recall,
      remember,
      outdated
    })),
    [{ name: '客厅', board: 'esp-box-3', firmware: '2.0.5', recall: false, remember: false, outdated: false }]
  );
});

test('码只能用一次，过期、猜错都是同一个回答，猜十次就停', async t => {
  const { account, plug, clock } = await deviceLab(t);
  const [mine, theirs] = [await account(), await account()];
  const device = plug();
  const { code } = (await device.check()).activation!;
  assert.equal((await mine.bind(code)).status, 201);
  assert.equal((await theirs.bind(code)).status, 404);
  const other = plug();
  const late = (await other.check()).activation!.code;
  clock.offset += 10 * 60_000 + 1;
  assert.equal((await theirs.bind(late)).status, 404);
  const renewed = (await other.check()).activation!.code;
  assert.notEqual(renewed, late);
  const statuses: number[] = [];
  const wrong = renewed === '000000' ? '000001' : '000000';
  for (let i = 0; i < 12; i++) statuses.push((await theirs.bind(wrong)).status);
  assert.equal(statuses.at(-1), 429);
  assert.equal((await theirs.bind(renewed)).status, 429);
  // 别人猜错不影响我。
  assert.equal((await mine.bind(renewed)).status, 201);
});

test('猜错的次数一直算着，绑上自己的一台不会清零', async t => {
  const { account, plug } = await deviceLab(t);
  const [mine, theirs] = [await account(), await account()];
  const waiting = (await plug().check()).activation!.code;
  const statuses: number[] = [];
  for (let round = 0; round < 3; round++) {
    const own = (await plug().check()).activation!.code;
    const wrong = [...Array(10).keys()].map(i => `00000${i}`).find(code => code !== waiting && code !== own)!;
    for (let i = 0; i < 4; i++) statuses.push((await theirs.bind(wrong)).status);
    if (round < 2) assert.equal((await theirs.bind(own)).status, 201);
  }
  assert.deepEqual(statuses, [...Array(10).fill(404), 429, 429]);
  assert.equal((await mine.bind(waiting)).status, 201);
});

test('一个网络地址占不满等待绑定的位置，别处的新设备照样有码', async t => {
  const { origin } = await deviceLab(t);
  const ask = async (from: string, i: number) => {
    const response = await fetch(`${origin}/api/device/`, {
      headers: {
        'Device-Id': `02:00:00:00:00:${i.toString(16).padStart(2, '0')}`,
        'Client-Id': `client-${from.length}-${i}`,
        'X-Forwarded-For': from
      }
    });
    await response.body?.cancel();
    return response.status;
  };
  const many: number[] = [];
  for (let i = 0; i < 22; i++) many.push(await ask('2001:db8:1:2::' + i.toString(16), i));
  assert.deepEqual(many, [...Array(20).fill(200), 429, 429]);
  // 已经拿到码的照旧，别的地址也照旧。
  assert.equal(await ask('2001:db8:1:2::1', 1), 200);
  assert.equal(await ask('2001:db8:1:3::1', 30), 200);
  assert.equal(await ask('192.0.2.7', 31), 200);
});

test('写错接收方、没勾确认都绑不上，码还能用', async t => {
  const { account, plug } = await deviceLab(t);
  const { bind, request } = await account();
  const { code } = (await plug().check()).activation!;
  assert.equal((await bind(code, '客厅', 'aliyun')).status, 409);
  assert.equal((await request('/devices', 'POST', { code, name: '客厅', receiver: 'momo' })).status, 400);
  assert.equal((await bind(code)).status, 201);
});

test('解绑以后马上断开，也连不回来；同一台设备可以重新绑定', async t => {
  const { account } = await deviceLab(t);
  const { linked, request, bind } = await account();
  const { device, id } = await linked();
  await device.connect();
  assert.equal((await request(`/sessions/${id}`, 'DELETE')).status, 204);
  assert.equal((await device.gone()).reason, 'login_ended');
  await assert.rejects(device.connect(), /refused 401/);
  const { activation } = await device.check();
  assert.equal((await bind(activation!.code)).status, 201);
  await device.check();
  await device.connect();
});

test('只知道设备地址的人拿不到令牌，清掉记忆的设备要重新绑定', async t => {
  const { account, plug } = await deviceLab(t);
  const { linked } = await account();
  const { device } = await linked();
  await device.connect();
  const copy = plug();
  copy.mac = device.mac;
  assert.ok((await copy.check()).activation);
  device.erase();
  assert.ok((await device.check()).activation);
  copy.mac = 'nonsense';
  await assert.rejects(copy.check(), /settings 400/);
});

test('绑定后十分钟没连上，令牌作废，要重新绑定', async t => {
  const { account } = await deviceLab(t);
  const { linked, request } = await account();
  const { device, id } = await linked();
  assert.ok((await device.check()).websocket!.token);
  await backdate(id);
  assert.ok((await device.check()).activation);
  assert.deepEqual((await (await request('/devices')).json()).devices, []);
  await assert.rejects(device.connect(), /refused 401/);
});
// bound_at is written once and the API may not change it, so this goes in as the owner of the table.
async function backdate(id: string) {
  // The integration stack and this machine give the superuser the same made-up password.
  const url = new URL(process.env.DATABASE_URL!);
  const owner = connect(`postgres://postgres:local-admin@${url.host}${url.pathname}`, 1);
  try {
    await owner.execute(sql`update devices set bound_at=bound_at-interval '11 minutes' where id=${id}`);
  } finally {
    await owner.$client.end();
  }
}

test('别的账号看不到也改不了设备，手机和网页的地址不认设备令牌', async t => {
  const { account, origin } = await deviceLab(t);
  const [mine, theirs] = [await account(), await account()];
  const { device, id } = await mine.linked();
  assert.deepEqual((await (await theirs.request('/devices')).json()).devices, []);
  assert.equal((await theirs.request(`/devices/${id}`, 'PUT', { receiver: 'momo' })).status, 404);
  assert.equal((await theirs.request(`/sessions/${id}`, 'DELETE')).status, 404);
  const response = await fetch(`${origin}/api/local/conversations`, {
    headers: { 'X-Momo': 'chat', Authorization: `Bearer ${device.stored.token}` }
  });
  assert.equal(response.status, 401);
  const saved = JSON.stringify(await mine.query(sql`select * from devices`));
  assert.ok(!saved.includes(device.mac) && !saved.includes(device.client));
});
