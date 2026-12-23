import { z } from 'zod';
import { companion, type Format, type Message } from './companion.js';
import { ollamaChat } from './ollama-chat.js';
import { personalTiming, type Provider, type ModelStatus } from './provider.js';

// Never take an upstream or a model tag from the browser. In particular, never resolve a cloud alias.
// The operator chooses both through the API configuration (MOMO_OLLAMA_ORIGIN, MOMO_OLLAMA_MODEL).
export const defaultOrigin = 'http://host.docker.internal:11434';
export const defaultModel = 'qwen3:8b';
const warmupIntervalMs = 5 * 60_000;
const tags = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      remote_host: z.string().optional(),
      remote_model: z.string().optional()
    })
  )
});
export function createOllamaProvider({ origin = defaultOrigin, model = defaultModel } = {}) {
  async function modelStatus(signal = AbortSignal.timeout(1800)): Promise<ModelStatus> {
    try {
      const res = await fetch(`${origin}/api/tags`, { signal, redirect: 'error' });
      if (!res.ok) throw new Error();
      const { models } = tags.parse(await res.json());
      const ready = models.some(m => m.name === model && m.size > 0 && !m.remote_host && !m.remote_model);
      return { provider: 'ollama', model, state: ready ? 'ready' : 'missing' };
    } catch {
      return { provider: 'ollama', model, state: 'offline' };
    }
  }
  const loaded = z.object({
    model: z.literal(model),
    done: z.literal(true),
    error: z.never().optional()
  });
  let warming: Promise<void> | undefined;
  let nextWarmup = 0;
  let active = 0;
  const idle = () => !active && Date.now() >= nextWarmup;
  async function preload() {
    if ((await modelStatus()).state !== 'ready' || !idle()) return;
    const res = await ollamaChat(origin, AbortSignal.timeout(personalTiming.timeoutMs), { model, messages: [] });
    if (res.ok && loaded.safeParse(await res.json()).success) nextWarmup = Date.now() + warmupIntervalMs;
  }
  // Only an explicit selection should request a preload. Real turns never wait on this promise.
  function warmup(): Promise<void> {
    if (warming) return warming;
    if (!idle()) return Promise.resolve();
    warming = preload()
      .catch(() => {
        // Best effort. A later selection may try again, and a normal request can load the model itself.
      })
      .finally(() => {
        warming = undefined;
      });
    return warming;
  }
  const completion = loaded.extend({
    done_reason: z.literal('stop'),
    message: z.object({ role: z.literal('assistant'), content: z.string().trim().min(1).max(4000) })
  });
  async function complete(messages: Message[], signal: AbortSignal, format?: Format) {
    active++;
    try {
      const res = await ollamaChat(origin, signal, {
        model,
        messages,
        format: format?.schema,
        options: { num_predict: format ? 48 : 768, temperature: format ? 0 : 0.65 }
      });
      if (!res.ok) throw new Error('local generation failed');
      const result = completion.safeParse(await res.json());
      if (!result.success || /<\/?think\b/i.test(result.data.message.content))
        throw new Error('incomplete local response');
      nextWarmup = Date.now() + warmupIntervalMs;
      return result.data.message.content;
    } finally {
      active--;
    }
  }
  const provider: Provider = {
    localModel: model,
    timing: personalTiming,
    modelStatus,
    async preflight(signal) {
      if ((await modelStatus(AbortSignal.any([signal, AbortSignal.timeout(2000)]))).state !== 'ready')
        throw new Error('local model unavailable');
    },
    ...companion(complete)
  };
  return { origin, model, modelStatus, provider, warmup };
}

// The default instance, as used before the origin and model became configurable.
const local = createOllamaProvider();
export const origin = local.origin;
export const model = local.model;
export const modelStatus = local.modelStatus;
export const ollamaProvider = local.provider;
