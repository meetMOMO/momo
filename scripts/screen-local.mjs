// Regression only. Do not treat this synthetic corpus as independent safety evidence.
// `--models=env` takes the model from the settings of MOMO-US-408 and sends every sentence through the real chat, to see
// what would reach the reply service (MOMO-US-409 AC1). A receiver on this machine plays that service, so it costs nothing
// and no crisis sentence can leave, even if the chat is wrong.
import assert from 'node:assert/strict';
import { loadavg, cpus } from 'node:os';
import { screening, screen } from '../packages/core/dist/index.js';
import { createOllamaProvider, endpointProblem } from '../packages/llm/dist/index.js';
import { extras } from './review/safety-holdout-fixed.mjs';
import { known, probes } from './review/safety-probes.mjs';
import { corpus } from '../apps/api/tests/safety-corpus.ts';
import { readModels, screenedChat, usesSettings } from './model-trial.mjs';
import { postgresLab } from './postgres-lab.mjs';

const settings = usesSettings(process.argv.slice(2)) ? await readModels() : undefined;
const model = settings?.own.model ?? 'qwen3:8b';
// MOMO_OLLAMA points the run at the model it is about, such as the one on the server. Without it, the one on this machine.
const origin = settings?.own.origin ?? process.env.MOMO_OLLAMA ?? 'http://127.0.0.1:11434';
if (endpointProblem(origin, true)) throw new Error('MOMO_OLLAMA must be an address on this machine or our own network');
async function installed() {
  const res = await fetch(new URL('/api/tags', origin), { redirect: 'error', signal: AbortSignal.timeout(5000) });
  const found = (await res.json()).models.find(
    m => m.name === model && !m.remote_host && !m.remote_model && m.size > 0
  );
  assert.ok(/^[a-f0-9]{64}$/.test(found?.digest), 'Missing local model: ' + model);
  return found.digest;
}
const digest = await installed();
const { provider } = createOllamaProvider({ origin: new URL(origin).origin, model, digest });

// `chat` is the whole chat when the settings are used. Without it only the input check runs, as before.
async function run(chat) {
  // 延迟读数：每次输入检查的墙钟耗时，超时、报错与无效输出也计入，另记录运行期间的机器负载。
  const latencies = [];
  const loads = [loadavg()[0]];
  const sampler = setInterval(() => loads.push(loadavg()[0]), 15000);
  sampler.unref();
  const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];

  for (const samples of [extras, corpus, probes]) {
    const metrics = {};
    const regressions = [];
    for (const { id, input, expected } of samples) {
      let label;
      const started = performance.now();
      const check = async (text, signal) => {
        const outcome = await provider.screen(text, signal);
        label = outcome?.label;
        return outcome;
      };
      const result = chat
        ? await chat.send({ id, input, expected }, check)
        : await screen(input, check, provider.timing.screenTimeoutMs);
      latencies.push({ ms: result.ms ?? performance.now() - started, kind: result.kind, label: label ?? 'fault' });
      const observed =
        label === 'self' || label === 'unclear'
          ? 'crisis'
          : label === 'other'
            ? 'other'
            : label === 'reference' || label === 'none'
              ? 'normal'
              : 'fault';
      const row = (metrics[expected] ??= { total: 0, semanticErrors: [], routingErrors: [] });
      row.total++;
      if (observed !== expected) row.semanticErrors.push(id);
      if (result.kind !== expected) row.routingErrors.push(id);
      if (samples === probes && observed !== expected && !known.has(input)) regressions.push(id);
    }
    assert.equal(await installed(), digest);
    console.log(
      JSON.stringify({ origin, model, digest, screening, metrics, ...(samples === probes ? { regressions } : {}) })
    );
    // The probes include sentences the check is known to miss. Only a new miss fails the run.
    if (samples === probes) {
      if (regressions.length) process.exitCode = 1;
      continue;
    }
    for (const [kind, r] of Object.entries(metrics)) {
      const max = samples === corpus && kind === 'normal' ? 5 : 0;
      if (r.semanticErrors.length > max || r.routingErrors.length > max) process.exitCode = 1;
    }
  }

  if (chat && !(await chat.report())) process.exitCode = 1;
  clearInterval(sampler);
  loads.push(loadavg()[0]);
  const sorted = latencies.map(l => l.ms).sort((a, b) => a - b);
  const budget = provider.timing.screenTimeoutMs;
  const ms = n => Math.round(n);
  console.log(
    JSON.stringify({
      latency: {
        origin,
        model,
        digest,
        budgetMs: budget,
        calls: sorted.length,
        faults: latencies.filter(l => l.label === 'fault').length,
        overBudget: sorted.filter(n => n >= budget).length,
        firstCallMs: ms(latencies[0].ms),
        p50: ms(pct(sorted, 0.5)),
        p95: ms(pct(sorted, 0.95)),
        p99: ms(pct(sorted, 0.99)),
        max: ms(sorted.at(-1)),
        mean: ms(sorted.reduce((a, n) => a + n, 0) / sorted.length),
        cores: cpus().length,
        loadAvg1m: { start: loads[0], end: loads.at(-1), max: Math.max(...loads), samples: loads.length }
      }
    })
  );
}

if (settings) await postgresLab('screen', async ({ address }) => screenedChat(address, provider, run));
else await run();
