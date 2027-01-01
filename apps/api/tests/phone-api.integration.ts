import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { z } from 'zod';
import { sql } from '@meetmomo/momo-database';
import { operations } from '@meetmomo/momo-contract/api';
import { captureLog } from '@meetmomo/momo-probe/log';
import { Denied } from '../dist/chat/store.js';
import { minimumVersions } from '../dist/chat/v1.js';
import { deviceLab } from './device-lab.ts';
import { until } from './understanding-fixture.ts';
import { babble } from './voice-sound.ts';

// MOMO-US-602: the interface phones use, from the outside.
const same = (id: string, status: 200 | 201 | 202, answer: unknown) => {
  const operation = operations.find(entry => entry.id === id)!;
  // The document promises ISO 8601. The database's own spelling has a space in it, and not every client reads that.
  JSON.stringify(answer, (key, value) => {
    if (typeof value === 'string' && /^\d{4}-\d\d-\d\d.\d\d:/.test(value))
      assert.equal(new Date(value).toISOString(), value, `${id} · ${key}`);
    return value;
  });
  return (operation.answers![status] as z.ZodType).parse(answer);
};

test('602.2 · 文档里的例子原样运行：登录、建会话、发一条、收到回复、退出', async t => {
  const { origin, account } = await deviceLab(t);
  const { name, password, query } = await account();
  const document = JSON.parse(
    await readFile(new URL('../../../packages/contract/openapi.json', import.meta.url), 'utf8')
  );
  const [, example] = /```js\n([\s\S]*?)```/.exec(document.info.description)!;
  const folder = await mkdtemp(join(tmpdir(), 'momo-example-'));
  t.after(() => rm(folder, { recursive: true }));
  await writeFile(join(folder, 'phone.mjs'), example);
  const { stdout } = await promisify(execFile)(process.execPath, [join(folder, 'phone.mjs'), origin, name, password], {
    timeout: 60_000
  });
  const [turn] = await query(sql`select input,reply from turns`);
  assert.equal(turn.input, '你好');
  assert.equal(stdout.trim(), turn.reply);
  // 只剩测试自己开的那个网页登录。
  assert.equal((await query(sql`select 1 from login_sessions`)).length, 1);
});

test('602.1 · 实际的响应和文档写的一样', async t => {
  const { account } = await deviceLab(t);
  const { phone, speechOn } = await account();
  await speechOn();
  const { call } = await phone();
  const get = async (id: string, path: string) => same(id, 200, await (await call('GET', path)).json()) as any;
  assert.equal((await call('PUT', '/memory', { enabled: true })).status, 204);
  assert.equal((await call('PUT', '/memory/features', { reflection: true, people: true })).status, 204);
  const { id } = same('start_conversation', 201, await (await call('POST', '/conversations')).json()) as any;
  const client = randomUUID();
  const sent = await call('POST', `/conversations/${id}/turns`, { client_message_id: client, input: '我住在成都' });
  assert.equal(sent.status, 202);
  same('send', 202, await sent.json());
  let history: any;
  do history = await get('history', `/conversations/${id}/turns`);
  while (!history.replies.length);
  assert.equal(history.replies[0].client_message_id, client);
  assert.equal(history.replies[0].tone, 'warm');
  const { reply_id } = history.replies[0];
  same('feedback', 200, await (await call('PUT', `/replies/${reply_id}/feedback`, { category: 'wrong_tone' })).json());
  await get('history', `/conversations/${id}/turns`);
  const ticket = same('speech_ticket', 200, await (await call('POST', `/speech/${reply_id}`)).json()) as any;
  const audio = await call('GET', `/audio/${ticket.id}`);
  assert.equal(audio.headers.get('Content-Type'), 'audio/wav');
  assert.ok((await audio.arrayBuffer()).byteLength > 10_000);
  assert.equal((await call('POST', '/people', { name: '小周', relation: 'friend' })).status, 201);
  const { facts, candidates } = await get('memory', '/memory');
  assert.equal(facts[0].value, '成都');
  assert.ok(candidates.some((item: any) => item.kind === 'person'));
  for (const [name, path] of [
    ['logins', '/sessions'],
    ['conversations', '/conversations'],
    ['channels', '/channels'],
    ['devices', '/devices'],
    ['complaints', '/complaints']
  ] as const)
    await get(name, path);
  same(
    'complain',
    201,
    await (await call('POST', '/complaints', { kind: 'complaint', category: 'other', text: '试一下' })).json()
  );
  await get('complaints', '/complaints');
  same('export', 202, await (await call('POST', '/exports')).json());
  const plan = same(
    'preview_deletion',
    200,
    await (await call('POST', '/deletions/preview', { key: 'all' })).json()
  ) as any;
  const removed = await call('POST', '/deletions', { key: 'all', revision: plan.revision });
  const receipt = same('delete', 201, await removed.json()) as any;
  assert.equal(removed.headers.get('set-cookie'), null);
  const user = (await (await call('GET', '/conversations')).json()).error;
  assert.equal(user, 'signed_out');
  assert.ok(receipt.proof);
});

