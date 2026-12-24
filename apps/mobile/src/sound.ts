import { voice } from '../modules/voice/index.ts';
import type { Line, Sound } from './line.ts';
import { current } from './app.ts';
import { noticeFor, own } from './text.ts';

// The microphone and the loudspeaker of this phone, behind what a call needs (MOMO-US-612). Packets cross into the
// native part as Base64, 60 ms each.
const encode = (packet: Uint8Array) => btoa(String.fromCharCode(...packet));
const decode = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0));

export const microphone = { state: () => voice.permission(), ask: () => voice.ask() };

export function phoneSound(line: () => Line | undefined): Sound {
  let listeners: { remove(): void }[] = [];
  // Asked to stop while the system was still opening the microphone.
  let stopped = false;
  const leave = () => {
    for (const listener of listeners) listener.remove();
    listeners = [];
  };
  return {
    async start(packet) {
      listeners = [
        voice.addListener('packet', ({ data }) => packet(decode(data))),
        // Another call, an alarm, or headphones that were taken off.
        voice.addListener('interrupted', () => line()?.pause()),
        // From the lock screen or the notification.
        voice.addListener('hangUp', () => line()?.end()),
        // The system took the microphone away for good.
        voice.addListener('failed', () => line()?.pause())
      ];
      try {
        await voice.start({ title: own.call.title, text: noticeFor(current().staff), hangUp: own.call.hangUp });
      } catch (error) {
        leave();
        throw error;
      }
      if (stopped) await voice.stop();
    },
    play: packet => voice.play(encode(packet)),
    flush: () => voice.flush(),
    pause: () => voice.pause(),
    resume: () => voice.resume(),
    wait: ms => voice.wait(ms),
    async stop() {
      stopped = true;
      leave();
      await voice.stop();
    }
  };
}
