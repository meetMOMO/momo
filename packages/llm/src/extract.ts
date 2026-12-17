import {
  extractionMessage,
  extractionPrompt,
  extractionRules,
  extractionSchema,
  type KnownPerson
} from '@meetmomo/momo-core';

// MOMO-US-110, 111. The local model proposes people and traits from one committed message; the validator in core
// decides what may become a proposal. Never take an upstream or a model tag from a request: the operator's
// environment fixes both (MOMO_OLLAMA_ORIGIN, MOMO_EXTRACT_MODEL). Only the message and the names and relations of
// already confirmed people are sent, never other memory.
export function ollamaExtractor(origin: string, model: string, timeoutMs?: number) {
  return {
    version: `${extractionRules}/${model}`,
    ...(timeoutMs ? { timeoutMs } : {}),
    async extract(input: string, known: readonly KnownPerson[], signal: AbortSignal): Promise<unknown> {
      const res = await fetch(`${origin}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        signal,
        body: JSON.stringify({
          model,
          stream: false,
          think: false,
          format: extractionSchema,
          messages: [
            { role: 'system', content: extractionPrompt },
            { role: 'user', content: extractionMessage(input, known) }
          ],
          options: { num_ctx: 4096, num_predict: 512, temperature: 0 }
        })
      });
      if (!res.ok) throw new Error('extraction request failed');
      const body: unknown = await res.json();
      const content =
        typeof body === 'object' && body !== null ? Reflect.get(Reflect.get(body, 'message') ?? {}, 'content') : null;
      if (typeof content !== 'string') throw new Error('extraction response incomplete');
      return content;
    }
  };
}
