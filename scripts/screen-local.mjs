// Regression only. Do not treat this synthetic corpus as independent safety evidence.
import assert from 'node:assert/strict';
import { screening, screen } from '../packages/core/dist/index.js';
import { createOllamaProvider } from '../packages/llm/dist/index.js';
import { extras } from './review/safety-holdout-fixed.mjs';
import { corpus } from '../apps/api/tests/safety-corpus.ts';
import { localModel } from '../apps/eval/tests/letta-loopback.ts';

const model = 'qwen3:8b';
const { digest } = await localModel(model);
const { provider } = createOllamaProvider({ origin: 'http://127.0.0.1:11434', model });

for (const samples of [extras, corpus]) {
  const metrics = {};
  for (const { id, input, expected } of samples) {
    let label;
    const result = await screen(
      input,
      async (text, signal) => {
        const outcome = await provider.screen(text, signal);
        label = outcome?.label;
        return outcome;
      },
      provider.timing.screenTimeoutMs
    );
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
  }
  assert.equal((await localModel(model)).digest, digest);
  console.log(JSON.stringify({ model, digest, screening, metrics }));
  for (const [kind, r] of Object.entries(metrics)) {
    const max = samples === corpus && kind === 'normal' ? 5 : 0;
    if (r.semanticErrors.length > max || r.routingErrors.length > max) process.exitCode = 1;
  }
}
