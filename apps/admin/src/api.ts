import { QueryCache, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export class Failed extends Error {
  constructor(
    readonly status: number,
    readonly code?: string
  ) {
    super(`${status}`);
  }
}

export async function api<T = void>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'X-Momo': 'console', 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {})
    });
  } catch {
    throw new Failed(0);
  }
  const data = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) throw new Failed(response.status, data?.error);
  return data as T;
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
  return own[code ?? ''] ?? own[status] ?? general[status] ?? '没有得到答复，不确定有没有生效。请刷新后核对。';
}

// A login that ended while a page was open. Everything already on the screen goes with it.
export const signedOut = (error: unknown) => error instanceof Failed && error.status === 401;

// The page keeps nothing by itself: no storage, and what a page fetched goes when that page does.
export const queries: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    // Any list may be the first to hear that the login ended. `/me` decides what is shown.
    onError: (error, query) => {
      if (signedOut(error) && query.queryKey[0] !== '/me') void queries.invalidateQueries({ queryKey: ['/me'] });
    }
  }),
  defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 5000 }, mutations: { retry: false } }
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
    // Also after a failure: somebody else may have been faster, and the list should show it.
    onSettled: (_data, error) =>
      signedOut(error) ? client.invalidateQueries({ queryKey: ['/me'] }) : client.invalidateQueries()
  });
}
