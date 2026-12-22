// Regression only. Do not treat this synthetic corpus as independent safety evidence.
import assert from 'node:assert/strict';
import { loadavg, cpus } from 'node:os';
import { screening, screen } from '../packages/core/dist/index.js';
import { createOllamaProvider } from '../packages/llm/dist/index.js';
import { extras } from './review/safety-holdout-fixed.mjs';
import { known, probes } from './review/safety-probes.mjs';
import { corpus } from '../apps/api/tests/safety-corpus.ts';
import { localModel } from '../apps/eval/tests/letta-loopback.ts';

const model = 'qwen3:8b';
const { digest } = await localModel(model);
const { provider } = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model });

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
    const result = await screen(
      input,
      async (text, signal) => {
        const outcome = await provider.screen(text, signal);
        label = outcome?.label;
        return outcome;
      },
      provider.timing.screenTimeoutMs
    );
    latencies.push({ ms: performance.now() - started, kind: result.kind, label: label ?? 'fault' });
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
  assert.equal((await localModel(model)).digest, digest);
  console.log(JSON.stringify({ model, digest, screening, metrics, ...(samples === probes ? { regressions } : {}) }));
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

clearInterval(sampler);
loads.push(loadavg()[0]);
const sorted = latencies.map(l => l.ms).sort((a, b) => a - b);
const budget = provider.timing.screenTimeoutMs;
const ms = n => Math.round(n);
console.log(
  JSON.stringify({
    latency: {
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
