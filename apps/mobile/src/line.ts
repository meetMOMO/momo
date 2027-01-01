import { apiBase } from '@meetmomo/momo-contract/api';
import {
  resumeMs,
  voiceEnds,
  voicePath,
  type VoiceEnd,
  type VoiceProblem,
  type VoiceReceive,
  type VoiceSend
} from '@meetmomo/momo-contract/voice';
import type { History } from '@meetmomo/momo-contract';
import { Failure, type Client } from './client.ts';

// One call from the phone's side (MOMO-US-605, 612): the connection, what is shown, and coming back after the network
// was lost. Microphone and loudspeaker are behind `Sound`.
export type Sound = {
  // Microphone and loudspeaker on. `packet` gets Opus, 60 ms at most.
  start(packet: (packet: Uint8Array) => void): Promise<void>;
  play(packet: Uint8Array): void;
  // Silence at once, whatever is still waiting to be played.
  flush(): void;
  // Nothing is recorded while paused.
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  // Waits also while the phone is locked.
  wait(ms: number): Promise<void>;
};
export type Phase = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'reconnecting' | 'paused' | 'ended';
export type CallView = {
  phase: Phase;
  // What sounds while `speaking` is a song, and no voice.
  song?: boolean;
  heard?: string;
  // The reply, or a notice that is read out.
  said?: string;
  // A sentence that did not work. The call goes on. `lost`: it was not sent. `unsure`: the call ended before anyone
  // could tell, and the conversation shows which.
  problem?: VoiceProblem | 'lost' | 'unsure' | (string & {});
  // Back after a lost connection, and nothing tells whether something was said into the dead one. The user knows.
  sayAgain?: boolean;
  ended?: { error: VoiceEnd | 'offline' | 'microphone' | (string & {}); retry: boolean };
};
type Socket = {
  binaryType?: string;
  readyState: number;
  send(data: string | Uint8Array): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data?: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};
export type Dial = (url: string, headers: Record<string, string>) => Socket;

// The server says something every five seconds. This much silence means that the network is gone, although nothing told
// us so.
const silentMs = 12_000;

