import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { asUser, sql } from '@meetmomo/momo-database';
import { captureLog } from '@meetmomo/momo-probe/log';
import { fixture } from './fixture.ts';

// 105 AC7 follow-up. A database wait past the 2 s statement budget reaches the client as the same generic 503
// a closed channel gives. The log must tell them apart without carrying the message, and a failed consent
// change must leave nothing half applied.
test('105.7 · 数据库等待超过语句预算返回 503，日志只记错误类别与代码，授权不半途生效', async t => {
  const { a, db } = await fixture(t);
  const logs: string[] = [];
  t.after(captureLog((_, line) => logs.push(line)));
  let held!: () => void;
  const locked = new Promise<void>(resolve => (held = resolve));
  let release!: () => void;
  const hold = new Promise<void>(resolve => (release = resolve));
  const holder = asUser(db, a.user, async tx => {
    await tx.execute(sql`select 1 from accounts where user_id=${a.user} for update`);
    held();
    await hold;
  });
  await locked;
  const response = await a.request('/memory', 'PUT', { enabled: true }).finally(release);
  await holder;
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'unavailable' });
  const [line, ...rest] = logs.map(row => JSON.parse(row));
  assert.deepEqual(rest, []);
  assert.deepEqual(
    { event: line.event, method: line.method, path: line.path },
    { event: 'request_failed', method: 'PUT', path: '/memory' }
  );
  assert.match(line.cause, /57014$/);
  assert.doesNotMatch(JSON.stringify(line), new RegExp(a.user));
  assert.deepEqual(await a.query(sql`select memory,memory_version from accounts`), [
    { memory: false, memory_version: 0 }
  ]);
  assert.equal((await a.request('/memory', 'PUT', { enabled: true })).status, 204);
  assert.equal(logs.length, 1);
});

test('105.7 · 请求格式错误与渠道拒绝是预期结果，不记失败日志', async t => {
  const { a } = await fixture(t);
  const logs: string[] = [];
  t.after(captureLog((_, line) => logs.push(line)));
  const response = await a.request('/memory', 'PUT', { enabled: 'yes' });
  assert.equal(response.status, 400);
  assert.deepEqual(logs, []);
});

// 306: voice routes log nothing, and that includes the speech switch and the reply audio ticket (the text-to-speech
// routes), not only transcription and the audio stream. Same stall as above: a non-Denied failure on each.
test('306 · 语音合成路由（开关与回复音频票据）的非拒绝失败也不记日志', async t => {
  const { a, db, engine } = await fixture(t);
  engine.channels.speech = true;
  const logs: string[] = [];
  t.after(captureLog((_, line) => logs.push(line)));
  let held!: () => void;
  const locked = new Promise<void>(resolve => (held = resolve));
  let release!: () => void;
  const hold = new Promise<void>(resolve => (release = resolve));
  const holder = asUser(db, a.user, async tx => {
    await tx.execute(sql`select 1 from accounts where user_id=${a.user} for update`);
    held();
    await hold;
  });
  await locked;
  const failed = await Promise.all([
    a.request('/speech', 'PUT', { enabled: true }),
    a.request('/speech/' + randomUUID(), 'POST')
  ]).finally(release);
  await holder;
  assert.deepEqual(
    failed.map(r => r.status),
    [503, 503]
  );
  assert.deepEqual(logs, []);
});
