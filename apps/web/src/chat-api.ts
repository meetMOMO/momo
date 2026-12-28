import { serverBuild } from './server-build';

// Switching between personal and synthetic chat always navigates to a new document. The server build has only the
// personal chat, under its own page path.
export const localChat = serverBuild || /^\/local(?:\/|$)/.test(window.location.pathname);
export const chatPath = serverBuild ? '/c' : localChat ? '/local' : '/chat';
// The same chat with the desktop pet (MOMO-US-608).
export const petPath = serverBuild ? '/pet' : '/local/pet';
export const chatApi = localChat ? '/api/local' : '/api/chat';
export const accountChannel = localChat ? 'momo-local-account' : 'momo-account';

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string
  ) {
    super('请求失败');
  }
}

async function request(path: string, method: string, body?: unknown, signal?: AbortSignal) {
  const res = await fetch(`${chatApi}${path}`, {
    method,
    signal,
    cache: 'no-store',
    headers: { 'X-Momo': 'chat', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!res.ok) throw new RequestError(res.status, (await res.json().catch(() => null))?.error);
  return res;
}
export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await request(path, method, body, signal);
  return res.status === 204 ? (undefined as T) : res.json();
}
// A sound file, played from memory.
export const apiSound = async (path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
  (await request(path, method, body, signal)).blob();
