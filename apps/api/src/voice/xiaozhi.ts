import type { CallDesk, CallEnd, CallOptions, CallProblem, CallSink, Listening, Replied } from './call.js';
import { CallRefused } from './call.js';
import type { Engine } from '../chat/engine.js';
import type { Session } from '../chat/store.js';
import { frameMs, speakRate } from './opus.js';
import { connect, type Line } from './socket.js';

// The WebSocket protocol of the open xiaozhi firmware (MOMO-US-603, 622), as published at
// https://github.com/78/xiaozhi-esp32/blob/main/docs/websocket.md. This file only translates. What happens in a call is
// decided in call.ts. The protocol has no message ids and no error codes, so reasons are shown as an alert.

// Version 1 sends bare Opus. 2 and 3 put a header in front.
export function unpack(version: number, data: Uint8Array): Uint8Array | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (version === 2) {
    if (data.byteLength < 16 || view.getUint16(2) !== 0) return;
    const size = view.getUint32(12);
    return size === data.byteLength - 16 ? data.subarray(16) : undefined;
  }
  if (version === 3) {
    if (data.byteLength < 4 || view.getUint8(0) !== 0) return;
    const size = view.getUint16(2);
    return size === data.byteLength - 4 ? data.subarray(4) : undefined;
  }
  return data;
}
export function pack(version: number, frame: Uint8Array, atMs = 0): Uint8Array {
  if (version !== 2 && version !== 3) return frame;
  const head = version === 2 ? 16 : 4;
  const data = new Uint8Array(head + frame.byteLength);
  const view = new DataView(data.buffer);
  if (version === 2) {
    view.setUint16(0, 2);
    view.setUint32(8, atMs);
    view.setUint32(12, frame.byteLength);
  } else view.setUint16(2, frame.byteLength);
  data.set(frame, head);
  return data;
}

// The device shows a face with each reply.
const faces: Record<string, string> = { warm: 'relaxed', bright: 'happy', gentle: 'neutral' };
const face = (tone: string | null) => faces[tone ?? ''] ?? 'neutral';

type Language = 'zh-CN' | 'en';
const words: Record<
  Language,
  {
    status: string;
    // Nothing is said about an account that does not want to be read to.
    problems: Record<Exclude<CallProblem, 'speech_off'>, string>;
    ends: Partial<Record<CallEnd, string>>;
    refused: Record<CallRefused['code'], string>;
  }
> = {
  'zh-CN': {
    status: '提示',
    problems: {
      no_speech: '没有听清，请再说一次',
      too_long: '这段话超过 90 秒，请分开说',
      text_too_long: '这段话太长了，请分开说',
      busy: '说得太快了，请等我回答完',
      transcription_failed: '没能听出来，请再说一次',
      transcription_limit: '今天能听的次数用完了，请明天再来，或在手机和网页上打字',
      not_sent: '这句话没发出去，请再说一次',
      notice_needed: '说明更新了，请先在手机或网页上看过并同意',
      no_reply: '这次没能回答，可以在手机或网页上看',
      speech_failed: '声音没有放完，可以在手机或网页上看文字',
      speech_limit: '今天朗读的额度用完了，请看文字'
    },
    ends: { elsewhere: '已在另一台设备上接通', login_ended: '这台设备已经解绑', shutdown: '服务正在更新，请稍后再试' },
    refused: {
      recording_unavailable: '现在不能用语音，请在手机或网页上打字',
      recording_consent: '接收录音的服务换了，请在手机或网页上重新同意',
      busy: '现在用的人太多，请稍后再试'
    }
  },
  en: {
    status: 'Notice',
    problems: {
      no_speech: 'I did not catch that. Please say it again.',
      too_long: 'That was longer than 90 seconds. Please say it in parts.',
      text_too_long: 'That was too long. Please say it in parts.',
      busy: 'Please wait until I have answered.',
      transcription_failed: 'I could not make that out. Please say it again.',
      transcription_limit: 'No more listening today. Come back tomorrow, or type on your phone or the page.',
      not_sent: 'That was not sent. Please say it again.',
      notice_needed: 'The notice has changed. Read it and agree to it on your phone or the page.',
      no_reply: 'I could not answer this time. Look on your phone or the page.',
      speech_failed: 'The sound stopped early. The text is on your phone and the page.',
      speech_limit: 'No more reading aloud today. Please read the text.'
    },
    ends: {
      elsewhere: 'Connected on another device',
      login_ended: 'This device is no longer linked',
      shutdown: 'Momo is being updated. Try again soon.'
    },
    refused: {
      recording_unavailable: 'Voice is not available now. Type on your phone or the page.',
      recording_consent: 'Another service would hear you now. Agree again on your phone or the page.',
      busy: 'Too many people are calling. Try again soon.'
    }
  }
};
export const alertWords = words;

// Reasons after which waiting for the next sentence makes no sense. The device goes back to standby.
const final = new Set<CallProblem>(['transcription_limit']);
const thinkingMs = 20_000;

