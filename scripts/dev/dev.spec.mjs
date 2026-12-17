import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { test } from 'node:test';
import { readJson } from '../workspace.mjs';
import { address, backends, host, pages, panelUrl, web } from './config.mjs';
import { dashboard } from './dashboard.mjs';
import { available, reuseSite } from './ports.mjs';
import { checkHttp } from './services.mjs';
import { openDashboard, waitForServices } from './start.mjs';

async function listen(t, server) {
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => server[Symbol.asyncDispose]());
  return server.address().port;
}

test('Nx、编辑器和调试面板使用同一启动入口与端口', () => {
  const { targets, name } = readJson('project.json');
  const { dev } = targets;
  assert.equal(dev.continuous, true);
  assert.equal(dev.cache, false);
  assert.equal(dev.readyWhen.url, panelUrl);
  assert.equal(targets['dev-stack'].options.env.COMPOSE_PROJECT_NAME, 'aiao-ember');
  assert.ok(readJson('package.json').scripts.dev.startsWith(`nx dev ${name}`));
  const [launch, chat] = readJson('.vscode/launch.json').configurations;
  assert.equal(new RegExp(launch.serverReadyAction.pattern).exec(`Ember 本地调试面板已就绪 ${panelUrl}`)[1], panelUrl);
  assert.equal(chat.url, `${address(web)}/chat`);
  const html = readFileSync(new URL('dashboard.html', import.meta.url), 'utf8');
  for (const link of [chat.url, address(web) + web.path, address(pages) + pages.path])
    assert.ok(html.includes(`href="${link}"`));
});

test('空闲端口启动新进程，已有服务必须匹配 Ember 站点和构建模式', async t => {
  assert.equal(await reuseSite({ ...web, port: 0 }), false);
  let html = '<html>other</html>';
  const port = await listen(
    t,
    createServer((_, res) => res.end(html))
  );
  assert.equal(await available(port), false);
  await assert.rejects(reuseSite({ ...web, port }), /端口.*已被占用/);
  const marker = '<meta name="application-name" content="Ember">';
  html = marker + '<script src="/@vite/client"></script>';
  assert.ok(await reuseSite({ ...web, port }));
  await assert.rejects(reuseSite({ ...pages, port }), /Wrangler/);
  html = marker + '<script src="/assets/app.js"></script>';
  assert.ok(await reuseSite({ ...pages, port }));
  await assert.rejects(reuseSite({ ...web, port }), /Vite/);
});

test('HTTP 200 但未就绪和重定向均不算通过', async t => {
  let mode = 'pending';
  const port = await listen(
    t,
    createServer((req, res) => {
      if (mode === 'redirect' && req.url === '/health/ready') res.writeHead(302, { location: '/fallback' });
      res.end(JSON.stringify({ ready: mode !== 'pending' }));
    })
  );
  const api = { ...backends[0], port };
  assert.equal((await checkHttp(api)).ready, false);
  mode = 'redirect';
  assert.equal((await checkHttp(api)).ready, false);
  mode = 'ready';
  assert.equal((await checkHttp(api)).ready, true);
});

test('服务及迁移全部就绪才放行，失败和取消可退出', async () => {
  const controller = new AbortController();
  const snapshot = { checks: [{ id: 'api', ready: false }], migrated: false };
  const wait = () => waitForServices(controller.signal, async () => snapshot, 0);
  await assert.rejects(wait(), /api、migrate/);
  snapshot.checks[0].ready = true;
  await assert.rejects(wait(), /migrate/);
  snapshot.migrated = true;
  await wait();
  controller.abort(new Error('服务退出'));
  await assert.rejects(wait(), /服务退出/);
});

test('自动打开能关闭，开启时仅打开本机面板一次', async () => {
  const calls = [];
  const open = async (command, args) => calls.push([command, args]);
  await openDashboard(false, open);
  await openDashboard(true, open);
  assert.equal(calls.length, 1);
  assert.ok(calls[0][1].includes(panelUrl));
});

test('面板文件使用白名单，拒绝陌生 Host 和跨站请求，读状态不会触发联调', async t => {
  let count = 0;
  const port = await listen(
    t,
    dashboard({
      inspect: async () => ({ migrated: true, checks: [] }),
      runProbe: async () => ({ count: ++count })
    })
  );
  const origin = address({ port });
  const home = await fetch(origin);
  assert.equal(home.headers.get('cache-control'), 'no-store');
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await home.text(), /本地调试面板/);
  for (const path of ['/panel.mjs', '/panel.css', '/config.mjs', '/ember.svg', '/docs', '/status']) {
    assert.equal((await fetch(origin + path)).status, 200);
  }
  for (const path of ['/package.json', '/dashboard.mjs', '/probe', '/../.env'])
    assert.equal((await fetch(origin + path)).status, 404);
  const [foreignHost] = await once(get(origin, { headers: { host: 'example.test' } }), 'response');
  foreignHost.resume();
  assert.equal(foreignHost.statusCode, 403);
  const post = headers => fetch(origin + '/probe', { method: 'POST', headers });
  for (const headers of [{}, { origin }, { origin: 'https://example.test', 'x-ember-dev': 'probe' }])
    assert.equal((await post(headers)).status, 403);
  assert.equal(count, 0);
  assert.deepEqual(await (await post({ origin, 'x-ember-dev': 'probe' })).json(), { count: 1 });
});
