import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { root } from '../workspace.mjs';
import { childEnv } from './child-env.mjs';
import { dashboard } from './dashboard.mjs';
import { reuseSite } from './ports.mjs';
import { address, host, panelPort, panelUrl, sites } from './config.mjs';
import { startOllama } from './ollama.mjs';
import { status } from './services.mjs';
import { startVoice } from './voice.mjs';

export async function openDashboard(enabled = process.env.MEETMOMO_DEV_OPEN !== 'false', launch = promisify(execFile)) {
  if (!enabled) return;
  const opener = { darwin: 'open', linux: 'xdg-open', win32: 'rundll32' }[process.platform];
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', panelUrl] : [panelUrl];
  await launch(opener, args, { timeout: 10000, env: childEnv() });
}

// Each owned frontend gets its own process group, including pnpm and workerd.
export function serve(site, controller, launch = spawn) {
  const windows = process.platform === 'win32';
  const args = site.id === 'web' ? ['vite'] : ['wrangler', 'pages', 'dev', '--ip', host];
  const child = launch('pnpm', ['--dir', 'apps/web', 'exec', ...args, '--port', String(site.port)], {
    cwd: root,
    env: childEnv(),
    detached: !windows,
    shell: windows,
    stdio: ['ignore', 'inherit', 'inherit']
  });
  child.once('error', error => controller.abort(error));
  child.once('exit', (code, signal) => controller.abort(new Error(`${site.name} 提前退出 (${signal ?? code})`)));
  controller.signal.addEventListener(
    'abort',
    () => {
      if (!child.pid) return;
      if (windows) return execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { env: childEnv() }, () => {});
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if (error.code !== 'ESRCH') console.warn(error.message);
      }
    },
    { once: true }
  );
}

export async function waitForServices(signal, inspect = status, timeout = 60000) {
  const until = Date.now() + timeout;
  for (;;) {
    signal.throwIfAborted();
    const { checks, migrated } = await inspect();
    signal.throwIfAborted();
    const missing = checks.filter(check => !check.ready).map(check => check.id);
    if (!migrated) missing.push('migrate');
    if (!missing.length) return;
    if (Date.now() >= until) throw new Error(`等待服务就绪超时，检查 ${missing.join('、')} 和 docker compose ps -a。`);
    await delay(500, undefined, { signal });
  }
}

async function start() {
  const controller = new AbortController();
  const { signal } = controller;
  const server = dashboard();
  for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(event, () => controller.abort());
  try {
    const model = await startOllama(signal).catch(() => 'unavailable');
    if (model === 'started') console.info('启动本机 Ollama');
    else if (model === 'reuse') console.info('保留本机 11434 端口的已有服务');
    else if (model === 'unavailable') console.info('未能启动 Ollama，仍可使用已配置的 OpenAI 或模拟联调。');
    const voice = await startVoice(signal).catch(error => {
      signal.throwIfAborted();
      console.warn(`${error.message} 文本聊天仍可使用。`);
    });
    if (voice === 'started') console.info('本机语音服务已就绪');
    else if (voice === 'reuse') console.info('复用已就绪的本机语音服务');
    for (const site of sites) {
      const reuse = await reuseSite(site);
      signal.throwIfAborted();
      console.info(`${reuse ? '复用' : '启动'} ${site.name} · ${address(site)}${site.path}`);
      if (!reuse) serve(site, controller);
    }
    await waitForServices(signal);
    server.listen(panelPort, host);
    await once(server, 'listening');
    signal.throwIfAborted();
    console.info(`Momo 本地调试面板已就绪 ${panelUrl}`);
    await openDashboard().catch(() => console.warn(`请手动打开 ${panelUrl}`));
    if (!signal.aborted) await once(signal, 'abort');
    signal.throwIfAborted();
  } catch (error) {
    const reason = signal.aborted ? signal.reason : error;
    if (reason.name !== 'AbortError') {
      console.error(reason.message);
      process.exitCode = 1;
    }
  } finally {
    controller.abort();
    server.close();
    server.closeAllConnections();
  }
}

if (import.meta.main) await start();
