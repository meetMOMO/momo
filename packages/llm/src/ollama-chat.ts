import type { Message } from './companion.js';

type ChatRequest = {
  model: string;
  messages: Message[];
  format?: object;
  options?: { num_predict: number; temperature: number };
  // A separate classifier can keep its smaller context and the server's default retention.
  independentContext?: number;
};

export function ollamaChat(origin: string, signal: AbortSignal, request: ChatRequest) {
  const { independentContext, options, ...payload } = request;
  return fetch(`${origin}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal,
    body: JSON.stringify({
      ...payload,
      stream: false,
      think: false,
      ...(independentContext === undefined ? { keep_alive: '30m' } : {}),
      options: { num_ctx: independentContext ?? 8192, ...options }
    })
  });
}