test('602.7 · 每种失败都有固定的代码，写明能不能重试；重发只保存一次', async t => {
  const { origin, engine, account, minimum } = await deviceLab(t);
  const mine = await account();
  const { call, headers, refresh } = await mine.phone();
  const failed = async (response: Promise<Response>, status: number, error: string, retry = false) => {
    const answer = await response;
    assert.deepEqual([answer.status, await answer.json()], [status, { error, retry }]);
  };
  const { id } = await (await call('POST', '/conversations')).json();
  const say = (input: string, client = randomUUID()) =>
    call('POST', `/conversations/${id}/turns`, { client_message_id: client, input });
  await failed(say('字'.repeat(2001)), 413, 'too_long');
  // 只有录音那个地址能收大的，名字像也不行。
  for (const [method, path] of [
    ['PUT', '/sessions/transcribe'],
    ['PUT', '/devices/transcribe'],
    ['POST', '/people/transcribe']
  ])
    await failed(call(method, path, { note: '字'.repeat(70_000) }), 413, 'too_long');
  await failed(say('   '), 400, 'invalid_request');
  await failed(
    call('POST', `/conversations/${id}/turns`, { client_message_id: 'x', input: '你好' }),
    400,
    'invalid_request'
  );
  await failed(call('POST', `/conversations/${id}/turns`, { note: '字'.repeat(70_000) }), 413, 'too_long');
  await failed(call('GET', `/conversations/${randomUUID()}/turns`), 404, 'not_found');
  await failed(call('GET', '/model'), 404, 'not_found');
  await failed(call('POST', '/login', { user: mine.name, password: 'not-this-one' }), 403, 'wrong_password');
  await failed(call('POST', '/login', { user: mine.name, password: mine.password, register: true }), 409, 'name_taken');
  await failed(call('GET', '/memory', undefined, { Authorization: 'Bearer nothing' }), 401, 'signed_out');
  await failed(call('GET', '/memory', undefined, { 'X-Momo-App': 'web/1.0.0' }), 400, 'invalid_request');
  // 网页的 Cookie 在这里不管用。
  const { 'X-Momo-App': app } = headers;
  const cookie = 'momo_local_session=anything';
  await failed(fetch(`${origin}/api/v1/memory`, { headers: { 'X-Momo-App': app!, cookie } }), 401, 'signed_out');
  const sound = Buffer.from(Float32Array.from(babble(500, 16_000), x => x / 32768).buffer);
  const record = (body: Uint8Array<ArrayBuffer>, type = 'application/octet-stream') =>
    fetch(`${origin}/api/v1/transcribe`, { method: 'POST', headers: { ...headers, 'Content-Type': type }, body });
  assert.deepEqual(await (await record(sound)).json(), { text: '今天天气不错' });
  await failed(record(sound.subarray(0, 5)), 422, 'invalid_audio');
  await failed(record(new Uint8Array(6_000_000)), 413, 'too_long');
  // 当天的额度用完。
  const { transcribe } = engine;
  engine.transcribe = async () => {
    throw new Denied(429);
  };
  await failed(record(sound), 429, 'limit_reached');
  // 同时转第三段不是当天用完了，过几秒再发就行。录音很大也要收得到答复，不能只看到连接断开。
  const release = Promise.withResolvers<void>();
  // Also when something above fails, or nothing ever ends.
  t.after(() => release.resolve());
  let hearing = 0;
  engine.transcribe = async () => {
    hearing++;
    await release.promise;
    return { text: '听到了' };
  };
  const both = [record(sound), record(sound)];
  await until(() => hearing === 2, 30_000);
  await failed(record(new Uint8Array(90 * 16_000 * 4)), 503, 'busy', true);
  release.resolve();
  for (const response of both) assert.deepEqual(await (await response).json(), { text: '听到了' });
  engine.transcribe = transcribe;
  // 服务器忙的时候没收到回应，用同一个编号再发。
  const client = randomUUID();
  const { transaction } = engine.db;
  engine.db.transaction = () => Promise.reject(new Error('too many connections'));
  await failed(say('我刚跑完步', client), 503, 'busy', true);
  engine.db.transaction = transaction;
  assert.deepEqual([(await say('我刚跑完步', client)).status, (await say('我刚跑完步', client)).status], [202, 202]);
  assert.equal((await mine.query(sql`select 1 from turns where input='我刚跑完步'`)).length, 1);
  await failed(say('换了内容', client), 409, 'changed');
  for (let i = 0; i < 12; i++) await call('POST', '/login', { user: 'nobody-here', password: 'not-this-one' });
  await failed(call('POST', '/login', { user: 'nobody-here', password: 'not-this-one' }), 429, 'too_many', true);
  // 不再支持的版本：所有接口都是同一个答复，网页照常导出和删除。
  minimum.set('android', '1.0.1');
  await failed(call('GET', '/conversations'), 426, 'app_outdated');
  await failed(call('POST', '/login/refresh', { refresh }), 426, 'app_outdated');
  await failed(call('GET', '/conversations', undefined, { 'X-Momo-App': 'android/1.0.0' }), 426, 'app_outdated');
  assert.equal((await call('GET', '/conversations', undefined, { 'X-Momo-App': 'android/1.0.1' })).status, 200);
  assert.equal((await call('GET', '/conversations', undefined, { 'X-Momo-App': 'ios/1.0.0' })).status, 200);
  assert.equal((await mine.request('/exports', 'POST')).status, 202);
  assert.equal((await mine.request('/deletions/preview', 'POST', { key: 'all' })).status, 200);
});

