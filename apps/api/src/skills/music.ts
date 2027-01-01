import {
  findSong,
  musicOrder,
  musicReply,
  speaksForItself,
  type MusicOrder,
  type MusicOutcome,
  type Song
} from '@meetmomo/momo-core';
import type { PlayerAction, PlayerState } from '@meetmomo/momo-contract';
import { frameMs } from '../voice/opus.js';
import type { Skill } from './desk.js';
import type { Library } from './library.js';

// What each player is playing (MOMO-US-702): the list, which song of it, and whether it goes on. It is kept here and not
// in the page or the device, because a round screen hangs up after every sentence and still has to know what “下一首” is
// next to. In memory only: after a restart nothing plays anyway.
type Player = {
  user: string;
  songs: Song[];
  at: number;
  state: 'playing' | 'paused' | 'stopped';
  // One after another, and not only this one.
  all: boolean;
  // Counts every beginning of a song, so that the same song from its start is not taken for going on with it.
  start: number;
  // How far it got. Only for a call: a page knows by itself.
  ms: number;
  used: number;
  // When hanging up broke it off. Nobody asked for silence then.
  cut?: number;
};
const maxPlayers = 10_000;
const maxPages = 20;
// Long enough to tap a round screen and say “小声一点”, and short enough that no song comes back from an hour ago.
const cutMs = 60_000;

