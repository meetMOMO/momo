import { apiBase, appHeader } from '@meetmomo/momo-contract/api';
import type { AppTokens, HandoffCode } from '@meetmomo/momo-contract';

// Talks to /api/v1 (MOMO-US-602). Knows about tokens and error codes, and nothing about screens.
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Init = { method: Method; headers: Record<string, string>; body?: string; signal?: AbortSignal };
export type Answer = Pick<Response, 'status' | 'ok' | 'json' | 'body' | 'arrayBuffer'>;
export type Fetch = (url: string, init: Init) => Promise<Answer>;
export type Vault = { read(): Promise<AppTokens | undefined>; write(tokens: AppTokens | undefined): Promise<void> };

// `code` is one of the published ones, or `offline` when there was no answer at all. What a code this app does not know
// means is said by `retry`.
export class Failure extends Error {
  readonly code: string;
  readonly retry: boolean;
  constructor(code: string, retry: boolean) {
    super(code);
    this.code = code;
    this.retry = retry;
  }
}
const offline = () => new Failure('offline', true);
// What a page says about anything that went wrong. Without an answer of the server's it was this phone, such as a safe
// storage that refuses, and a button that then does nothing looks broken.
export const told = (error: unknown) => (error instanceof Failure ? error : new Failure('device', true));
// A token is exchanged a little before it ends, so that a call or a stream never starts with one that is over.
const earlyMs = 60_000;
// A network that is there but passes nothing never says so. Until the answer begins, not until it is complete.
const answerMs = 20_000;

