import type { OncallPlan, Receiver } from '@meetmomo/momo-admission';

// The receiver gets a case reference, protocol, region and reason. Never the user's words or identifier.
export type CasePayload = { case: string; protocol: string; region: string; reason: string };
export type Delivery = (
  receiver: Receiver,
  payload: CasePayload,
  signal: AbortSignal
) => Promise<'accepted' | 'refused'>;
export type Oncall = { plan: () => OncallPlan | undefined; deliver: Delivery };

// The console inside the server's own network, which passes it on to the group of whoever is on duty (MOMO-US-504). The
// key goes nowhere else. A plan may also name receivers that answer for themselves.
export const consoleHost = 'admin';
export const pageDuty =
  (key: string | undefined): Delivery =>
  (receiver, payload, signal) =>
    page(
      receiver,
      { ...payload, receiver: receiver.id },
      signal,
      key && new URL(receiver.endpoint).hostname === consoleHost ? { Authorization: `Bearer ${key}` } : {}
    );
export const webhook: Delivery = (receiver, payload, signal) => page(receiver, payload, signal);

// A receiver must answer with an explicit status. Anything else counts as an error and moves down the chain.
async function page(receiver: Receiver, payload: object, signal: AbortSignal, headers: Record<string, string> = {}) {
  const res = await fetch(receiver.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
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
}
