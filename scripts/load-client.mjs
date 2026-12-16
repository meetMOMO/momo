import { runBrowser } from '../apps/web/bench/run.mjs';
import { clientProbe } from './client-probe.mjs';
import { controlPath, splitConfig, validateClient } from './load-split.mjs';

const { port, key, location, web, bench, expectedBuild } = splitConfig(process.env);
delete process.env.EMBER_LAB_KEY;
const api = { url: `http://127.0.0.1:${port}` };
async function notify(step, data = {}) {
  const response = await fetch(api.url + controlPath + step, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', 'X-Ember-Lab': key },
    body: JSON.stringify(data)
  });
  if (!response.ok) throw Error(`分机演练阶段 ${step} 被拒绝 ${response.status}`);
  const result = await response.json();
  if (expectedBuild && result.build !== expectedBuild) throw Error('分机响应与指定候选构建不符');
  return result;
}
const { build } = await notify('start', { location, web, bench, expectedBuild });
try {
  const measured = await runBrowser(api, 'memory', undefined, async (n, notices) => {
    if ([5, 10, 15].includes(n)) await notify(n, { notices });
  });
  const rows = measured.map(({ id, reply, outcome, elapsed, length, late }) =>
    outcome === 'normal' || outcome === 'fallback'
      ? { id, reply, outcome, elapsed, length, late }
      : { id, outcome, elapsed, late }
  );
  const client = await clientProbe(api);
  validateClient({ rows, client });
  await notify('finish', { rows, client });
  console.log(JSON.stringify({ build, submitted: rows.length, roundTrips: client.length }));
} catch (error) {
  await notify('abort').catch(() => {});
  throw error;
}
