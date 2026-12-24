import {
  mayRecall,
  parseRecall,
  recallMessage,
  recallPrompt,
  recallRules,
  recallSchema,
  type RecallEntry
} from '@meetmomo/momo-core';
import { ollamaChat, type KeepAlive } from './ollama-chat.js';

// MOMO-US-118. The list of confirmed things goes to a self-hosted model only, so this is the one way to make a picker.
export interface MemoryPicker {
  version: string;
  pick(input: string, entries: readonly RecallEntry[], signal: AbortSignal): Promise<unknown>;
}
export function ollamaPicker(origin: string, model: string, chatModel?: string, keepAlive?: KeepAlive): MemoryPicker {
  return {
    version: `${recallRules}/${model}`,
    async pick(input, entries, signal) {
      const res = await ollamaChat(origin, signal, {
        model,
        // Sharing the loaded model means sharing its context size too, or every turn would load it twice.
        independentContext: model === chatModel ? undefined : 8192,
        keepAlive,
        format: recallSchema,
        messages: [
          { role: 'system', content: recallPrompt },
          { role: 'user', content: recallMessage(input, entries) }
        ],
        options: { num_predict: 80, temperature: 0 }
      });
      if (!res.ok) throw new Error('recall request failed');
      const body: unknown = await res.json();
      const content =
        typeof body === 'object' && body !== null ? Reflect.get(Reflect.get(body, 'message') ?? {}, 'content') : null;
      if (typeof content !== 'string') throw new Error('recall response incomplete');
      return content;
    }
  };
}

// `unlisted` still carries the numbers that were on the list. Every other fault carries nothing, and the reply goes on
// with what the rules found.
export type RecallFault = 'timeout' | 'error' | 'invalid' | 'unlisted';
export type Picked = { keys: RecallEntry['key'][]; ms: number; fault?: RecallFault };
// Never throws and never waits past the budget.
export async function pickMemories(
  picker: MemoryPicker | undefined,
  input: string,
  entries: readonly RecallEntry[],
  timeoutMs: number
): Promise<Picked | undefined> {
  if (!picker || !entries.length || !mayRecall(input)) return;
  const started = performance.now();
  const signal = AbortSignal.timeout(timeoutMs);
  const done = (keys: Picked['keys'], fault?: RecallFault): Picked => ({
    keys,
    ms: Math.round(performance.now() - started),
    ...(fault ? { fault } : {})
  });
  try {
    const raw = await Promise.race([
      picker.pick(input, entries, signal),
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    ]);
    const parsed = parseRecall(raw, entries);
    return parsed ? done(parsed.keys, parsed.unlisted ? 'unlisted' : undefined) : done([], 'invalid');
  } catch {
    return done([], signal.aborted ? 'timeout' : 'error');
  }
}
