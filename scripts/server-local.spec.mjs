import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { text } from 'node:stream/consumers';
import test from 'node:test';

// MOMO-US-401: what the local run says and leaves alone when it cannot start. Docker is a stand-in that writes down
// what it was asked, so nothing real is started or stopped.
async function listen(t) {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return server.address().port;
}
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  return port;
}
async function run(t, args, { info = 0, ports = {} } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'momo-server-local-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const asked = join(directory, 'asked');
  const docker = join(directory, 'docker');
  writeFileSync(docker, `#!/bin/sh\necho "$@" >> '${asked}'\n[ "$1" = info ] && exit ${info}\nexit 1\n`);
  chmodSync(docker, 0o755);
  const names = ['WEB', 'API', 'WORKER', 'FAKE', 'ADMIN_WEB', 'ADMIN_API'].map(name => `MOMO_${name}_PORT`);
  const open = Object.fromEntries(await Promise.all(names.map(async name => [name, String(await freePort())])));
  const child = spawn(process.execPath, [join(import.meta.dirname, 'server-local.mjs'), ...args], {
    env: { ...process.env, ...open, ...ports, PATH: `${directory}${delimiter}${process.env.PATH}` }
  });
  const [stdout, stderr, [code]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, 'exit')]);
  return { code, printed: stdout + stderr, asked: existsSync(asked) ? readFileSync(asked, 'utf8') : '' };
}

test('401 · 端口被占用时说明是哪个，不碰数据库，第二次启动不会停掉第一次的', async t => {
  const taken = String(await listen(t));
  const { code, printed, asked } = await run(t, ['--fake'], { ports: { MOMO_API_PORT: taken } });
  assert.equal(code, 1);
  assert.match(printed, new RegExp(`端口 ${taken} 已经被占用`));
  assert.equal(asked, '');
});

test('401 · Docker 没打开、服务没在运行、命令写错时各说清楚，退出码不是 0，没有英文堆栈', async t => {
  const closed = await run(t, ['--fake'], { info: 1 });
  assert.match(closed.printed, /请先打开 Docker Desktop/);
  assert.equal(closed.asked, 'info\n');
  const early = await run(t, ['account', 'xiaoyu']);
  assert.match(early.printed, /服务没有在运行/);
  const wrong = await run(t, ['start']);
  assert.match(wrong.printed, /^用法：/);
  for (const { code, printed } of [closed, early, wrong]) {
    assert.equal(code, 1);
    assert.doesNotMatch(printed, /\n\s+at |Error:/);
  }
});

test('401 · 试跑还开着时不删数据库', async t => {
  const taken = String(await listen(t));
  const { code, printed, asked } = await run(t, ['reset'], { ports: { MOMO_API_PORT: taken } });
  assert.equal(code, 1);
  assert.match(printed, /请先在那个终端按 Ctrl\+C/);
  assert.equal(asked, 'info\n');
});
