import type { PlayerAction, PlayerState } from '@meetmomo/momo-contract';
import { useEffect, useSyncExternalStore } from 'react';
import { api, chatApi, RequestError } from './chat-api';

// The music of this page (MOMO-US-702). The server knows what is played and what comes next, so that “下一首” means the
// same when it is typed, said or pressed. The page only makes the sound and tells when a song has ended.
export type Music = {
  // Nothing before the server answered.
  state?: PlayerState;
  // The browser plays nothing before the person touched the page.
  blocked: boolean;
  // This song could not be fetched or played.
  failed: boolean;
};

// A page of its own: two open pages do not stop each other's music.
export const player = crypto.randomUUID();
let now: Music = { blocked: false, failed: false };
const listeners = new Set<() => void>();
function change(next: Partial<Music>) {
  now = { ...now, ...next };
  for (const listener of listeners) listener();
}

// One for all songs, made for the first login that can play any. A page without music has none.
export let sound: HTMLAudioElement | undefined;
function prepare() {
  if (sound) return;
  sound = new Audio();
  sound.addEventListener('ended', () => {
    if (loaded && now.state) void ask({ do: 'ended', start: now.state.start });
  });
  sound.addEventListener('error', () => {
    // Taking the source away also reports one.
    if (loaded?.ready) change({ failed: true });
  });
}
let url: string | undefined;
// Which beginning of a song is loaded, or being loaded.
let loaded: { song: string; ready: boolean } | undefined;
// A number alone would begin anew when the server does.
const songOf = ({ songs, at, start }: PlayerState) => `${start}/${songs[at!]!.id}`;
// Whoever talks goes first: a reply that is read out.
const waiting = new Set<string>();
let user: string | undefined;

function silence() {
  loaded = undefined;
  sound?.pause();
  sound?.removeAttribute('src');
  if (url) URL.revokeObjectURL(url);
  url = undefined;
}
async function follow() {
  const { state } = now;
  if (!sound || !loaded?.ready) return;
  if (state?.state !== 'playing' || waiting.size) return sound.pause();
  try {
    await sound.play();
    change({ blocked: false });
  } catch (error) {
    // `play` also fails when something paused it meanwhile. That is no problem.
    if ((error as Error).name === 'NotAllowedError') change({ blocked: true });
  }
}
async function load(state: PlayerState) {
  const mine = { song: songOf(state), ready: false };
  silence();
  loaded = mine;
  change({ failed: false });
  try {
    // Safari before 18.4 knows no Opus in Ogg.
    const as = sound?.canPlayType('audio/ogg; codecs=opus') ? '' : '?as=wav';
    const song = encodeURIComponent(state.songs[state.at!]!.id);
    const answer = await fetch(`${chatApi}/songs/${song}/sound${as}`, { headers: { 'X-Momo': 'chat' } });
    if (!answer.ok) throw new RequestError(answer.status);
    const file = await answer.blob();
    if (loaded !== mine) return;
    url = URL.createObjectURL(file);
    sound!.src = url;
    mine.ready = true;
    await follow();
  } catch {
    if (loaded === mine) change({ failed: true });
  }
}
function apply(state: PlayerState) {
  change({ state });
  if (state.state === 'stopped' || state.at === undefined) {
    silence();
    change({ blocked: false, failed: false });
  } else if (loaded?.song !== songOf(state)) void load(state);
  else void follow();
}
// One after another: the answers say what is playing, in the order in which it was asked.
let queue = Promise.resolve();
function ask(action?: PlayerAction) {
  const mine = user;
  queue = queue.then(async () => {
    if (!mine || mine !== user) return;
    try {
      const state = await api<PlayerState>(`/players/${player}`, action ? 'POST' : 'GET', action);
      if (mine === user) apply(state);
    } catch (error) {
      // Nobody is logged in any more. After any other failure what plays goes on.
      if (mine === user && error instanceof RequestError && error.status === 401) leave();
    }
  });
  return queue;
}
function leave() {
  user = undefined;
  silence();
  now = { blocked: false, failed: false };
  change({});
}

export const music = {
  // After an answer, which may have been about music.
  refresh: () => void (user && ask()),
  press: (action: PlayerAction) => void ask(action),
  // Inside a click, which is what the browser waits for.
  unblock: () => void follow(),
  wait(who: string, on: boolean) {
    if (waiting.has(who) === on) return;
    if (on) waiting.add(who);
    else waiting.delete(who);
    void follow();
  },
  // The microphone is open. The music stays, but the person has to be heard over it.
  lower(on: boolean) {
    if (sound) sound.volume = on ? 0.2 : 1;
  }
};
export const useMusic = () =>
  useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => now
  );
// Belongs to whoever is logged in, and ends with the login. No name: this server plays no music.
export function useMusicOf(name?: string) {
  useEffect(() => {
    if (!name) return;
    prepare();
    user = name;
    void ask();
    // The keys for music on a keyboard or on headphones.
    const keys = { play: 'resume', pause: 'pause', nexttrack: 'next', previoustrack: 'previous' } as const;
    for (const [key, order] of Object.entries(keys))
      navigator.mediaSession?.setActionHandler(key as keyof typeof keys, () => music.press({ do: order }));
    return () => {
      for (const key of Object.keys(keys)) navigator.mediaSession?.setActionHandler(key as keyof typeof keys, null);
      leave();
    };
  }, [name]);
}
