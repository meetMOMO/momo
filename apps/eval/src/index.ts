import type { ProbeApi } from '@meetmomo/momo-probe';
import { hc } from 'hono/client';

export async function smoke(api: string, worker: string) {
  for (const [name, origin] of [
    ['API', api],
    ['Worker', worker]
  ] as const) {
    for (const check of ['live', 'ready']) {
      const res = await fetch(`${origin}/health/${check}`, { signal: AbortSignal.timeout(5000) });
      const report = await res.json();
      if (!res.ok || !report || typeof report !== 'object' || Reflect.get(report, check) !== true)
        throw new Error(`${name} ${check} failed`);
    }
  }
  const res = await hc<ProbeApi>(api).api.probe.$post(
    { json: { fixture: 'ping' } },
    { init: { signal: AbortSignal.timeout(10000) } }
  );
  const result = await res.json();
  if (!res.ok || !('stage' in result) || result.stage !== 'complete') {
    throw new Error(`probe failed at ${'stage' in result ? result.stage : 'api'}`);
  }
}

if (import.meta.main) {
  await smoke('http://127.0.0.1:4870', 'http://127.0.0.1:4871');
  console.log('合成探测通过。API 和 Worker 已就绪，模拟生成、审核、写入和消费已完成。');
}