export type Client = ReturnType<typeof apiClient>;
export function apiClient({
  server,
  app,
  fetch,
  vault,
  now = Date.now,
  ended
}: {
  server: string;
  // `ios/1.2.0`
  app: string;
  fetch: Fetch;
  vault: Vault;
  now?: () => number;
  // The login is over, or this app is too old. Called once for each.
  ended: (why: 'signed_out' | 'app_outdated') => void;
}) {
  let tokens: Promise<AppTokens | undefined> | undefined;
  let exchange: Promise<AppTokens> | undefined;
  // Somebody is logging out. Each one has an object of its own.
  let leaving: object | undefined;
  const current = () => (tokens ??= vault.read());
  // Somebody may have logged in since `used` was taken. What was asked with it is not for their login.
  async function same(used: AppTokens) {
    const held = await current();
    // A pair that an older app has stored does not say which login it is.
    const mark = used.login ? 'login' : 'user';
    return held?.[mark] === used[mark] ? held : undefined;
  }

  async function keep(next: AppTokens | undefined) {
    // Stored first. Should the app die in between, the pair before is still good, because the new one was never used.
    // On the way out nothing is stored any more.
    if (!next || !leaving) await vault.write(next);
    tokens = Promise.resolve(next);
  }
  async function send(method: Method, path: string, access?: string, body?: object, signal?: AbortSignal) {
    let response: Answer;
    const limit = new AbortController();
    const stop = () => limit.abort();
    const timer = setTimeout(stop, answerMs);
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      response = await fetch(`${server}${apiBase}${path}`, {
        method,
        headers: {
          [appHeader]: app,
          ...(body && { 'Content-Type': 'application/json' }),
          ...(access && { Authorization: `Bearer ${access}` })
        },
        body: body && JSON.stringify(body),
        signal: limit.signal
      });
    } catch (error) {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) throw error;
      throw offline();
    } finally {
      clearTimeout(timer);
    }
    if (response.ok) return response;
    // Anything that is not our own answer came from something in between, such as a hotel's login page.
    const { error, retry } = ((await response.json().catch(() => ({}))) ?? {}) as { error?: unknown; retry?: unknown };
    if (typeof error !== 'string') throw new Failure('busy', true);
    if (error === 'app_outdated') ended('app_outdated');
    throw new Failure(error, retry === true);
  }
  // One exchange at a time: a refresh token that is used twice ends the login.
  const renew = (from: AppTokens) => (exchange ??= trade('/login/refresh', from, (next: AppTokens) => next));
  function trade<T>(path: '/login/refresh' | '/sessions/handoff', from: AppTokens, tokensOf: (answer: T) => AppTokens) {
    return (async () => {
      try {
        const answer = (await (await send('POST', path, undefined, { refresh: from.refresh })).json()) as T;
        const next = tokensOf(answer);
        if (await same(from)) await keep(next);
        return next;
      } catch (error) {
        if (error instanceof Failure && error.code === 'signed_out' && (await same(from))) {
          await keep(undefined);
          ended('signed_out');
        }
        throw error;
      }
    })().finally(() => (exchange = undefined));
  }
  async function access() {
    const held = await current();
    if (!held) throw new Failure('signed_out', false);
    return Date.parse(held.accessExpires) - now() < earlyMs ? renew(held) : held;
  }
  async function request(method: Method, path: string, body?: object, signal?: AbortSignal) {
    const used = await access();
    try {
      return await send(method, path, used.access, body, signal);
    } catch (error) {
      if (!(error instanceof Failure) || error.code !== 'signed_out') throw error;
      // The phone's clock may be wrong, or another request already has the next pair.
      const held = await same(used);
      if (!held) throw error;
      const next = held.access === used.access ? await renew(held) : held;
      try {
        return await send(method, path, next.access, body, signal);
      } catch (again) {
        if (again instanceof Failure && again.code === 'signed_out' && (await same(used))) {
          await keep(undefined);
          ended('signed_out');
        }
        throw again;
      }
    }
  }
  return {
    server,
    request,
    async call<T = void>(method: Method, path: string, body?: object, signal?: AbortSignal): Promise<T> {
      const response = await request(method, path, body, signal);
      return (response.status === 204 ? undefined : await response.json()) as T;
    },
    // Without a login, such as the receipt of a deletion.
    async open<T>(method: Method, path: string, body?: object): Promise<T> {
      return (await (await send(method, path, undefined, body)).json()) as T;
    },
    // For a call, which is no request.
    async headers(): Promise<Record<string, string>> {
      return { [appHeader]: app, Authorization: `Bearer ${(await access()).access}` };
    },
    // Every way in ends with a login of this phone, also a signup (MOMO-US-615).
    async enter(way: '/login' | '/login/apple' | '/register' | '/register/apple', body: object) {
      const next = (await (await send('POST', way, undefined, body)).json()) as AppTokens;
      // Whoever was here before may still be waiting for the answer to their logout.
      leaving = undefined;
      await keep(next);
      return next.user;
    },
    // A code for another device of the same person (MOMO-US-609). It comes with a new pair of tokens, which is stored before
    // anybody gets the code. The exchange before it settles which pair is the newest, should an answer have got lost.
    async handoff(): Promise<string> {
      const held = await current();
      if (!held) throw new Failure('signed_out', false);
      let next = await renew(held);
      while (exchange) next = await exchange;
      let code: string;
      await (exchange = trade('/sessions/handoff', next, (answer: HandoffCode) => {
        code = answer.code;
        return answer.tokens;
      }));
      return code!;
    },
    user: async () => (await current())?.user,
    // Leaving has to work without a connection too. `false`: the server never heard of it, so there the login goes on.
    async logout() {
      const held = await current();
      const mine = (leaving = {});
      try {
        // Gone from the phone before the server is told, which may take long and not outlive the app. Done again below.
        await vault.write(undefined).catch(() => {});
        if (held) await request('POST', '/logout');
        return true;
      } catch (error) {
        // Another request may have heard meanwhile that the login is over.
        return (error instanceof Failure && error.code === 'signed_out') || !(await current());
      } finally {
        // A new pair that is still on its way must not come after it.
        await exchange?.catch(() => {});
        // Somebody who has logged in meanwhile stays.
        if (leaving === mine) {
          leaving = undefined;
          await keep(undefined);
        }
      }
    }
  };
}
