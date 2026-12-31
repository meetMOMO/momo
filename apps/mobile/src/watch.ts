import { useEffect, useState } from 'react';
import type { HandoffCode, LoginRecord } from '@meetmomo/momo-contract';
import { watch, type WatchState } from '../modules/watch/index.ts';
import { client, withWatch } from './app.ts';
import { Failure } from './client.ts';

// The Momo app on the user's Apple Watch (MOMO-US-609). It has a login of its own, which this phone can start and stop.
// The words that go to the watch are read by apps/watch/Core/Sources/MomoCore/Errand.swift.

// Nothing on Android, in a build without the watch app, and until the system has said whether there is a watch.
export function useWatch() {
  const [state, setState] = useState<WatchState>();
  useEffect(() => {
    if (!withWatch || !watch) return;
    const listener = watch.addListener('change', setState);
    void watch.state().then(setState);
    return () => listener.remove();
  }, []);
  return state;
}

// What the watch reported may be old. Whether its login still holds is for the server to say.
export type Standing = 'missing' | 'signed_out' | 'signed_in' | 'other';
export function standing({ installed, reported }: WatchState, user: string, logins: LoginRecord[]): Standing {
  if (!installed) return 'missing';
  if (!reported.user) return 'signed_out';
  if (reported.user !== user) return 'other';
  return !reported.login || logins.some(({ id }) => id === reported.login) ? 'signed_in' : 'signed_out';
}

const answerMs = 30_000;
const own = ['away', 'silent', 'offline', 'other_server', 'app_outdated', 'too_many'];
async function ask(message: Record<string, string>) {
  let timer: ReturnType<typeof setTimeout>;
  const silence = new Promise<{ problem: string }>(resolve => {
    timer = setTimeout(() => resolve({ problem: 'silent' }), answerMs);
  });
  const { problem } = await Promise.race([watch!.send(message), silence]).finally(() => clearTimeout(timer));
  if (problem) throw new Failure(`watch_${own.includes(problem) ? problem : 'failed'}`, true);
}

// The code goes to the watch and nowhere else, and only while Momo is open there. The watch trades it for its own login.
export async function signInWatch() {
  if (!(await watch!.state()).reachable) throw new Failure('watch_away', true);
  const { code } = await client.call<HandoffCode>('POST', '/sessions/handoff').catch((error: unknown) => {
    // A server from before this was there.
    if (error instanceof Failure && error.code === 'not_found') throw new Failure('watch_server_outdated', false);
    throw error;
  });
  await ask({ do: 'sign_in', code, user: (await client.user())!, server: client.server });
}

export async function signOutWatch({ reported: { user, login } }: WatchState) {
  const message = { do: 'sign_out', ...(login && { login }) };
  // Another account's login cannot be stopped from here. Only the watch itself can leave it.
  if (!login || user !== (await client.user())) return ask(message);
  // On the server first. From then on the login is worth nothing, wherever the watch is.
  await client.call('DELETE', `/sessions/${login}`).catch((error: unknown) => {
    if (!(error instanceof Failure) || error.code !== 'not_found') throw error;
  });
  // A watch that is away finds out by itself.
  await ask(message).catch(() => {});
}
