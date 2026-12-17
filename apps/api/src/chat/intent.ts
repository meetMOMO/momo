import {
  intentMessage,
  intentPrompt,
  intentSchema,
  parseIntent,
  resolveIntent,
  ruleIntent,
  understandingRules,
  type IntentDecision
} from '@meetmomo/momo-database';

// MOMO-US-009. The classifier only suggests a label; resolveIntent applies the rules, threshold and fallback.
export interface IntentClassifier {
  version: string;
  classify(input: string, recent: readonly string[], signal: AbortSignal): Promise<unknown>;
}

// Never take an upstream or a model tag from the browser. The model is fixed by the operator's environment.
export function ollamaIntent(origin: string, model: string): IntentClassifier {
  return {
    version: `${understandingRules}/${model}`,
    async classify(input, recent, signal) {
      const res = await fetch(`${origin}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        signal,
        body: JSON.stringify({
          model,
          stream: false,
          think: false,
          format: intentSchema,
          messages: [
            { role: 'system', content: intentPrompt },
            { role: 'user', content: intentMessage(input, recent) }
          ],
          options: { num_ctx: 2048, num_predict: 32, temperature: 0 }
        })
      });
      if (!res.ok) throw new Error('intent request failed');
      const body: unknown = await res.json();
      const content =
        typeof body === 'object' && body !== null ? Reflect.get(Reflect.get(body, 'message') ?? {}, 'content') : null;
      if (typeof content !== 'string') throw new Error('intent response incomplete');
      return content;
    }
  };
}

// Never throws and never waits past the budget. A fault is recorded, not shown to the user.
export async function recognizeIntent(
  classifier: IntentClassifier | undefined,
  input: string,
  recent: readonly string[],
  timeoutMs: number
): Promise<IntentDecision> {
  if (!classifier || ruleIntent(input)) return resolveIntent(input, undefined);
  const started = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  let result: NonNullable<Parameters<typeof resolveIntent>[1]>['result'];
  try {
    const raw = await Promise.race([
      classifier.classify(input, recent, signal),
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    ]);
    result = parseIntent(raw) ?? 'invalid';
  } catch {
    result = signal.aborted ? 'timeout' : 'error';
  }
  return resolveIntent(input, { result, version: classifier.version, ms: Math.round(performance.now() - started) });
}
