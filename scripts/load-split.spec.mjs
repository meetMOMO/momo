import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { localRouter } from './load-handoff.mjs';
import { controlPath, splitConfig, splitController, validateClient, validateNotices } from './load-split.mjs';

const env = { EMBER_LAB_PORT: '49861', EMBER_LAB_KEY: 'e'.repeat(64), EMBER_LAB_SITE: 'test-server' };
const config = { ...splitConfig(env), port: 0 };
const start = { location: 'test-client', web: config.web, bench: config.bench };
const build = `sha256:${'a'.repeat(64)}`;
const ids = Array.from({ length: 10 }, () => randomUUID());
function notices(n) {
  return ids.map((id, i) => ({
    id,
    opens: n === 5 ? 1 : 1 + (i % 2),
    revision: n,
    changedMs: n === 5 ? null : 200 + i
  }));
}
const phase = n => (n === 15 ? {} : { notices: notices(n) });
function sample() {
  return {
    rows: Array.from({ length: 200 }, (_, i) => ({
      id: `memory-${i % 10}-${Math.floor(i / 10) + 1}`,
      reply: randomUUID(),
      outcome: 'normal',
      elapsed: i,
      length: 60
    })),
    client: Array(30).fill(1.5)
  };
}

test('204.3 · 分机模式要求有效的本地端口、一次性校验值及不含地址的站点代号', () => {
  assert.equal(splitConfig(env).port, 49861);
  for (const [key, bad] of Object.entries({
    EMBER_LAB_PORT: [undefined, '1023', '65536', '-1024', '04986', '8080/path', 1234],
    EMBER_LAB_KEY: [undefined, 'e'.repeat(63), 'g'.repeat(64), [env.EMBER_LAB_KEY]],
    EMBER_LAB_SITE: [undefined, '', '127.0.0.1', 'a/b', 'a'.repeat(49), ['host']]
  }))
    for (const value of bad) assert.throws(() => splitConfig({ ...env, [key]: value }));
});

test('204.3 · 不接受遗漏、重复、错位的客户端计时和多余正文，保留真实失败轮次', () => {
  const data = sample();
  data.rows[1] = { id: data.rows[1].id, outcome: 'timeout', elapsed: 8001, late: true };
  validateClient(data);
  for (const change of [
    d => d.rows.pop(),
    d => d.client.pop(),
    d => d.client.push(1),
    d => (d.client[0] = -1),
    d => (d.rows[2].id = d.rows[0].id),
    d => (d.rows[2].reply = d.rows[0].reply),
    d => ([d.rows[0], d.rows[10]] = [d.rows[10], d.rows[0]]),
    d => (d.rows[0].reply = [d.rows[0].reply]),
    d => (d.rows[0].elapsed = 0.5),
    d => (d.rows[0].length = -1),
    d => (d.rows[0].outcome = 'unknown'),
    d => (d.rows[1].late = 1),
    d => (d.rows[1].reply = 'text'),
    d => (d.rows[0].body = 'text'),
    d => (d.text = 'text')
  ]) {
    const invalid = structuredClone(data);
    change(invalid);
    assert.throws(() => validateClient(invalid));
  }
});

async function fixture(t, onRound = async () => {}) {
  const forwarded = [];
  const api = createServer((req, res) => {
    forwarded.push(req.url);
    res.end('ok');
  });
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    api.close();
    api.closeAllConnections();
  });
  const controller = splitController(config, build, 3000);
  const router = await localRouter(api.address(), api.address(), controller);
  t.after(() => router.close());
  const result = controller.wait(onRound).catch(error => error);
  async function post(step, body = {}, key = config.key) {
    const response = await fetch(router.url + step, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ember-lab': key },
      body: JSON.stringify(body)
    });
    const text = await response.text();
    if (response.ok) assert.deepEqual(JSON.parse(text), { build });
    else assert.equal(text, '');
    return response.status;
  }
  return {
    result,
    forwarded,
    url: router.url,
    post,
    step: (action, body, key) => post(controlPath + action, body, key)
  };
}

test('204.3 · 候选镜像按完整摘要核对，服务端或客户端指定了其他版本时均不能开始压测', async t => {
  const other = `sha256:${'a'.repeat(63)}b`;
  const pinned = value => splitConfig({ ...env, EMBER_LAB_BUILD: value });
  for (const invalid of ['', 'a'.repeat(12), 'dev', `${build}0`, [build], null])
    assert.throws(() => pinned(invalid), /SHA256/);
  assert.equal(pinned(build.slice(7)).expectedBuild, build);
  assert.throws(() => splitController(pinned(other), build), /候选构建/);
  assert.doesNotThrow(() => splitController(pinned(build), build));
  for (const expectedBuild of [other, 'dev', null]) {
    const { step, result, forwarded } = await fixture(t);
    assert.equal(await step('start', { ...start, expectedBuild }), 400);
    assert.match((await result).message, /阶段 start/);
    assert.deepEqual(forwarded, []);
  }
  const { step, result } = await fixture(t);
  assert.equal(await step('start', { ...start, expectedBuild: build }), 200);
  for (const n of [5, 10, 15]) assert.equal(await step(n, phase(n)), 200);
  assert.equal(await step('finish', sample()), 200);
  assert.equal((await result).sites.clientExpectedBuild, build);
});