export function xiaozhiLine(
  desk: CallDesk,
  session: Session,
  options: CallOptions,
  {
    version,
    language = 'zh-CN',
    control,
    place
  }: { version: number; language?: Language; control?: DeviceControl; place?: Engine }
) {
  return connect((line: Line, greeted) => {
    const id = crypto.randomUUID();
    const copy = words[language];
    const send = (type: string, body: object) => line.send({ session_id: id, type, ...body });
    const alert = (message: string, emotion = 'neutral') => send('alert', { status: copy.status, message, emotion });
    const opened = performance.now();
    let call: ReturnType<CallDesk['open']> | undefined;
    let binary = version;
    let reply: Replied | undefined;
    let talking = false;
    let lastUnclear = -Infinity;
    // The firmware gives up on a connection that is silent for two minutes, and a reply can take a while.
    let thinking: NodeJS.Timeout | undefined;
    const calm = () => {
      clearInterval(thinking);
      thinking = undefined;
    };
    // What is said one after another is one stretch for the device: after each `stop` it listens again.
    const show = (text: string, tone: string | null) => {
      send('llm', { emotion: face(tone) });
      if (!talking) send('tts', { state: 'start' });
      talking = true;
      send('tts', { state: 'sentence_start', text });
      if (reply?.text === text) reply = undefined;
    };
    const stop = () => {
      // Read on the screen, when nothing could be said.
      if (reply) show(reply.text, reply.tone);
      if (talking) send('tts', { state: 'stop' });
      talking = false;
    };
    const sink: CallSink = {
      state(state) {
        if (state !== 'thinking') calm();
        if (state === 'listening') stop();
        if (state !== 'thinking' || thinking) return;
        const wait = () => send('llm', { emotion: 'thinking' });
        wait();
        thinking = setInterval(wait, thinkingMs);
      },
      heard: (_, text) => send('stt', { text }),
      replied(_, next) {
        reply = next;
        // The words and the number stay on the screen while they are read out (MOMO-US-623).
        if (next.kind !== 'normal' && next.kind !== 'safe') alert(next.text, 'neutral');
      },
      speaking(_, text, tone) {
        calm();
        show(text, tone);
      },
      sound: frame => line.sound(pack(binary, frame, Math.round(performance.now() - opened))),
      quiet(_, why, more) {
        calm();
        if (!more) stop();
      },
      problem(code) {
        calm();
        if (code === 'speech_off') return;
        // A noisy room must not make it beep all the time.
        if (code === 'no_speech') {
          if (performance.now() - lastUnclear < 30_000) return;
          lastUnclear = performance.now();
        }
        alert(copy.problems[code]);
        if (final.has(code)) call?.end('hangup');
      },
      end(why) {
        calm();
        const message = copy.ends[why];
        if (message) alert(message);
        line.close(why === 'flood' ? 4429 : 1000, why);
      }
    };
    function hello(message: Record<string, unknown>) {
      if (call) return;
      const sound = message.audio_params as { format?: unknown } | undefined;
      if (message.transport !== 'websocket' || (sound?.format !== undefined && sound.format !== 'opus'))
        return line.close(4400, 'hello');
      if (message.version === 1 || message.version === 2 || message.version === 3) binary = message.version;
      greeted();
      line.send({
        type: 'hello',
        transport: 'websocket',
        session_id: id,
        audio_params: { format: 'opus', sample_rate: speakRate, channels: 1, frame_duration: frameMs }
      });
      try {
        call = desk.open(session, options, sink, place);
      } catch (error) {
        if (!(error instanceof CallRefused)) throw error;
        alert(copy.refused[error.code]);
        return line.close(1000, error.code);
      }
      const features = message.features as { mcp?: unknown } | undefined;
      if (features?.mcp === true) control?.connected(payload => send('mcp', { payload }));
    }
    return {
      message(message) {
        if (message.type === 'hello') return hello(message);
        if (!call) return line.close(4400, 'hello');
        if (message.type === 'listen') {
          // `detect` only reports the wake word. The sound that belongs to it is not a message.
          if (message.state === 'start') {
            const mode = (['auto', 'manual', 'realtime'] as unknown[]).includes(message.mode)
              ? (message.mode as Listening)
              : 'auto';
            // It says so by itself whenever it is ready again, also when the next answer has already begun. Whoever
            // wants to stop that sends `abort` or presses the button.
            call.listen(mode, mode !== 'manual');
          } else if (message.state === 'stop') call.release();
          else if (message.state === 'detect') call.interrupt();
        } else if (message.type === 'abort') call.interrupt();
        else if (message.type === 'mcp') control?.answered(message.payload);
        // Newer firmware may say more. What is not known here is ignored.
      },
      sound(data) {
        const packet = unpack(binary, data);
        if (packet) call?.sound(packet);
        else line.close(4400, 'frame');
      },
      closed() {
        calm();
        control?.gone();
        call?.end('hangup');
      }
    };
  });
}

// The device's own tools, such as its volume (MOMO-US-625).
export type DeviceControl = {
  connected(send: (payload: object) => void): void;
  answered(payload: unknown): void;
  gone(): void;
};