export function musicRoom(library: Library, { random = Math.random, now = () => Date.now() } = {}) {
  const players = new Map<string, Player>();
  function find(key: string) {
    const player = players.get(key);
    if (player) player.used = now();
    return player;
  }
  function keep(key: string, player: Player) {
    players.delete(key);
    players.set(key, player);
    // A login can open any number of pages, and each asks for a player of its own.
    const [login] = key.split('/');
    const pages = [...(key.includes('/') ? players.keys() : [])].filter(other => other.startsWith(`${login}/`));
    if (pages.length > maxPages) players.delete(pages[0]!);
    if (players.size > maxPlayers) players.delete(players.keys().next().value!);
  }
  const begin = (player: Player, at: number) =>
    Object.assign(player, { at, ms: 0, start: player.start + 1, state: 'playing' as const });
  const current = ({ songs, at }: Player) => songs[at]!;

  async function act(key: string, user: string, order: MusicOrder): Promise<MusicOutcome> {
    if (order.do === 'songs') {
      const songs = await library.songs(user);
      return songs.length ? { kind: 'songs', songs } : { kind: 'empty' };
    }
    const player = find(key);
    if (order.do === 'play') {
      const songs = await library.songs(user);
      if (!songs.length) return { kind: 'empty' };
      const { want, all } = order;
      const wanted = want === undefined ? undefined : findSong(want, songs);
      // Any song will do, but not the one they just heard.
      const last = player && current(player).id;
      const others = songs.filter(({ id }) => id !== last);
      const pool = others.length ? others : songs;
      const song = wanted ?? (all ? songs[0]! : pool[Math.floor(random() * pool.length)]!);
      const next: Player = player ?? { user, songs, at: 0, state: 'stopped', all: false, start: 0, ms: 0, used: now() };
      Object.assign(next, { songs, all: !!all });
      begin(next, songs.indexOf(song));
      keep(key, next);
      const missing = want !== undefined && !wanted;
      return { kind: 'playing', song, ...(missing ? { instead: want } : {}), ...(all ? { all } : {}) };
    }
    if (!player) return { kind: 'nothing' };
    const on = player.state !== 'stopped';
    const count = player.songs.length;
    switch (order.do) {
      case 'next':
      case 'previous':
        begin(player, (player.at + (order.do === 'next' ? 1 : count - 1)) % count);
        return { kind: 'playing', song: current(player) };
      case 'again':
        begin(player, player.at);
        return { kind: 'playing', song: current(player) };
      case 'resume':
        if (!on) begin(player, player.at);
        player.state = 'playing';
        return { kind: 'resumed', song: current(player) };
      case 'pause':
        if (!on) return { kind: 'nothing' };
        player.state = 'paused';
        return { kind: 'paused', song: current(player) };
      case 'stop':
        if (!on) return { kind: 'nothing' };
        Object.assign(player, { state: 'stopped', ms: 0 });
        return { kind: 'stopped' };
      case 'current':
        return on ? { kind: 'current', song: current(player), paused: player.state === 'paused' } : { kind: 'nothing' };
    }
  }
  const goesOn = ({ state, all, at, songs }: Player) => state === 'playing' && all && at + 1 < songs.length;
  function ended(key: string, start: number) {
    const player = players.get(key);
    // Something else was asked for meanwhile.
    if (!player || player.start !== start || player.state !== 'playing') return;
    if (goesOn(player)) begin(player, player.at + 1);
    else Object.assign(player, { state: 'stopped', ms: 0 });
  }

  const skill: Skill = {
    id: 'music',
    async take(text, { user, player: key }, language) {
      const state = (key && find(key)?.state) || 'none';
      const order = musicOrder(text, state, await library.songs(user));
      if (!order) return;
      const outcome: MusicOutcome =
        key !== undefined || order.do === 'songs' ? await act(key ?? '', user, order) : { kind: 'unavailable' };
      return { text: musicReply(language, outcome), brief: speaksForItself(outcome) };
    },
    about: async (text, user) => !!musicOrder(text, 'playing', await library.songs(user))
  };
  return {
    skill,
    library,
    // For the buttons of a page.
    async press(key: string, user: string, action: PlayerAction): Promise<PlayerState> {
      if (action.do === 'ended') ended(key, action.start);
      else if (action.do === 'play' && action.song !== undefined) {
        const songs = await library.songs(user);
        const at = songs.findIndex(({ id }) => id === action.song);
        // Its number is a name `findSong` always knows.
        if (at >= 0) await act(key, user, { do: 'play', want: `第${at + 1}首` });
      } else if (action.do === 'play') await act(key, user, { do: 'play', ...(action.all ? { all: true } : {}) });
      else await act(key, user, { do: action.do });
      return this.view(key, user);
    },
    async view(key: string, user: string): Promise<PlayerState> {
      const player = find(key);
      const songs = (player?.songs ?? (await library.songs(user))).map(({ id, title, ms }) => ({ id, title, ms }));
      return player
        ? { state: player.state, songs, at: player.at, all: player.all, start: player.start }
        : { state: 'stopped', songs, all: false, start: 0 };
    },
    // One call's side of it. The server sends the sound there, so it also knows how far a song got.
    inCall(user: string, key: string) {
      return {
        player: key,
        due: () => players.get(key)?.state === 'playing',
        async song() {
          const player = find(key);
          if (player?.state !== 'playing') return;
          const { start, ms } = player;
          const { id, title } = current(player);
          const packets = (await library.sound(user, id))?.packets.slice(Math.floor(ms / frameMs));
          return {
            title,
            packets: packets ?? [],
            // Whether another one comes right after it.
            followed: () => goesOn(player) && player.start === start,
            // How much of it was heard. Nothing at all means that it cannot be played.
            heard(frames: number, whole: boolean) {
              if (player.start !== start) return;
              if (whole || !packets) ended(key, start);
              else if (player.state !== 'stopped') player.ms = ms + frames * frameMs;
            }
          };
        },
        // The next call must not begin with music nobody asked it for. “继续” goes on where it stopped.
        leave() {
          const player = players.get(key);
          if (player?.state === 'playing') Object.assign(player, { state: 'paused', cut: now() });
        },
        // Nobody who was just given a number to call wants the song back by itself.
        hush() {
          const player = players.get(key);
          if (player?.state === 'playing') player.state = 'paused';
        },
        // Asked for every sentence. A round screen has to hang up before it can hear “小声一点”, and that is no reason to
        // lose the song (MOMO-US-628). Whoever says anything else first has moved on.
        goOn(onlyAdjusted: boolean) {
          const player = players.get(key);
          if (player?.cut === undefined) return;
          if (onlyAdjusted && player.state === 'paused' && now() - player.cut <= cutMs) player.state = 'playing';
          player.cut = undefined;
        }
      };
    }
  };
}
export type MusicRoom = ReturnType<typeof musicRoom>;
export type CallMusic = ReturnType<MusicRoom['inCall']>;
