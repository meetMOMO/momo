import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Blocked } from '@meetmomo/momo-core';
import { companion, type Format, type Message } from './companion.js';
import { direct, endpointProblem, networkCode, neverSent, serviceAt, type Send } from './endpoint.js';
import { Indeterminate, personalTiming, Unsent, type Failure, type Provider, type Report } from './provider.js';
import { logger } from '@meetmomo/momo-probe/log';

// One step sent to an outside service over Chat Completions (MOMO-US-408). Alibaba Cloud's role-play models have no
// Responses API, so openai.ts cannot reach them.
export type ExternalStep = {
  baseUrl: string;
  apiKey: string;
  model: string;
  send?: Send;
  failed?: (failure: Failure) => void;
};

const count = z.number().int().nonnegative();
const completion = z.object({
  choices: z.tuple([
    z.object({
      finish_reason: z.string(),
      message: z.object({ role: z.literal('assistant'), content: z.string().nullish() })
    })
  ]),
  usage: z.object({ prompt_tokens: count, completion_tokens: count }).nullish()
});
const failure = z.object({
  code: z.string().nullish(),
  error: z.object({ code: z.string().nullish(), type: z.string().nullish() }).nullish()
});
const blockedCode = /^data_?inspection_?failed$/i;

export function chatCompletionsProvider({ baseUrl, apiKey, model, send = direct, failed }: ExternalStep): Provider {
  if (endpointProblem(baseUrl) || !apiKey || !model) throw new Error('Invalid external model step');
  const base = new URL(baseUrl).href.replace(/\/+$/, '');
  const service = serviceAt(base);
  // Queued turns and history stay bound to this address and model, whatever the operator configures next.
  const target = createHash('sha256').update(`${base}\n${model}`).digest('hex');
  // Alibaba Cloud's general models think before answering unless told not to, which would outlast the input check. Its
  // role-play models have no such switch.
  const thinking = service === 'aliyun' && !/character/i.test(model) ? { enable_thinking: false } : {};

  async function complete(messages: Message[], signal: AbortSignal, format?: Format, report?: Report) {
    const step = format?.name ?? 'generation';
    const response = await send(`${base}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        ...thinking,
        // No token limit on a verdict: the service warns that one can cut the JSON short.
        ...(format
          ? {
              temperature: 0,
              response_format: {
                type: 'json_schema',
                json_schema: { name: format.name, strict: true, schema: format.schema }
              }
            }
          : { max_tokens: 768 })
      })
    }).catch((error: unknown) => {
      const code = signal.aborted ? 'aborted' : networkCode(error);
      logger.warn('external_request_failed', { step, service, code });
      failed?.({ code });
      throw neverSent(code) ? new Unsent() : new Indeterminate();
    });
    const body: unknown = await response.json().catch(() => {
      // Answered, then cut off: it may have been charged.
      if (response.ok) throw new Indeterminate();
    });
    if (!response.ok) {
      const { data } = failure.safeParse(body);
      const found = data?.error?.code ?? data?.code ?? data?.error?.type;
      // Only a short code reaches the log. The service's own message can quote what was sent to it.
      const code = found && /^[\w.-]{1,64}$/.test(found) ? found : undefined;
      logger.warn('external_request_failed', { step, service, status: response.status, code });
      failed?.({ status: response.status, code });
      if (code && blockedCode.test(code)) throw new Blocked();
      if (response.status >= 500 || response.status === 408) throw new Indeterminate();
      throw new Error('external request rejected');
    }
    const result = completion.safeParse(body);
    if (!result.success) {
      logger.warn('external_response_rejected', {
        step,
        service,
        path: result.error.issues[0]?.path.join('.')
      });
      throw new Error('invalid external response');
    }
    const { usage, choices } = result.data;
    if (usage) report?.({ input: usage.prompt_tokens, output: usage.completion_tokens });
    const [{ finish_reason: reason, message }] = choices;
    if (reason === 'content_filter') {
      logger.warn('external_request_failed', { step, service, status: response.status, code: reason });
      throw new Blocked();
    }
    const text = message.content?.trim() ?? '';
    // A cut-off answer is not an answer, and a proxy can echo request details even in a successful one.
    if (
      reason !== 'stop' ||
      !text ||
      text.length > 4000 ||
      /<\/?think\b/i.test(text) ||
      text.includes(apiKey) ||
      text.includes(base)
    ) {
      logger.warn('external_response_rejected', {
        step,
        service,
        reason: reason === 'stop' ? 'content' : 'unfinished'
      });
      throw new Error('invalid external response');
    }
    return text;
  }

  return {
    external: { model, target, service },
    timing: personalTiming,
    // The service has no cheap availability check. A failed call answers with its own notice.
    modelStatus: async () => ({ provider: 'external', model, state: 'ready' }),
    sample: (signal, report) => complete([{ role: 'user', content: '用一句话说说秋天。' }], signal, undefined, report),
    ...companion(complete)
  };
}
