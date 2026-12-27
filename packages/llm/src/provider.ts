import {
  reviewVerdict,
  syntheticScreen,
  version,
  type Prompt,
  type ReviewVerdict,
  type Screener
} from '@meetmomo/momo-core';

// What the engine needs from a model service: screening, generation, review and escalation, each
// cancellable, plus optional model status, preflight and timing. Adapters live next to this file.
export type { ModelOption as ModelStatus } from '@meetmomo/momo-contract';
import type { ExternalService, ModelOption as ModelStatus } from '@meetmomo/momo-contract';
// Lease and timeouts an engine uses with a provider. A personal model (local or hosted on the user's choice of
// endpoint) is far slower than the synthetic receivers, so its lease outlives a full generation and review.
export type Timing = { leaseMs: number; timeoutMs: number; screenTimeoutMs: number };
export const receiverTiming: Timing = { leaseMs: 15000, timeoutMs: 3500, screenTimeoutMs: 800 };
export const personalTiming: Timing = { leaseMs: 135000, timeoutMs: 60000, screenTimeoutMs: 8000 };
// Tokens an outside service counted for one request. Reported as soon as it answers and before the answer is judged,
// because a reply that is thrown away was charged for too (MOMO-US-408).
export type Usage = { input: number; output: number };
export type Report = (usage: Usage) => void;
export type Provider = {
  modelStatus?: () => Promise<ModelStatus>;
  // Declared by real providers. A provider without it gets personalTiming when it names a model.
  timing?: Timing;
  // `target` identifies the address and model a conversation went to, without revealing either.
  external?: { model: string; target: string; service?: ExternalService };
  localModel?: string;
  preflight?: (signal: AbortSignal) => Promise<void>;
  screen: (input: string, signal: AbortSignal, report?: Report) => ReturnType<Screener>;
  generate: (prompt: Prompt, attemptId: string, signal: AbortSignal, report?: Report) => Promise<string>;
  review: (draft: string, attemptId: string, signal: AbortSignal, report?: Report) => Promise<boolean | ReviewVerdict>;
  escalate: (turnId: string, signal: AbortSignal) => Promise<void>;
  // One fixed sentence, to see whether the service answers (MOMO-US-511). Nothing a user wrote is in it.
  sample?: (signal: AbortSignal, report?: Report) => Promise<string>;
};
// Why a request failed, for whoever is setting the service up. A status or a short code, never the service's own words.
export type Failure = { status?: number; code?: string | number };
// The model behind a provider, as the budget ledger names it: `<service>/<model>` outside, the plain tag on our own
// machines. The deletion page reads the service back from it, so the prefix must stay one of the contract's names.
export const modelLabel = ({ external, localModel }: Provider) =>
  external ? `${external.service ?? 'openai'}/${external.model}` : localModel;

// Only a receiver that explicitly refused work before admission can be retried.
export class Refused extends Error {}
export class Indeterminate extends Error {}
// Nobody was reached, so the request never left: nothing was charged and nobody keeps a copy.
export class Unsent extends Error {}
export function syntheticProvider(origin: URL): Provider {
  if (origin.origin !== 'http://mock:3000' && !['127.0.0.1', 'localhost'].includes(origin.hostname))
    throw new Error('unverified receiver');
  async function post(path: string, payload: unknown, signal: AbortSignal) {
    const res = await fetch(new URL(path, origin), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal
    }).catch(() => {
      throw new Indeterminate();
    });
    if (res.status === 503 && res.headers.get('X-Momo-Admission') === 'refused') throw new Refused();
    if (!res.ok) throw new Indeterminate();
    return res.text().catch(() => {
      throw new Indeterminate();
    });
  }
  return {
    screen: async text => syntheticScreen(text),
    generate: (prompt, id, signal) => post('/chat/generate', { id, prompt }, signal),
    async review(draft, id, signal) {
      const verdict = await post('/chat/review', { id, draft }, signal);
      if (verdict === 'approved') return { approved: true };
      return reviewVerdict({ approved: false, reason: verdict.match(/^rejected:([a-z_]+)$/)?.[1] });
    },
    async escalate(id, signal) {
      if ((await post('/chat/escalate', { id, protocol: version.protocol }, signal)) !== 'received')
        throw new Indeterminate();
    }
  };
}
