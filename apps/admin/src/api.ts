import { QueryCache, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from './types';
import { stepRefused } from './unsent';

export class Failed extends Error {
  constructor(
    readonly status: number,
    readonly code?: string
  ) {
    super(`${status}`);
  }
}

// A network that swallows everything never says so (MOMO-US-504). What is on the page is asked for every 15 seconds, so
// with 10 more it is known within half a minute to be out of date. A step gets 20 seconds, and then it is given up.
export async function api<T = void>(path: string, body?: unknown, waitMs = body === undefined ? 10_000 : 20_000) {
  const over = new AbortController();
  const timer = setTimeout(() => over.abort(), waitMs);
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
      signal: over.signal,
      ...(body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'X-Momo': 'console', 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          })
    });
    if (!response.ok) throw new Failed(response.status, (await response.json().catch(() => undefined))?.error);
    // Half an answer is none, so it fails here. It may have been a password that is shown once.
    return (response.status === 204 ? undefined : await response.json()) as T;
  } catch (error) {
    throw error instanceof Failed ? error : new Failed(0);
  } finally {
    clearTimeout(timer);
  }
}

const general: Record<number, string> = {
  400: '填的内容不对，没有改动。',
  401: '登录已经结束，请重新登录。',
  403: '没有权限，或者现在不允许这样做。没有改动。',
  404: '找不到，可能已经被删除。没有改动。',
  409: '情况已经变了，没有改动。请刷新再看。',
  410: '用户已经撤回，没有改动。',
  429: '试得太多了，请 15 分钟后再试。'
};
// `own` may name a status, or the one word a refusal came with.
export function failure(error: unknown, own: Record<string, string> = {}) {
  const { status, code } = error instanceof Failed ? error : new Failed(0);
  return (
    own[code ?? ''] ??
    own[status] ??
    general[status] ??
    '没有得到答复，不确定有没有生效。不会自动再发，等页面重新取到数据以后核对。'
  );
}

// After a step that was refused or that nobody answered the list is read again, and it may know how things stand now. This
// is what the window says then, in place of not being sure.
export const nowKnown = (says: string): Record<string, string> =>
  Object.fromEntries([0, 409, 500, 502, 503, 504].map(status => [status, says]));

// A login that ended while a page was open. Everything already on the screen goes with it.
export const signedOut = (error: unknown) => error instanceof Failed && error.status === 401;

// The page keeps nothing by itself: no storage, and what a page fetched goes when that page does.
export const queries: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    // Any list may be the first to hear that the login ended. `/me` decides what is shown.
    onError: error => {
      if (signedOut(error)) void queries.invalidateQueries({ queryKey: ['/me'] });
    }
  }),
  // By itself the library waits for the network: it shows the old list without a word, and it sends a step that somebody
  // pressed long ago once the network is back.
  defaultOptions: {
    queries: { retry: false, gcTime: 0, staleTime: 5000, networkMode: 'always', refetchOnReconnect: true },
    mutations: { retry: false, networkMode: 'always' }
  }
});

// Who is logged in, or null for nobody. That is an answer and no failure: the next question may fail for want of a network,
// and then whoever was here before would seem to be logged in again, or the form somebody is typing in would go.
// Asked again now and then, so a login that ended or a switch that was turned off shows by itself.
export const useMe = () =>
  useQuery({
    queryKey: ['/me'],
    queryFn: () =>
      api<Me>('/me').catch(error => {
        if (signedOut(error)) return null;
        throw error;
      }),
    refetchInterval: 60_000
  });
export function useLoad<T>(path: string, every?: number | ((data?: T) => number | false), enabled = true) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path),
    enabled,
    refetchInterval: typeof every === 'function' ? query => every(query.state.data) : every
  });
}
export function useStep<T>(run: (value: T) => Promise<unknown>, done?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: done,
    // Also after a failure: somebody else may have been faster, and the list should show it. Nobody waits for that list
    // to read why it failed and to close the window. Without any answer the network may be gone, and a list that is being
    // read right now goes on: starting it again with every press would put off the moment the page says so.
    onSettled: (_data, error) => {
      const silent = error instanceof Failed && !error.status;
      if (signedOut(error)) stepRefused();
      const read = client.invalidateQueries(signedOut(error) ? { queryKey: ['/me'] } : {}, { cancelRefetch: !silent });
      return error ? undefined : read;
    }
  });
}
