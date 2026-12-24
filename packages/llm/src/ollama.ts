import { z } from 'zod';
import { companion, type Format, type Message } from './companion.js';
import { logger } from '@meetmomo/momo-probe/log';
import { ollamaChat, type KeepAlive } from './ollama-chat.js';
import { personalTiming, type Provider, type ModelStatus } from './provider.js';

// Never take an upstream or a model tag from the browser. In particular, never resolve a cloud alias.
// The operator chooses both through the API configuration (MOMO_OLLAMA_ORIGIN, MOMO_OLLAMA_MODEL).
export const defaultOrigin = 'http://host.docker.internal:11434';
export const defaultModel = 'qwen3:8b';
const warmupIntervalMs = 5 * 60_000;
const running = z.object({ models: z.array(z.object({ name: z.string() })) });
const tags = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      digest: z.string().optional(),
      remote_host: z.string().optional(),
      remote_model: z.string().optional()
    })
  )
});
// `digest` is the start of the fingerprint `ollama list` prints. With it, another build of the model under the same name
// gets nothing (MOMO-US-403).
type Own = { origin?: string; model?: string; digest?: string; keepAlive?: KeepAlive };
export function createOllamaProvider({ origin = defaultOrigin, model = defaultModel, digest, keepAlive }: Own = {}) {
  let reported: string | undefined;
  function expected(found = 'none') {
    if (!digest || found.startsWith(digest)) {
      reported = undefined;
      return true;
    }
    if (reported !== found)
      logger.error('model_digest_mismatch', { model, expected: digest, found: found.slice(0, 12) });
    reported = found;
    return false;
  }
  async function modelStatus(signal = AbortSignal.timeout(1800)): Promise<ModelStatus> {
    try {
      const res = await fetch(`${origin}/api/tags`, { signal, redirect: 'error' });
      if (!res.ok) throw new Error();
      const { models } = tags.parse(await res.json());
      const found = models.find(m => m.name === model && m.size > 0 && !m.remote_host && !m.remote_model);
      return { provider: 'ollama', model, state: expected(found?.digest) && found ? 'ready' : 'missing' };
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
    const res = await ollamaChat(origin, AbortSignal.timeout(personalTiming.timeoutMs), {
      model,
      messages: [],
      keepAlive
    });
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
  // Ollama itself may have restarted since. Loads the model again before someone's first message has to wait for it.
  async function keepLoaded() {
    try {
      const res = await fetch(`${origin}/api/ps`, { signal: AbortSignal.timeout(1800), redirect: 'error' });
      if (!res.ok || running.parse(await res.json()).models.some(m => m.name === model)) return;
      nextWarmup = 0;
      await warmup();
    } catch {
      // Best effort, like every preload.
    }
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
        keepAlive,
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
  return { origin, model, modelStatus, provider, warmup, keepLoaded };
}

// The default instance, as used before the origin and model became configurable.
const local = createOllamaProvider();
export const origin = local.origin;
export const model = local.model;
export const modelStatus = local.modelStatus;
export const ollamaProvider = local.provider;
