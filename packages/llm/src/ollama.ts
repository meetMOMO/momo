import { z } from 'zod';
import { companion, type Format, type Message } from './companion.js';
import { personalTiming, type Provider, type ModelStatus } from './provider.js';

// Never take an upstream or a model tag from the browser. In particular, never resolve a cloud alias.
// The operator chooses both through the API configuration (MOMO_OLLAMA_ORIGIN, MOMO_OLLAMA_MODEL).
export const defaultOrigin = 'http://host.docker.internal:11434';
export const defaultModel = 'qwen3:8b';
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
  const completion = z.object({
    model: z.literal(model),
    done: z.literal(true),
    done_reason: z.literal('stop'),
    message: z.object({ role: z.literal('assistant'), content: z.string().trim().min(1).max(4000) })
  });
  async function complete(messages: Message[], signal: AbortSignal, format?: Format) {
    const res = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        think: false,
        ...(format ? { format: format.schema } : {}),
        options: { num_ctx: 8192, num_predict: format ? 48 : 768, temperature: format ? 0 : 0.65 }
      })
    });
    if (!res.ok) throw new Error('local generation failed');
    const result = completion.safeParse(await res.json());
    if (!result.success || /<\/?think\b/i.test(result.data.message.content))
      throw new Error('incomplete local response');
    return result.data.message.content;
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
  return { origin, model, modelStatus, provider };
}

// The default instance, as used before the origin and model became configurable.
const local = createOllamaProvider();
export const origin = local.origin;
export const model = local.model;
export const modelStatus = local.modelStatus;
export const ollamaProvider = local.provider;
