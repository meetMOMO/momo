import { concat, hex, number32, same, text, unhex, utf8 } from './bytes.js';
import { lock } from './channel.js';
import { LinkError, type LinkProblem } from './errors.js';
import { checkFace } from './face-pack.js';
import { assembler, smallestPart, split } from './frames.js';
import { channelKeys, proof } from './keys.js';
import { codeScalar, scalar, spake2 } from './spake2.js';

// Speaks to one round display over Bluetooth (MOMO-US-627). It knows nothing about pages, accounts or a particular kind
// of Bluetooth, so the phone app and the web page share it. BLUETOOTH.md in the momo_esp32 repository has the protocol.
export const displayService = 'd9034700-6c8c-498d-9e22-091ca74f1460';
export const displayWrites = 'd9034701-6c8c-498d-9e22-091ca74f1460';
export const displayNotices = 'd9034702-6c8c-498d-9e22-091ca74f1460';

export interface Wire {
  // Resolves once the system took the part. `answered`: wait until the display has it.
  write(part: Uint8Array, answered: boolean): Promise<void>;
  // Called once, before anything is written.
  listen(on: { part(part: Uint8Array): void; closed(): void }): void;
  close(): unknown;
}
export type Random = (count: number) => Uint8Array;

const problems: LinkProblem[] = ['closed', 'version', 'protocol', 'expired', 'code', 'blocked', 'busy'];
const refusals: Record<string, LinkProblem> = {
  busy: 'busy',
  rejected: 'rejected',
  storage: 'storage',
  invalid: 'invalid'
};

export type About = {
  id: string;
  linked: boolean;
  hasFace: boolean;
  online: boolean;
  busy: boolean;
  firmware: string;
};
export type DisplayLanguage = 'zh' | 'en';
export type DisplaySettings = {
  light: number;
  animate: 0 | 1;
  sleep: 0 | 1 | 2 | 3;
  volume: 0 | 1 | 2 | 3;
  // Somebody told it to be silent (MOMO-US-628). Only a voice does that, and choosing any volume ends it.
  muted?: 1;
  // Missing until somebody chose one. The screen shows both until then.
  language?: DisplayLanguage;
};
export type DisplayState = {
  wifi: { state: 'off' | 'joining' | 'online' | 'waiting' | 'testing'; name?: string };
  // `ticket`: it will be linked as soon as it is online. `code`: the server gave it digits for the web page.
  link: 'off' | 'ticket' | 'asking' | 'code' | 'closed' | 'offline' | 'linked' | 'refused';
  settings: DisplaySettings;
  face: { ready: boolean; crc: number; size: number };
};
type Answer = { id?: number; ok?: boolean; error?: string; event?: string; next?: number } & Record<string, unknown>;

const answerMs = 6000;
// The display tries the network for 25 seconds, and checks a face before it answers.
const patience: Record<string, number> = { join: 32_000, scan: 15_000, 'face-end': 15_000, face: 15_000 };
export const faceChunk = 960;
const ahead = 4;

