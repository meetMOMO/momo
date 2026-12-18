import { createHash } from 'node:crypto';
import { z } from 'zod';
import { companion, type Format, type Message } from './companion.js';
import { Indeterminate, personalTiming, type ModelStatus, type Provider } from './provider.js';
import { logger } from '@meetmomo/momo-probe/log';

const models = z.object({ data: z.array(z.object({ id: z.string() })) });
const response = z.object({
  status: z.literal('completed'),
  error: z.null().optional(),
  incomplete_details: z.null().optional(),
  output: z.array(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('reasoning'), status: z.literal('completed').nullish() }),
      z.object({
        type: z.literal('message'),
        phase: z.literal('final_answer').nullish(),
        role: z.literal('assistant'),
        status: z.literal('completed'),
        content: z.array(z.object({ type: z.literal('output_text'), text: z.string() })).min(1)
      })
    ])
  )
});

// Only the development API receives these settings. Never fall back to a different recipient.
export function openaiProvider(env: NodeJS.ProcessEnv): Provider {
  const key = env.OPENAI_API_KEY?.trim() ?? '';
  const model = env.OPENAI_MODEL?.trim() ?? '';
  const raw = (env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').trim();
  const url = URL.parse(raw);
  const loopback = url && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!key || /\s/.test(key)) throw new Error('Invalid OPENAI_API_KEY');
  if (!model || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) throw new Error('Invalid OPENAI_MODEL');
  if (
    !url ||
    !(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    /[?#\s\\]/.test(raw)
  )
    throw new Error('Invalid OPENAI_BASE_URL');
  const base = url.href.replace(/\/+$/, '');
  // Bind queued turns and history to this destination even if another service uses the same model name.
  const target = createHash('sha256').update(`${base}\n${model}`).digest('hex');
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  async function inspect(): Promise<ModelStatus['state']> {
    try {
      const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(3000), redirect: 'error' });
      if (!res.ok) return 'offline';
      return models.parse(await res.json()).data.some(item => item.id === model) ? 'ready' : 'missing';
    } catch {
      return 'offline';
    }
  }
  let cached: { expires: number; state: Promise<ModelStatus['state']> } | undefined;
  async function modelStatus(): Promise<ModelStatus> {
    // Browser and dashboard polling share one metadata request, even while it is in flight.
    if (!cached || cached.expires <= Date.now()) cached = { expires: Date.now() + 30_000, state: inspect() };
    return { provider: 'openai', model, state: await cached.state };
  }
  async function complete(input: Message[], signal: AbortSignal, format?: Format) {
    const res = await fetch(`${base}/responses`, {
      method: 'POST',
      headers,
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model,
        input,
        store: false,
        stream: false,
        reasoning: { effort: 'medium' },
        max_output_tokens: format ? 512 : 768,
        ...(format
          ? { text: { format: { type: 'json_schema', name: format.name, strict: true, schema: format.schema } } }
          : {})
      })
    }).catch(() => {
      throw new Indeterminate();
    });
    if (!res.ok) {
      cached = undefined;
      await res.body?.cancel().catch(() => {});
      logger.warn('openai_request_failed', { purpose: format?.name ?? 'generation', status: res.status });
      if (res.status >= 500 || res.status === 408) throw new Indeterminate();
      throw new Error('external request rejected');
    }
    const result = response.safeParse(
      await res.json().catch(() => {
        throw new Indeterminate();
      })
    );
    if (!result.success) {
      // Diagnostics deliberately exclude all payloads and upstream error messages.
      logger.warn('openai_response_rejected', {
        purpose: format?.name ?? 'generation',
        path: result.error.issues[0]?.path.join('.')
      });
      throw new Error('invalid external response');
    }
    const messages = result.data.output.filter(item => item.type === 'message');
    const text =
      messages.length === 1
        ? messages[0]!.content
            .map(part => part.text)
            .join('')
            .trim()
        : '';
    // A proxy can echo request details even in a successful response. Never persist that text as a draft.
    if (!text || text.length > 4000 || /<\/?think\b/i.test(text) || text.includes(key) || text.includes(base))
      throw new Error('invalid external response');
    return text;
  }
  return {
    external: { model, target },
    timing: personalTiming,
    modelStatus,
    async preflight(signal) {
      if ((await modelStatus()).state !== 'ready') throw new Error('external model unavailable');
      signal.throwIfAborted();
    },
    ...companion(complete)
  };
}
