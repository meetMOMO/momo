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
  heard?: string;
  // The reply, or a notice that is read out.
  said?: string;
  // A sentence that did not work. The call goes on. `lost`: it was not sent. `unsure`: the call ended before anyone
  // could tell, and the conversation shows which.
  problem?: VoiceProblem | 'lost' | 'unsure' | (string & {});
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
  // The sentence that is being worked on.
  let current: string | undefined;
  // The latest one, also when it is done.
  let latest: string | undefined;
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
    show({ phase: 'ended', ended: { error, retry }, ...(current && { problem: 'unsure' }) });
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
      receive(JSON.parse(data) as VoiceReceive);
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
    for (let after = 0, more = true; more && latest === asked && view.phase !== 'ended';) {
      const page = await client.call<History>('GET', `/conversations/${conversation}/turns?after=${after}`);
      const turn = page.replies.find(({ client_message_id }) => client_message_id === asked);
      if (turn && latest === asked) show({ heard: turn.input ?? undefined, said: turn.reply });
      after = page.cursor;
      more = page.more && !turn;
    }
  }
  // The network is gone, or changed. For a few seconds the call can be taken up again.
  function lost() {
    const first = view.phase !== 'reconnecting';
    socket = undefined;
    if (view.phase === 'ended') return;
    open = false;
    sound.flush();
    if (!call) return finish('offline', true);
    if (first) lostAt = Date.now();
    // Paused calls come back on a tap, not by themselves.
    if (view.phase === 'paused') return;
    if (Date.now() - lostAt > resumeMs + 2000) return finish('call_ended', false);
    show({ phase: 'reconnecting' });
    const mine = ++attempt;
    void sound.wait(first ? 200 : 1000).then(() => {
      if (attempt === mine) return connect();
    });
  }
  function receive(message: VoiceReceive) {
    switch (message.type) {
      case 'ready':
        call = message.call;
        // Said just before the connection was lost. Ask what became of it, and never send it again.
        if (current) send({ type: 'check', message: current });
        if (view.phase === 'paused') return;
        open = true;
        if (!message.resumed) send({ type: 'listen', mode: 'realtime' });
        return show({ phase: 'listening', ended: undefined });
      case 'state':
        if (message.message) current = latest = message.message;
        if (message.state === 'listening') current = undefined;
        if (view.phase === 'paused') return;
        return show({
          phase: message.state,
          // Without a number it only says how things stand after coming back.
          ...(message.state === 'thinking' &&
            message.message && { heard: undefined, said: undefined, problem: undefined })
        });
      case 'heard':
        return show({ heard: message.text });
      case 'reply':
        return show({ said: message.text });
      case 'speaking':
        return show({ said: message.text });
      case 'quiet':
        if (message.why !== 'done') sound.flush();
        return;
      case 'checked':
        if (message.state === 'missing') show({ problem: 'lost' });
        else if (message.state === 'stored' && message.conversation)
          void look(message.message, message.conversation).catch(() => {});
        else if (message.state === 'working') {
          const { message: asked } = message;
          void sound.wait(1000).then(() => send({ type: 'check', message: asked }));
        }
        return;
      case 'problem':
        return show({ problem: message.error });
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
      sound.flush();
      void sound.pause().catch(() => {});
      send({ type: 'interrupt' });
      show({ phase: 'paused' });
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
