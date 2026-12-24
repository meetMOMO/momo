import type { Message } from './companion.js';

type ChatRequest = {
  model: string;
  messages: Message[];
  format?: object;
  options?: { num_predict: number; temperature: number };
  // A separate classifier can keep its smaller context and the server's default retention.
  independentContext?: number;
  keepAlive?: KeepAlive;
};
// How long Ollama keeps the model loaded after a request: seconds, or a duration such as 30m. Every request says so
// again, whatever the server's own default is, so all who share the model have to agree. -1 is for good.
export type KeepAlive = string | number;
export function readKeepAlive(value: string): KeepAlive | undefined {
  if (/^-?\d{1,9}$/.test(value)) return Number(value);
  return /^\d{1,9}(?:s|m|h)$/.test(value) ? value : undefined;
}

export function ollamaChat(origin: string, signal: AbortSignal, request: ChatRequest) {
  const { independentContext, keepAlive = '30m', options, ...payload } = request;
  return fetch(`${origin}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal,
    body: JSON.stringify({
      ...payload,
      stream: false,
      think: false,
      ...(independentContext === undefined ? { keep_alive: keepAlive } : {}),
      options: { num_ctx: independentContext ?? 8192, ...options }
    })
  });
}
