import { concat, hex, same, text, unhex, utf8 } from './bytes.js';
import { lock } from './channel.js';
import { crc32 } from './face-pack.js';
import { assembler, split } from './frames.js';
import { channelKeys, displayId, proof, sessionSecret } from './keys.js';
import type { DisplayState, Random, Wire } from './link.js';
import { codeScalar, scalar, spake2 } from './spake2.js';

// A round display made of nothing, for tests. It keeps to the same protocol as the firmware, which has its own tests
// with the same numbers (link-vectors.json).
export type FakeDisplay = ReturnType<typeof fakeDisplay>;
export function fakeDisplay({
  random,
  token,
  networks = ['Home', '咖啡馆'],
  password = 'password',
  address = 'aa:bb:cc:dd:ee:ff',
  client = '7c1f1a52-8f0e-4e6e-9d7c-0a5f3b1c2d3e',
  room = 182
}: {
  random: Random;
  token?: string;
  networks?: string[];
  password?: string;
  address?: string;
  client?: string;
  room?: number;
}) {
  const id = displayId(address, client);
  const state: DisplayState = {
    wifi: { state: 'off' },
    link: token ? 'linked' : 'off',
    settings: { light: 65, animate: 1, sleep: 0, volume: 1 },
    face: { ready: true, crc: 0, size: 0 }
  };
  const display = {
    id,
    state,
    // The digits on its screen, if it shows any.
    code: undefined as string | undefined,
    ticket: undefined as string | undefined,
    blocked: false,
    // Wrong tries. Like the real one it goes on counting over new digits and new connections.
    tried: 0,
    // It is talking or taking a new face.
    busy: false,
    face: undefined as Uint8Array | undefined,
    // Everything that went over the air, for what must not be readable there.
    air: [] as Uint8Array[],
    asked: [] as string[],
    changed: () => {},
    // Ends the connection as if the display were switched off.
    unplug: () => {},
    connect
  };
  function connect(): Wire {
    const mine = random(16);
    const collect = assembler();
    let on: Parameters<Wire['listen']>[0] | undefined;
    let phone = new Uint8Array(16);
    let expected: Uint8Array | undefined;
    let secret: Uint8Array | undefined;
    let channel: { mine: ReturnType<typeof lock>; theirs: ReturnType<typeof lock> } | undefined;
    let loading: { size: number; crc: number; parts: Uint8Array[]; next: number } | undefined;
    let open = true;
    const close = () => {
      if (!open) return;
      open = false;
      display.code = undefined;
      on?.closed();
    };
    display.unplug = close;
    const send = (message: Uint8Array) => {
      display.air.push(message);
      for (const part of split(message, room)) queueMicrotask(() => open && on?.part(part));
    };
    const say = (fields: object) => send(channel!.mine.seal(concat(Uint8Array.of(0), utf8(JSON.stringify(fields)))));
    const enter = (key: Uint8Array) => {
      const keys = channelKeys(key, phone, mine);
      channel = { mine: lock(keys.display), theirs: lock(keys.phone) };
      display.changed = () => say({ event: 'state', ...state });
    };
    const refuse = (reason: number) => send(Uint8Array.of(0xff, reason));
    function greet(message: Uint8Array) {
      const body = message.subarray(1);
      switch (message[0]) {
        case 0x01: {
          if (body[0] !== 2) return refuse(1);
          phone = body.slice(1, 17);
          const flags = (token ? 1 : 0) | (state.face.size ? 2 : 0) | (state.wifi.state === 'online' ? 4 : 0);
          return send(concat(Uint8Array.of(0x81, 2, flags), unhex(id), mine, Uint8Array.of(room), utf8('0.11.0')));
        }
        case 0x02: {
          const key = token && unhex(sessionSecret(token, id, hex(phone), hex(mine)));
          if (!key || !same(body, proof(key, 'phone'))) return refuse(4);
          send(concat(Uint8Array.of(0x82), proof(key, 'display')));
          return enter(key);
        }
        case 0x03:
          if (display.blocked) return refuse(5);
          display.code = String(parseInt(hex(random(4)), 16) % 1_000_000).padStart(6, '0');
          return send(Uint8Array.of(0x83, 60));
        case 0x04: {
          if (!display.code) return refuse(display.blocked ? 5 : 3);
          const run = spake2('b', codeScalar(display.code, unhex(id), mine), scalar(random(48)), {
            a: concat(utf8('momo phone'), phone),
            b: concat(utf8('momo display'), unhex(id), mine)
          });
          const agreed = run.finish(body.slice());
          expected = agreed.a;
          secret = agreed.secret;
          if (++display.tried === 3) {
            display.code = undefined;
            display.blocked = true;
            display.tried = 0;
          }
          return send(concat(Uint8Array.of(0x84), run.share, agreed.b));
        }
        case 0x05:
          if (!expected || !same(body, expected)) return refuse(4);
          display.code = undefined;
          display.blocked = false;
          display.tried = 0;
          send(Uint8Array.of(0x85));
          return enter(secret!);
        default:
          return refuse(2);
      }
    }
    function obey({ id: number, op, ...fields }: Record<string, unknown> & { id: number; op: string }) {
      display.asked.push(op);
      const fine = (more: object = {}) => say({ id: number, ok: true, ...more });
      const refuse = (error: string) => say({ id: number, error });
      switch (op) {
        case 'state':
          return fine(state);
        case 'scan':
          return display.busy ? refuse('busy') : fine({ networks });
        case 'join':
          if (fields.secret !== password) return refuse('rejected');
          state.wifi = { state: 'online', name: String(fields.name) };
          if (state.link === 'ticket') state.link = 'asking';
          fine();
          return display.changed();
        case 'leave':
          state.wifi = { state: 'off' };
          return fine();
        case 'set':
          Object.assign(state.settings, fields);
          if (fields.volume !== undefined) delete state.settings.muted;
          return fine({ settings: state.settings });
        case 'link':
          display.ticket = String(fields.ticket);
          state.link = state.wifi.state === 'online' ? 'asking' : 'ticket';
          fine();
          return display.changed();
        case 'unlink':
          state.link = 'off';
          return fine();
        case 'face':
          loading = { size: Number(fields.size), crc: Number(fields.crc), parts: [], next: 0 };
          return fine();
        case 'face-end': {
          const pack = concat(...(loading?.parts ?? []));
          if (!loading || pack.length !== loading.size || crc32(pack) !== loading.crc) return refuse('invalid');
          display.face = pack;
          state.face = { ready: true, crc: loading.crc, size: pack.length };
          return fine();
        }
        default:
          return refuse('invalid');
      }
    }
    return {
      async write(part) {
        if (!open) throw new Error('closed');
        const message = collect(part);
        if (!message) return;
        display.air.push(message);
        if (message[0] !== 0x10) return greet(message);
        if (!channel) return close();
        let plain: Uint8Array;
        try {
          plain = channel.theirs.open(message);
        } catch {
          return close();
        }
        if (plain[0] === 0) return obey(JSON.parse(text(plain.subarray(1))));
        if (!loading) return;
        const at = new DataView(plain.buffer, plain.byteOffset).getUint32(1, true);
        if (at !== loading.next) return;
        loading.parts.push(plain.slice(5));
        loading.next += plain.length - 5;
        say({ event: 'face', next: loading.next });
      },
      listen: listener => void (on = listener),
      close
    };
  }
  return display;
}