test('204.3 · 分机仅按顺序切换，控制消息与校验值不转发到 API', async t => {
  const calls = [];
  const { url, step, post, result, forwarded } = await fixture(t, async (n, receipts) => {
    calls.push([n, receipts]);
  });
  assert.equal(await (await fetch(url + '/health/live')).text(), 'ok');
  assert.equal((await fetch(url + controlPath + 'start')).status, 403);
  assert.equal(await post('/api/chat/login'), 404);
  assert.equal(await post('/__ember_handoff'), 404);
  assert.equal(await step('start', start, 'wrong'), 403);
  assert.equal(await step('5'), 409);
  assert.equal(await step('start', start), 200);
  assert.equal(await step('start', start), 409);
  assert.equal(await step('5?extra'), 409);
  assert.equal(await step('10'), 409);
  for (const n of [5, 10, 15]) assert.equal(await step(n, phase(n)), 200);
  const data = sample();
  assert.equal(await step('finish', data), 200);
  assert.equal(await step('finish', data), 409);
  assert.deepEqual(await result, {
    ...data,
    sites: { client: start.location, server: config.location, webChatSHA256: start.web, benchSHA256: start.bench }
  });
  assert.deepEqual(calls, [
    [5, notices(5)],
    [10, notices(10)],
    [15, undefined]
  ]);
  assert.deepEqual(forwarded, ['/health/live']);
});

test('204.3 · 版本不一致、额外数据、请求过大及主动中止均结束本次演练', async t => {
  for (const bad of [{ web: 'wrong' }, { bench: 'wrong' }, { extra: 'text' }, { location: 'a'.repeat(66000) }]) {
    const { step, result } = await fixture(t);
    assert.equal(await step('start', { ...start, ...bad }), 400);
    assert.match((await result).message, /阶段 start/);
  }
  const { step, result } = await fixture(t);
  assert.equal(await step('start', start), 200);
  for (const n of [5, 10]) assert.equal(await step(n, phase(n)), 200);
  assert.equal(await step('abort'), 400);
  assert.match((await result).message, /未通过/);
  assert.equal(await step('15'), 409);
});

test('204.3 · 未收到分机数据时按时中止，阶段执行失败时不生成测量结果', async t => {
  await assert.rejects(
    splitController(config, 'build', 5).wait(async () => {}),
    /超时/
  );
  const { step, result } = await fixture(t, async () => {
    throw Error('phase failed');
  });
  assert.equal(await step('start', start), 200);
  assert.equal(await step('5', phase(5)), 400);
  assert.match((await result).message, /阶段 5/);
});

test('204.3 · 拒绝缺失、重复或附带正文的通知，切换后必须收到更新', async t => {
  for (const change of [
    rows => rows.pop(),
    rows => (rows[0].id = rows[1].id),
    rows => (rows[0].id = 'not-an-id'),
    rows => (rows[0].opens = 0),
    rows => (rows[0].revision = -1),
    rows => (rows[0].changedMs = null),
    rows => (rows[0].changedMs = -5),
    rows => (rows[0].text = 'forbidden')
  ]) {
    const rows = notices(10);
    change(rows);
    assert.throws(() => validateNotices(rows, 10));
  }
  const { step, result } = await fixture(t);
  assert.equal(await step('start', start), 200);
  assert.equal(await step('5', phase(5)), 200);
  assert.equal(await step('10', phase(5)), 400);
  assert.match((await result).message, /阶段 10/);
});

async function streams(t) {
  const responses = new Map();
  const api = createServer((req, res) => {
    if (req.method === 'POST') return res.writeHead(202).end();
    const id = req.url.split('/').at(-2);
    responses.set(id, res);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=UTF-8' });
    res.write(': connected\n\n');
  });
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  const router = await localRouter(api.address(), api.address());
  t.after(() => {
    router.close();
    api.close();
    api.closeAllConnections();
  });
  for (let i = 0; i < 60; i++) await (await fetch(`${router.url}/api/test/turns`, { method: 'POST' })).text();
  const readers = new Map();
  async function open(id) {
    const response = await fetch(`${router.url}/api/chat/conversations/${id}/events`);
    readers.set(id, response);
  }
  async function end(id) {
    responses.get(id).end();
    await readers.get(id).text();
  }
  for (const id of ids) await open(id);
  return { router, open, end };
}

const versions = n => Object.fromEntries(ids.map(id => [id, n]));
test('204.3 · 只收到过 HTTP 200 的已关闭连接不能算入切换时活跃的订阅', async t => {
  const { router, end } = await streams(t);
  await Promise.all(ids.map(end));
  assert.throws(() => router.drain(notices(5), versions(5)), /active subscriptions/);
  assert.throws(() => router.results(), /missing notification/);
});

test('204.3 · 按连接和浏览器逐条核对新版本，响应头、旧版本与未重连均不足以证明恢复', async t => {
  const { router, open, end } = await streams(t);
  assert.deepEqual(router.drain(notices(5), versions(5)).subscriptionsAtDrain, [5, 5]);
  for (let i = 1; i < 10; i += 2) {
    await end(ids[i]);
    await open(ids[i]);
  }
  assert.throws(() => router.results(), /missing notification/);
  const stale = notices(10);
  stale[1].revision = 5;
  assert.throws(() => router.confirm(stale, versions(10)), /committed revision/);
  assert.throws(() => router.confirm(stale, { ...versions(10), [ids[1]]: 5 }), /post-drain change/);
  const retained = notices(10);
  retained[1].opens = 1;
  assert.throws(() => router.confirm(retained, versions(10)), /reopen/);
  assert.throws(() => router.results(), /missing notification/);
  router.confirm(notices(10).toReversed(), versions(10));
  const result = router.results();
  assert.equal(result.revisionsConfirmed, 10);
  assert.equal(result.subscriptionsRecovered, 5);
  assert.equal(result.firstNewChangeMs, 209);
});
