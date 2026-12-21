import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { address, host, web } from './config.mjs';
import { status } from './services.mjs';

const files = new Map([
  ['/', ['dashboard.html', 'text/html']],
  ['/panel.css', ['panel.css', 'text/css']],
  ['/panel.mjs', ['panel.mjs', 'text/javascript']],
  ['/config.mjs', ['config.mjs', 'text/javascript']],
  ['/momo.svg', ['../../apps/web/public/momo.svg', 'image/svg+xml']],
  ['/docs', ['../README.md', 'text/plain']]
]);

// Only an explicit click sends a synthetic request. Polling status never enqueues work.
export async function probe() {
  const start = performance.now();
  const res = await fetch(`${address({ port: Number(process.env.MOMO_WEB_PORT ?? web.port) })}/api/probe`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fixture: 'ping' })
  });
  const { stage } = await res.json();
  return {
    passed: res.ok && stage === 'complete',
    stage: ['generation', 'review', 'database', 'worker', 'complete'].includes(stage) ? stage : 'api',
    ms: Math.round(performance.now() - start)
  };
}

export function dashboard({ inspect = status, runProbe = probe } = {}) {
  let checking, testing;
  return createServer(async (req, res) => {
    const authority = `${host}:${req.socket.localPort}`;
    const sameOrigin = req.headers.origin === `http://${authority}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8` });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    if (req.headers.host !== authority || (req.headers.origin && !sameOrigin)) return send(403, {});
    try {
      if (req.url === '/probe' && req.method === 'POST') {
        if (!sameOrigin || req.headers['x-momo-dev'] !== 'probe') return send(403, {});
        testing ??= runProbe().finally(() => {
          testing = undefined;
        });
        return send(200, await testing);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return send(405, {});
      if (req.url === '/status') {
        checking ??= inspect().finally(() => {
          checking = undefined;
        });
        return send(200, await checking);
      }
      const file = files.get(req.url);
      if (!file) return send(404, {});
      return send(200, await readFile(new URL(file[0], import.meta.url)), file[1]);
    } catch {
      send(503, { error: '本地服务未响应' });
    }
  });
}
