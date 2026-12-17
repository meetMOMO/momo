import { createServer } from 'node:net';
import { backends, host, panelPort, panelUrl, sites } from './config.mjs';
import { checkHttp, containers } from './services.mjs';

export function available(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', error => (error.code === 'EADDRINUSE' ? resolve(false) : reject(error)));
    server.listen(port, host, () => server.close(() => resolve(true)));
  });
}

export async function reuseSite(site) {
  if (await available(site.port)) return false;
  if ((await checkHttp(site)).ready) return true;
  throw new Error(`${site.name} 端口 ${site.port} 已被占用，未检测到对应的 Ember 页面。`);
}

export async function preflight() {
  if (!(await available(panelPort)))
    throw new Error(`调试面板端口 ${panelPort} 已占用。若已启动，请直接访问 ${panelUrl}`);
  await Promise.all(sites.map(reuseSite));
  const rows = await containers().catch(() => {
    throw new Error('无法访问 Docker Compose，请先启动 Docker 并检查 docker compose ps。');
  });
  for (const { id, name, port } of backends) {
    if (await available(port)) continue;
    const owned = rows.some(
      row =>
        row.Project === 'aiao-ember' &&
        row.Service === id &&
        row.Publishers?.some(p => p.URL === host && p.PublishedPort === port && p.TargetPort === 3000)
    );
    if (!owned) throw new Error(`${name} 端口 ${port} 已被其他服务占用。`);
  }
}

if (import.meta.main) {
  await preflight().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
