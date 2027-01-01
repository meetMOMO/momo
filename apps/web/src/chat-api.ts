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
// Whether that was no clear answer: there is no network, or the server is busy or restarting. It says nothing about the
// login, and what was asked may have happened all the same.
export const unanswered = (error: unknown) => !(error instanceof RequestError && error.status < 500);
// For what a page cannot do without: asks until there is a clear answer. `missed` hears of every try without one.
export async function keepAsking<T>(path: string, signal: AbortSignal, missed?: () => void): Promise<T> {
  // The pauses grow and are never quite the same, so that open pages do not all press on a server that is starting.
  for (let pause = 1000; ; pause = Math.min(pause * 2, 16_000)) {
    try {
      // A network that passes nothing never says so.
      return await api<T>(path, 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(30_000)]));
    } catch (error) {
      if (signal.aborted || !unanswered(error)) throw error;
    }
    missed?.();
    await new Promise<void>(resolve => {
      const over = new AbortController();
      const go = () => {
        over.abort();
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(go, pause * (0.75 + Math.random() / 2));
      window.addEventListener('online', go, over);
      signal.addEventListener('abort', go, over);
    });
  }
}
// A sound file, played from memory.
export const apiSound = async (path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
  (await request(path, method, body, signal)).blob();
