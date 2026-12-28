import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { childEnv } from './child-env.mjs';
import { dashboard } from './dashboard.mjs';
import { host, panelPort, panelUrl } from './config.mjs';
import { status } from './services.mjs';
import { hold } from './task.mjs';

export async function openDashboard(enabled = process.env.MEETMOMO_DEV_OPEN !== 'false', launch = promisify(execFile)) {
  if (!enabled) return;
  const opener = { darwin: 'open', linux: 'xdg-open', win32: 'rundll32' }[process.platform];
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', panelUrl] : [panelUrl];
  await launch(opener, args, { timeout: 10000, env: childEnv() });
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

if (import.meta.main) {
  const server = dashboard();
  await hold(async ({ signal }) => {
    signal.addEventListener(
      'abort',
      () => {
        server.close();
        server.closeAllConnections();
      },
      { once: true }
    );
    await waitForServices(signal);
    server.listen(panelPort, host);
    await once(server, 'listening');
    signal.throwIfAborted();
    console.info(`Momo 本地调试面板已就绪 ${panelUrl}`);
    await openDashboard().catch(() => console.warn(`请手动打开 ${panelUrl}`));
  });
}