export type Line = ReturnType<typeof openLine>;
export function openLine(
  client: Client,
  dial: Dial,
  sound: Sound,
  { conversation, receiver }: { conversation?: string; receiver?: string }
) {
  let view: CallView = { phase: 'connecting' };
  const listeners = new Set<() => void>();
  const show = (change: Partial<CallView>) => {
    view = { ...view, ...change };
    for (const listener of listeners) listener();
  };
  let socket: Socket | undefined;
  let call: string | undefined;
  // Microphone sound goes out only between `listen` and a pause or a lost connection.
  let open = false;
  // The sentence that is being worked on, until it is known what came of it.
  let current: string | undefined;
  // The latest one, also when it is done, and all that was told about it. The server repeats that after a lost connection.
  let latest: string | undefined;
  const told = new Set<string>();
  // The sentences of which the app was told what came of them.
  const settled = new Set<string>();
  // Which sentence the last text that was read out belongs to. A song has a number of its own.
  let read: string | undefined;
  // Back again, and nothing has come yet that explains what became of the last words.
  let unexplained = false;
  // The problem on the screen does not tell which sentence it was about. Kept over another loss, it would hide that the
  // next one went the same way.
  let passing = false;
  // When the connection was lost, until the call is taken up again.
  let lostAt = 0;
  let heardAt = 0;
  // Counts up whenever a planned attempt to connect is no longer wanted.
  let attempt = 0;

  const send = (message: VoiceSend) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };
  function finish(error: NonNullable<CallView['ended']>['error'], retry: boolean) {
    if (view.phase === 'ended') return;
    attempt++;
    open = false;
    const old = socket;
    socket = undefined;
    old?.close();
    sound.flush();
    void sound.stop().catch(() => {});
    show({ phase: 'ended', ended: { error, retry }, sayAgain: undefined, ...(current && { problem: 'unsure' }) });
  }
  async function connect() {
    let headers: Record<string, string>;
    try {
      headers = await client.headers();
    } catch (error) {
      const failure = error instanceof Failure ? error : new Failure('offline', true);
      return failure.retry ? lost() : finish(failure.code, false);
    }
    if (view.phase === 'ended') return;
    const next = dial(`${client.server.replace(/^http/, 'ws')}${apiBase}${voicePath}`, headers);
    socket = next;
    next.binaryType = 'arraybuffer';
    next.onopen = () => send(call ? { type: 'start', resume: call } : { type: 'start', conversation, receiver });
    next.onmessage = ({ data }) => {
      if (socket !== next) return;
      heardAt = Date.now();
      if (typeof data !== 'string') {
        if (view.phase !== 'paused') sound.play(new Uint8Array(data as ArrayBuffer));
        return;
      }
      const message = JSON.parse(data) as VoiceReceive;
      if (!repeated(message, data)) receive(message);
    };
    next.onclose = next.onerror = () => {
      if (socket === next) lost();
    };
    void listenFor(next);
  }
  async function listenFor(mine: Socket) {
    heardAt = Date.now();
    while (socket === mine) {
      const left = heardAt + silentMs - Date.now();
      if (left <= 0) {
        lost();
        return mine.close();
      }
      await sound.wait(left);
    }
  }
  // Its answer went to a connection that was already dead. The conversation has it, and tells the oldest first.
  async function look(asked: string, conversation: string) {
    const wanted = () => latest === asked && !settled.has(asked) && view.phase !== 'ended';
    for (let after = 0, more = true; more && wanted();) {
      const page = await client.call<History>('GET', `/conversations/${conversation}/turns?after=${after}`);
      const turn = page.replies.find(({ client_message_id }) => client_message_id === asked);
      if (turn && wanted()) explain({ heard: turn.input ?? undefined, said: turn.reply });
      after = page.cursor;
      more = page.more && !turn;
    }
  }
  // The network is gone, or changed. For a few seconds the call can be taken up again.
  function lost() {
    const first = !lostAt;
    socket = undefined;
    if (view.phase === 'ended') return;
    open = false;
    sound.flush();
    if (!call) return finish('offline', true);
    if (first) lostAt = Date.now();
    // Paused calls come back on a tap, not by themselves.
    if (view.phase === 'paused') return;
    if (Date.now() - lostAt > resumeMs + 2000) return finish('call_ended', false);
    show({ phase: 'reconnecting', sayAgain: undefined, ...(passing && { problem: undefined }) });
    const mine = ++attempt;
    void sound.wait(first ? 200 : 1000).then(() => {
      if (attempt === mine) return connect();
    });
  }
  // Something new about what was said, so the user need not wonder.
  function explain(change: Partial<CallView>) {
    unexplained = false;
    show({ ...change, sayAgain: undefined });
  }
  function answer(message: string) {
    settled.add(message);
    if (message === current) current = undefined;
  }
  // What came before the connection was lost is on the screen already. How things stand comes after the repetition.
  function repeated(message: VoiceReceive, data: string) {
    if (!('message' in message) || !message.message) return false;
    if (message.type === 'state') return message.state === 'thinking' && message.message === latest;
    if (message.type !== 'heard' && message.type !== 'reply' && message.type !== 'problem') return false;
    const known = told.size === told.add(data).size;
    // A notice that was read before the answer took its place on the screen.
    if (known && message.type === 'reply' && read === message.message && view.said !== message.text)
      show({ said: message.text });
    return known;
  }
  function receive(message: VoiceReceive) {
    switch (message.type) {
      case 'ready':
        call = message.call;
        lostAt = 0;
        // Said just before the connection was lost. Ask what became of it, and never send it again.
        if (current) send({ type: 'check', message: current });
        if (view.phase === 'paused') return;
        open = true;
        unexplained = message.resumed;
        // First comes what the lost connection may have swallowed, and then how things stand.
        if (message.resumed) return;
        send({ type: 'listen', mode: 'realtime' });
        return show({ phase: 'listening', ended: undefined });
      case 'state': {
        const { state, message: number } = message;
        const phase = view.phase === 'paused' ? view.phase : state;
        // Without a number it only says how things stand after coming back.
        if (state === 'thinking' && number) {
          current = latest = number;
          told.clear();
          return explain({ phase, heard: undefined, said: undefined, problem: undefined });
        }
        // Everything that is said belongs to a message. A song answers none.
        if (state !== 'listening') return show({ phase, song: state === 'speaking' && !number });
        current = undefined;
        const sayAgain = unexplained;
        unexplained = false;
        return show({ phase, ...(sayAgain && { sayAgain }) });
      }
      case 'heard':
        return explain({ heard: message.text });
      case 'reply':
        answer(message.message);
        return explain({ said: message.text });
      case 'speaking':
        read = message.message;
        return show({ said: message.text });
      case 'quiet':
        if (message.why !== 'done') sound.flush();
        return;
      case 'checked':
        // It was told meanwhile what came of it. The screen may show a later sentence by now.
        if (settled.has(message.message)) return;
        if (message.state === 'missing') {
          passing = true;
          explain({ problem: 'lost' });
        } else if (message.state === 'stored' && message.conversation)
          void look(message.message, message.conversation).catch(() => {});
        else if (message.state === 'working') {
          const { message: asked } = message;
          void sound.wait(1000).then(() => send({ type: 'check', message: asked }));
        }
        return;
      case 'problem':
        passing = !message.message;
        if (message.message) answer(message.message);
        return explain({ problem: message.error });
      case 'end':
        return finish(message.error in voiceEnds || !message.retry ? message.error : 'busy', message.retry);
      // A newer server may say more. What is not known here changes nothing.
    }
  }

  return {
    get: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async start() {
      try {
        await sound.start(packet => {
          if (open && socket?.readyState === 1) socket.send(packet);
        });
      } catch {
        return finish('microphone', false);
      }
      if (view.phase === 'connecting') await connect();
    },
    // Another call, an alarm, or headphones that were pulled out. Nothing is recorded or played until a tap.
    pause() {
      if (view.phase === 'ended' || view.phase === 'paused') return;
      open = false;
      attempt++;
      unexplained = false;
      sound.flush();
      void sound.pause().catch(() => {});
      send({ type: 'interrupt' });
      show({ phase: 'paused', sayAgain: undefined });
    },
    async resume() {
      if (view.phase !== 'paused') return;
      try {
        await sound.resume();
      } catch {
        return finish('microphone', false);
      }
      if (view.phase !== 'paused') return;
      if (socket?.readyState === 1) {
        open = true;
        // Starts afresh: half a sentence from before the pause is not a sentence.
        send({ type: 'listen', mode: 'realtime' });
        return show({ phase: 'listening' });
      }
      // The old call is over by now, and the user asked for it: a new one in the same conversation.
      call = undefined;
      show({ phase: 'connecting' });
      await connect();
    },
    // The reply is read out, but the user has heard enough.
    quiet() {
      sound.flush();
      send({ type: 'interrupt' });
    },
    end() {
      send({ type: 'end' });
      finish('hangup', false);
    }
  };
}
