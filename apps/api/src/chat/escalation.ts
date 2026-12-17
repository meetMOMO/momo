import type { OncallPlan, Receiver } from '@meetmomo/momo-admission';

// The receiver gets a case reference, protocol, region and reason. Never the user's words or identifier.
export type CasePayload = { case: string; protocol: string; region: string; reason: string };
export type Delivery = (
  receiver: Receiver,
  payload: CasePayload,
  signal: AbortSignal
) => Promise<'accepted' | 'refused'>;
export type Oncall = { plan: () => OncallPlan | undefined; deliver: Delivery };

// A receiver must answer with an explicit status. Anything else counts as an error and moves down the chain.
export const webhook: Delivery = async (receiver, payload, signal) => {
  const res = await fetch(receiver.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error('receiver unavailable');
  }
  const body: unknown = await res.json();
  const status = typeof body === 'object' && body !== null ? (body as { status?: unknown }).status : undefined;
  if (status === 'accepted' || status === 'refused') return status;
  throw new Error('invalid receipt');
};