export type DisplayLink = Awaited<ReturnType<typeof openLink>>;
export async function openLink(wire: Wire, random: Random) {
  const phone = random(16);
  const collect = assembler();
  let room = smallestPart;
  let open = true;
  let greeted: ((message: Uint8Array) => void) | undefined;
  let keys: { mine: ReturnType<typeof lock>; theirs: ReturnType<typeof lock> } | undefined;
  let asked = 0;
  const waiting = new Map<number, (answer: Answer | LinkError) => void>();
  const events = new Set<(answer: Answer) => void>();
  const endings = new Set<() => void>();
  let fail: ((error: LinkError) => void) | undefined;

  const ended = () => {
    if (!open) return;
    open = false;
    const error = new LinkError('closed');
    fail?.(error);
    for (const answer of waiting.values()) answer(error);
    waiting.clear();
    for (const end of endings) end();
  };
  const close = () => {
    ended();
    void Promise.resolve(wire.close()).catch(() => {});
  };
  const listen = {
    part(part: Uint8Array) {
      const message = collect(part);
      if (!message || !open) return;
      if (message[0] !== 0x10) {
        greeted?.(message);
        return;
      }
      let plain: Uint8Array;
      try {
        if (!keys) throw new Error('too early');
        plain = keys.theirs.open(message);
      } catch {
        // Somebody changed it, or a part got lost. Nothing after it can be read either.
        return close();
      }
      if (plain[0] !== 0) return;
      let answer: Answer;
      try {
        answer = JSON.parse(text(plain.subarray(1))) as Answer;
      } catch {
        return;
      }
      if (answer.event) for (const event of events) event(answer);
      else if (answer.id !== undefined) waiting.get(answer.id)?.(answer);
    },
    closed: ended
  };
  wire.listen(listen);

  // Parts of two messages must never mix, and sealed messages have to arrive in the order of their numbers.
  let line = Promise.resolve();
  const send = (message: Uint8Array, answered = true) => {
    line = line.then(async () => {
      for (const part of split(message, room)) {
        if (!open) return;
        await wire.write(part, answered);
      }
    });
    line = line.catch(close);
    return line;
  };

  // One message and the answer to it, before there is an encrypted channel.
  async function ask(message: Uint8Array, kind: number, ms = answerMs) {
    if (!open) throw new LinkError('closed');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const answer = await new Promise<Uint8Array>((resolve, reject) => {
        fail = reject;
        greeted = resolve;
        // An answer that comes later must not be taken for the answer to the next question.
        timer = setTimeout(close, ms);
        void send(message);
      });
      if (answer[0] === 0xff) throw new LinkError(problems[answer[1] ?? 0] ?? 'protocol');
      if (answer[0] !== kind) throw new LinkError('protocol');
      return answer.subarray(1);
    } finally {
      clearTimeout(timer);
      greeted = fail = undefined;
    }
  }

  let hello: Uint8Array;
  try {
    hello = await ask(concat(Uint8Array.of(0x01, 2), phone), 0x81);
    if (hello[0] !== 2) throw new LinkError('version');
    if (hello.length < 27) throw new LinkError('protocol');
  } catch (error) {
    close();
    throw error;
  }
  const flags = hello[1]!;
  const id = hello.subarray(2, 10);
  const display = hello.subarray(10, 26);
  room = Math.max(smallestPart, hello[26]!);
  const about: About = {
    id: hex(id),
    linked: !!(flags & 1),
    hasFace: !!(flags & 2),
    online: !!(flags & 4),
    busy: !!(flags & 8),
    firmware: text(hello.subarray(27))
  };
  const encrypt = (secret: Uint8Array) => {
    const channel = channelKeys(secret, phone, display);
    keys = { mine: lock(channel.phone), theirs: lock(channel.display) };
  };
  const speak = (plain: Uint8Array, answered = true) => {
    if (!keys || !open) throw new LinkError('closed');
    // Sealed and queued in one go, so that the order stays.
    return send(keys.mine.seal(plain), answered);
  };

  async function request<T = Answer>(op: string, fields: Record<string, unknown> = {}): Promise<T> {
    const number = ++asked;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = await new Promise<Answer | LinkError>(resolve => {
      waiting.set(number, resolve);
      timer = setTimeout(() => resolve(new LinkError('closed')), patience[op] ?? answerMs);
      try {
        void speak(concat(Uint8Array.of(0), utf8(JSON.stringify({ id: number, op, ...fields }))));
      } catch (error) {
        resolve(error as LinkError);
      }
    }).finally(() => {
      clearTimeout(timer);
      waiting.delete(number);
    });
    if (answer instanceof LinkError) throw answer;
    if (!answer.ok) throw new LinkError(refusals[answer.error ?? ''] ?? 'invalid');
    return answer as T;
  }

  return {
    about,
    // Both go to the server, which answers with the secret of this connection.
    random: { phone: hex(phone), display: hex(display) },
    get open() {
      return open;
    },
    // A display of this account. `secret` comes from the server.
    async prove(secret: string) {
      const key = unhex(secret);
      const theirs = await ask(concat(Uint8Array.of(0x02), proof(key, 'phone')), 0x82);
      if (!same(theirs, proof(key, 'display'))) {
        close();
        throw new LinkError('fake');
      }
      encrypt(key);
    },
    // Any other display. Returns for how many seconds its digits are good.
    async showCode() {
      const [seconds = 0] = await ask(Uint8Array.of(0x03), 0x83);
      return seconds;
    },
    async enterCode(code: string) {
      const run = spake2('a', codeScalar(code, id, display), scalar(random(48)), {
        a: concat(utf8('momo phone'), phone),
        b: concat(utf8('momo display'), id, display)
      });
      const answer = await ask(concat(Uint8Array.of(0x04), run.share), 0x84);
      let agreed;
      try {
        agreed = run.finish(answer.subarray(0, 65));
      } catch {
        throw new LinkError('protocol');
      }
      if (!same(answer.subarray(65), agreed.b)) throw new LinkError('code');
      await ask(concat(Uint8Array.of(0x05), agreed.a), 0x85);
      encrypt(agreed.secret);
    },
    request,
    async face(pack: Uint8Array, progress: (part: number) => void = () => {}) {
      const { crc } = checkFace(pack);
      await request('face', { size: pack.length, crc });
      let arrived = 0;
      let wake = () => {};
      const event = (answer: Answer) => {
        if (answer.event !== 'face' || typeof answer.next !== 'number') return;
        arrived = answer.next;
        progress(arrived / pack.length);
        wake();
      };
      const end = () => wake();
      events.add(event);
      endings.add(end);
      try {
        for (let at = 0; at < pack.length; at += faceChunk) {
          // More would not fit into the memory of the display.
          while (at - arrived >= ahead * faceChunk) {
            const before = arrived;
            let timer: ReturnType<typeof setTimeout> | undefined;
            await new Promise<void>(resolve => {
              wake = resolve;
              timer = setTimeout(resolve, answerMs);
            });
            clearTimeout(timer);
            if (!open || arrived === before) throw new LinkError('closed');
          }
          await speak(concat(Uint8Array.of(1), number32(at), pack.subarray(at, at + faceChunk)), false);
        }
        await request('face-end');
      } finally {
        events.delete(event);
        endings.delete(end);
      }
    },
    onState(listener: (state: DisplayState) => void) {
      const event = (answer: Answer) => {
        if (answer.event === 'state') listener(answer as unknown as DisplayState);
      };
      events.add(event);
      return () => events.delete(event);
    },
    onEnd(listener: () => void) {
      endings.add(listener);
      return () => endings.delete(listener);
    },
    close
  };
}
