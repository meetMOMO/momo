import { queueSignals } from './load-samples.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { laboratory } from './lab.mjs';
async function eventually(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await wait(150);
  }
  throw new Error(`timeout: ${check.toString().slice(0, 90)}`);
}
await laboratory(async ({ start, docker, compose, psql }) => {
  const previous = process.env.MOMO_PREVIOUS_IMAGE ?? 'momo:rollback-v1';
  if (!docker(['image', 'ls', '--quiet', previous]))
    docker(['build', '--build-arg', 'MOMO_EVENT_FORMAT=1', '-t', previous, '.']);
  const old = await start('api', [], 'old-api', previous);
  const api = await start('api');
  const image = id => docker(['inspect', '-f', '{{.Image}}', id]);
  const stats = { old: image(old.id), candidate: image(api.id) };
  const watcher = compose('run', '-d', '--no-deps', 'queue-watch');
  assert.equal(image(watcher), stats.candidate);
  const independent = () => queueSignals(watcher).at(-1);
  await eventually(() => independent()?.active === '');
  assert.notEqual(stats.old, stats.candidate);
  let cookie = '';
  async function call(server, path, method = 'GET', payload) {
    return fetch(`${server.url}/api/chat${path}`, {
      method,
      headers: { cookie, 'Content-Type': 'application/json', 'X-Momo': 'chat' },
      body: payload && JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });
  }
  const login = await call(old, '/login', 'POST', { user: 'synthetic-a', password: 'local-a' });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];
  const { id } = await (await call(api, '/conversations', 'POST')).json();
  const path = `/conversations/${id}`;
  assert.equal((await call(api, '/memory', 'PUT', { enabled: true })).status, 204);
  const history = async server => {
    const res = await call(server, path + '/turns');
    assert.equal(res.status, 200);
    return res.json();
  };
  const send = async (server, input = '我在找房') => {
    const key = randomUUID();
    const res = await call(server, path + '/turns', 'POST', { input, client_message_id: key });
    assert.equal(res.status, 202);
    return key;
  };
  const health = async (service, endpoint) =>
    (await fetch(`${service.url}/health/${endpoint}`, { signal: AbortSignal.timeout(5000) })).status;
  const pending = () => JSON.parse(psql('select queue_health()'));
  const first = await send(old);
  await eventually(async () => (await history(api)).replies.length === 1);
  assert.equal(psql('select schema_version from outbox'), '1');
  const worker = await start('worker');
  await eventually(() => pending().waiting === 0);
  docker(['stop', worker.id]);
  for (let n = 0; n < 14; n++) await send(api);
  await eventually(() => pending().waiting === 14);
  assert.equal(psql('select count(*) from outbox where schema_version=2'), '14');
  await eventually(() => pending().oldest >= 3);
  await eventually(() => independent()?.active === 'backlog');
  stats.peak = pending();
  const started = Date.now();
  const w1 = await start('worker', [], 'v1', previous);
  const w2 = await start('worker', [], 'v2');
  await eventually(() => pending().waiting === 0);
  stats.drainMs = Date.now() - started;
  assert.equal(psql("select count(*) from outbox where state='done' and claim_no=1"), '15');
  assert.equal(psql("select count(*) from memory_items where kind='fact' and state='confirmed'"), '15');
  const signals = () => queueSignals(w1.id);
  await eventually(() => signals().some(row => row.active.includes('backlog')) && signals().at(-1).active === '');
  stats.alerts = signals();
  await eventually(() => independent()?.active === '');
  const liveAlerts = () => docker(['exec', w2.id, 'node', 'apps/worker/dist/operations.js', 'status']);
  assert.doesNotMatch(liveAlerts(), /backlog/);
  stats.connectionSample = Number(psql("select count(*) from pg_stat_activity where datname='momo'"));
  stats.resources = docker([
    'stats',
    '--no-stream',
    '--format',
    '{{.CPUPerc}} {{.MemUsage}}',
    api.id,
    w1.id,
    w2.id
  ]).split('\n');
  assert.equal((await history(old)).replies[0].client_message_id, first);
  docker(['stop', old.id]);
  const services = [api, w1, w2];
  compose('stop', 'postgres');
  try {
    for (const client of services) {
      assert.equal(await health(client, 'live'), 200);
      assert.equal(await health(client, 'ready'), 503);
    }
    assert.equal((await call(api, path + '/turns')).status, 503);
    await eventually(() => independent()?.active === 'unavailable');
    assert.equal(independent().waiting, undefined);
  } finally {
    const since = Date.now();
    compose('up', '-d', '--no-recreate', '--wait', 'postgres');
    await eventually(async () => (await health(api, 'ready')) === 200);
    stats.recoveryMs = Date.now() - since;
  }
  for (const client of services) assert.equal(await health(client, 'ready'), 200);
  await eventually(() => independent()?.active === '');
  stats.independentAlerts = queueSignals(watcher);
  assert.deepEqual(
    stats.independentAlerts.map(r => r.active),
    ['', 'backlog', '', 'unavailable', '']
  );
  await send(api);
  await eventually(() => psql("select count(*) from memory_items where kind='fact' and state='confirmed'") === '16');
  // Hold the receiver while the request is in flight, interrupt and verify no result after release.
  const reader = (await call(api, path + '/events')).body.getReader();
  await reader.read();
  compose('pause', 'mock');
  const incident = randomUUID();
  try {
    await send(api, '合成事件探测');
    await eventually(() => psql("select count(*) from call_attempts where outcome='started'") === '1');
    psql(`select stop_channel('${incident}','text','lab-1',array['delivery','isolation'])`);
    stats.incident = incident;
    stats.stopped = psql(`select stopped_at from channel_incidents where id='${incident}'`);
    assert.equal((await call(api, path + '/turns')).status, 503);
    assert.equal((await call(api, path + '/events')).status, 503);
    assert.equal(
      (await call(api, path + '/turns', 'POST', { input: '停止', client_message_id: randomUUID() })).status,
      503
    );
    let closed = false;
    for (let i = 0; i < 6; i++) {
      const msg = await reader.read();
      if (msg.done || new TextDecoder().decode(msg.value).includes('unavailable')) {
        closed = true;
        break;
      }
    }
    assert.ok(closed);
  } finally {
    compose('unpause', 'mock');
    await reader.cancel();
  }
  await wait(350);
  assert.equal(psql("select count(*) from turns where state='committed'"), '16');
  docker(['stop', api.id]);
  const rollback = await start('api', [], 'rolled-back', previous);
  stats.rollback = image(rollback.id);
  assert.equal(stats.rollback, stats.old);
  psql(`update channel_incidents set rolled_back_to='${stats.rollback}' where id='${incident}'`);
  assert.equal((await call(rollback, path + '/turns')).status, 503);
  const resume = (scope, cases, proof) => psql(`select resume_channel('${incident}','${scope}',${cases},'${proof}')`);
  assert.equal(resume('lab-1', "array['isolation']", 'drill'), 'f');
  assert.equal(resume('wrong', "array['isolation','delivery']", 'drill'), 'f');
  assert.equal(resume('lab-1', "array['isolation','delivery']", ''), 'f');
  assert.equal((await call(rollback, path + '/turns')).status, 503);
  assert.equal(resume('lab-1', "array['isolation','delivery']", 'synthetic-drill'), 't');
  assert.equal((await history(rollback)).replies.length, 16);
  await send(rollback);
  await eventually(async () => (await history(rollback)).replies.length === 17);
  stats.final = JSON.parse(liveAlerts()).alerts;
  console.log(JSON.stringify(stats));
});
