import { execFile, spawn } from 'node:child_process';
import { root } from '../workspace.mjs';
import { childEnv } from './child-env.mjs';
import { address, host, sites } from './config.mjs';
import { reuseSite } from './ports.mjs';
import { hold } from './task.mjs';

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

if (import.meta.main) {
  const site = sites.find(({ id }) => id === process.argv[2]);
  await hold(async controller => {
    const reuse = await reuseSite(site);
    controller.signal.throwIfAborted();
    console.info(`${reuse ? '复用' : '启动'} ${site.name} · ${address(site)}${site.path}`);
    if (!reuse) serve(site, controller);
  });
}
