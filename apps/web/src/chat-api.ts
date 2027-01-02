import { passwordErrors } from '@meetmomo/momo-contract';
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

// The new password is one that others would guess (MOMO-US-404).
export const guessable = (error: unknown) =>
  error instanceof RequestError && passwordErrors.some(code => code === error.code);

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
// For what a person waits for, with the buttons shut. A network that passes nothing never says so, and after that there has
// to be another try, as on the phone.
export async function post<T = void>(path: string, body?: unknown): Promise<T> {
  const answer = limit(20_000);
  try {
    return await api<T>(path, 'POST', body, answer.signal);
  } finally {
    answer.end();
  }
}
// Whether that was no clear answer: there is no network, or the server is busy or restarting. It says nothing about the
// login, and what was asked may have happened all the same.
export const unanswered = (error: unknown) => !(error instanceof RequestError && error.status < 500);
// A new password (MOMO-US-509). `lost`: the new ones of earlier tries without a clear answer. One of them may be the
// password by now, and then `current` is wrong although nobody mistyped it.
export async function changePassword(lost: Set<string>, next: string, current?: string) {
  let refused: unknown;
  for (const now of [current, ...[...lost].filter(one => one !== next)])
    try {
      return await post('/password', { current: now, next });
    } catch (error) {
      if (unanswered(error)) lost.add(next);
      if (!(error instanceof RequestError && error.status === 403)) throw error;
      refused = error;
    }
  throw refused;
}
// Ends after `ms`, or with the page, and its reason says which. By hand, because `AbortSignal.any` is missing in browsers
// this page still has to open in, such as Safari before 17.4. Whoever asks for one calls `end` when it is done.
export function limit(ms: number, page?: AbortSignal) {
  const over = new AbortController();
  const { signal } = over;
  const stop = (reason?: unknown) => {
    clearTimeout(timer);
    over.abort(reason);
  };
  const end = () => stop(page?.reason);
  const timer = setTimeout(() => stop(new DOMException('', 'TimeoutError')), ms);
  page?.addEventListener('abort', end, { signal });
  if (page?.aborted) end();
  return { signal, end };
}
// The same, and over as soon as the network is back. Only for what is asked again right away: what was under way may
// have come through all the same.
function wait(page: AbortSignal, ms: number) {
  const waiting = { ...limit(ms, page), online: false };
  const online = () => {
    waiting.online = true;
    waiting.end();
  };
  window.addEventListener('online', online, { signal: waiting.signal });
  return waiting;
}
// For what a page cannot do without: asks until there is a clear answer. `missed` hears of every try without one.
export async function keepAsking<T>(path: string, signal: AbortSignal, missed?: () => void): Promise<T> {
  // The pauses grow and are never quite the same, so that open pages do not all press on a server that is starting.
  for (let pause = 1000; ; pause = Math.min(pause * 2, 16_000)) {
    signal.throwIfAborted();
    const answer = wait(signal, 30_000);
    try {
      return await api<T>(path, 'GET', undefined, answer.signal);
    } catch (error) {
      if (signal.aborted || !unanswered(error)) throw error;
    } finally {
      answer.end();
    }
    if (answer.online) continue;
    missed?.();
    const rest = wait(signal, pause * (0.75 + Math.random() / 2));
    await new Promise(resolve => rest.signal.addEventListener('abort', resolve));
  }
}
// A sound file, played from memory.
export const apiSound = async (path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
  (await request(path, method, body, signal)).blob();
