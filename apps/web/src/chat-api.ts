export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string
  ) {
    super('请求失败');
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/chat${path}`, {
    method,
    signal,
    cache: 'no-store',
    headers: { 'X-Ember': 'chat', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!res.ok) throw new RequestError(res.status, (await res.json().catch(() => null))?.error);
  return res.status === 204 ? (undefined as T) : res.json();
}