test('604 · 客户端走了，等通知的那条就停下，不管它是怎么要的', async t => {
  let watching = 0;
  const { origin, account, engine } = await deviceLab(t);
  const { phone } = await account();
  const { call, headers } = await phone();
  const { id } = await (await call('POST', '/conversations')).json();
  // 每条等通知的连接登记一个监听，走了就要撤掉。
  const listening = () => [...engine.commitListeners.values()].reduce((sum, group) => sum + group.size, 0);
  const path = `/api/v1/conversations/${id}/events`;
  for (const [method, extra] of [
    ['GET', {}],
    ['GET', { Connection: 'Upgrade', Upgrade: 'websocket' }],
    ['HEAD', {}]
  ] as const) {
    const { hostname, port } = new URL(origin);
    const asked = httpRequest({ hostname, port, path, method, headers: { ...headers, ...extra } });
    asked.on('error', () => {});
    asked.end();
    await delay(300);
    watching = Math.max(watching, listening());
    asked.destroy();
    for (let i = 0; i < 20 && listening(); i++) await delay(100);
    assert.equal(listening(), 0, `${method} ${JSON.stringify(extra)}`);
  }
  assert.equal(watching, 1);
});

test('614.5 · 崩溃报告只收位置，带文字的不收；日志里没有账号', async t => {
  const { account } = await deviceLab(t);
  const { phone, name } = await account();
  const { call } = await phone();
  const lines: string[] = [];
  t.after(captureLog((_, line) => void lines.push(line)));
  const crash = {
    app: 'ios/1.0.0',
    at: '2026-12-24T00:00:00.000Z',
    system: 'ios 27.1',
    phone: 'iPhone18,1',
    error: 'TypeError',
    frames: ['send main.jsbundle:1:20481']
  };
  assert.equal((await call('POST', '/crashes', crash)).status, 204);
  assert.equal((await call('POST', '/crashes', { ...crash, message: '我住在成都' })).status, 400);
  assert.equal((await call('POST', '/crashes', { ...crash, frames: ['我住在成都 a.js:1:1'] })).status, 400);
  const [line, ...others] = lines.filter(line => line.includes('app_crash'));
  assert.equal(others.length, 0);
  assert.equal(JSON.parse(line).place, crash.frames[0]);
  assert.ok(!line.includes(name) && !line.includes('成都'));
});

