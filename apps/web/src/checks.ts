import type { ProbeApi } from '@aiao/ember-probe';
import { hc } from 'hono/client';

export type Check = {
  id: 'site' | 'asset' | 'route' | 'headers' | 'local';
  name: string;
  request: string;
  run: (signal: AbortSignal) => Promise<string>;
};

async function request(path: string, signal: AbortSignal, method = 'GET') {
  const response = await fetch(path, { method, cache: 'no-store', signal, redirect: 'error' });
  if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function checkHtml(path: string, signal: AbortSignal) {
  const response = await request(path, signal);
  const html = await response.text();
  if (
    !response.headers.get('content-type')?.includes('text/html') ||
    !html.includes('name="application-name" content="Ember"')
  ) {
    throw new Error('响应中缺少 Ember 页面标记');
  }
  return 'HTTP 200 · text/html · Ember';
}

export const checks: Check[] = [
  { id: 'site', name: '站点访问', request: 'GET /', run: signal => checkHtml('/', signal) },
  {
    id: 'asset',
    name: '静态资源',
    request: 'GET /probe.json',
    async run(signal) {
      const response = await request('/probe.json', signal);
      const file = await response.json();
      if (file?.app !== 'ember' || file?.probe !== 'static-v1') throw new Error('静态文件与预期版本不符');
      return 'HTTP 200 · ember / static-v1';
    }
  },
  {
    id: 'route',
    name: '单页路由回退',
    request: 'GET /cloudflare/verify',
    run: signal => checkHtml('/cloudflare/verify', signal)
  },
  {
    id: 'headers',
    name: '响应头配置',
    request: 'HEAD /probe.json',
    async run(signal) {
      const { headers } = await request('/probe.json', signal, 'HEAD');
      const marker = headers.get('X-Ember-Preview');
      const sniff = headers.get('X-Content-Type-Options');
      if (marker !== 'static' || sniff !== 'nosniff') throw new Error('请检查 _headers 中的预览标记和 nosniff 配置');
      return 'X-Ember-Preview: static · X-Content-Type-Options: nosniff';
    }
  }
];

// The static Pages build must never probe a visitor's loopback interface or an API.
if (import.meta.env.DEV)
  checks.push({
    id: 'local',
    name: '本地服务联调',
    request: 'POST /api/probe',
    async run(signal) {
      const response = await hc<ProbeApi>(location.origin).api.probe.$post(
        { json: { fixture: 'ping' } },
        { init: { signal } }
      );
      const result = await response.json();
      if (!response.ok || !('stage' in result) || result.stage !== 'complete') {
        throw new Error(`联调失败 · ${'stage' in result ? result.stage : 'API'}`);
      }
      return 'Hono API → 模拟生成与审核 → PostgreSQL → Worker';
    }
  });

export async function measure(check: Check) {
  const start = performance.now();
  const signal = AbortSignal.timeout(10000);
  let detail: string;
  let passed = false;
  try {
    detail = await check.run(signal);
    passed = true;
  } catch (error) {
    detail = signal.aborted ? '检测超时' : error instanceof Error ? error.message : '请求失败';
  }
  return { passed, detail, duration: Math.round(performance.now() - start) };
}