test('602.5 · 运营者改了最低版本，几秒内生效，不用重新部署；读不到时不当成没有限制', async t => {
  const { db } = await deviceLab(t);
  // 接口的数据库角色只能读这张表。
  await assert.rejects(db.execute(sql`insert into app_versions(platform,minimum) values ('ios','9.0.0')`));
  const rows = [{ platform: 'ios', minimum: '1.2.0' }];
  let down = false;
  const execute = async () => {
    if (down) throw new Error('down');
    return { rows: [...rows] };
  };
  const minimum = minimumVersions({ execute } as unknown as typeof db, 50);
  assert.equal(await minimum('ios'), '1.2.0');
  assert.equal(await minimum('android'), undefined);
  rows[0]!.minimum = '1.3.0';
  assert.equal(await minimum('ios'), '1.2.0');
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(await minimum('ios'), '1.3.0');
  down = true;
  await new Promise(resolve => setTimeout(resolve, 60));
  await assert.rejects(minimum('ios'), /down/);
  down = false;
  assert.equal(await minimum('ios'), '1.3.0');
  await minimumVersions(db)('ios');
});

test('609.3 · 手表用手机给的码登录：答复和文档写的一样，拒绝时有自己的代码，没同意新说明的照样不能发消息', async t => {
  const { account } = await deviceLab(t, {
    server: { idleMs: 86_400_000, maxMs: 86_400_000 },
    prepare: engine => void (engine.hosted = true)
  });
  const phone = await (await account()).phone();
  const { call } = phone;
  let { refresh } = phone;
  const give = async () => {
    const answer = same('handoff', 201, await (await call('POST', '/sessions/handoff', { refresh })).json()) as any;
    ({ refresh } = answer.tokens);
    return answer;
  };
  const { code } = await give();
  // No login of its own yet, and one that comes along by mistake does not matter.
  const app = { 'X-Momo-App': 'ios/0.1.0' };
  const login = (code: string, more = {}) =>
    call('POST', '/login/handoff', { code, clientName: 'Apple Watch', ...more }, app);
  const watch = same('handoff_login', 200, await (await login(code)).json()) as any;
  const logins = same('logins', 200, await (await call('GET', '/sessions')).json()) as any[];
  assert.deepEqual(
    logins.filter(({ id }) => id === watch.login).map(({ client, name }) => [client, name]),
    [['ios', 'Apple Watch']]
  );
  const failed = async (response: Promise<Response>, status: number, error: string) => {
    const answer = await response;
    assert.deepEqual([answer.status, await answer.json()], [status, { error, retry: false }]);
  };
  await failed(login(code), 403, 'handoff_refused');
  await failed(login('1234'), 400, 'invalid_request');
  await failed(login((await give()).code, { register: true }), 400, 'invalid_request');
  await failed(call('POST', '/sessions/handoff', { refresh: 'nothing' }), 401, 'signed_out');
  await failed(call('POST', '/sessions/handoff'), 400, 'invalid_request');
  // What every login of this account is told, this one is told too (MOMO-US-503).
  const mine = { ...app, Authorization: `Bearer ${watch.access}` };
  assert.equal((await (await call('GET', '/conversations', undefined, mine)).json()).agreed, false);
  const { id } = await (await call('POST', '/conversations', undefined, mine)).json();
  await failed(
    call('POST', `/conversations/${id}/turns`, { client_message_id: randomUUID(), input: '你好' }, mine),
    403,
    'notice_needed'
  );
  // An app shows the notice it was built with. What it says to this has to lead out of there, and trying again does not.
  await failed(call('POST', '/notice', { version: '2026-12-24' }, mine), 403, 'notice_changed');
});
