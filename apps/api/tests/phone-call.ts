import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

process.env.OPUS_FORCE_WASM = '1';
const { Encoder } = await import('@evan/opus');

// The voice part of a phone app (MOMO-US-605), written from the published document and not from our server.
export type Told = { type: string; [key: string]: any };
export const opusPackets = (samples: Int16Array) => {
  const encoder = new Encoder({ channels: 1, sample_rate: 16_000, application: 'voip' });
  return Array.from({ length: Math.ceil(samples.length / 960) }, (_, i) => {
    const whole = new Int16Array(960);
    whole.set(samples.subarray(i * 960, (i + 1) * 960));
    return Buffer.from(encoder.encode(whole).slice());
  });
};
export class PhoneCall {
  told: Told[] = [];
  // How many messages had come when each piece of sound arrived.
  sound: number[] = [];
  // How often the server only said that it is still there.
  alive = 0;
  closed?: { code: number; reason: string };
  private socket?: WebSocket;
  private origin: string;
  private headers: Record<string, string>;
  constructor(origin: string, headers: Record<string, string>) {
    this.origin = origin;
    this.headers = headers;
  }
  // Answers with `ready` or `end`.
  async start(start: object = {}): Promise<Told> {
    this.closed = undefined;
    const from = this.told.length;
    const socket = new WebSocket(`${this.origin.replace(/^http/, 'ws')}/api/v1/voice`, { headers: this.headers });
    this.socket = socket;
    socket.on('close', (code, reason) => {
      if (this.socket === socket) this.closed = { code, reason: String(reason) };
    });
    socket.on('message', (data: Buffer, binary) => {
      if (this.socket !== socket) return;
      if (binary) this.sound.push(this.told.length);
      else {
        const message = JSON.parse(String(data));
        if (message.type === 'alive') this.alive++;
        else this.told.push(message);
      }
    });
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    this.send({ type: 'start', ...start });
    return this.until(({ type }) => type === 'ready' || type === 'end', from);
  }
  send(message: object) {
    this.socket!.send(JSON.stringify(message));
  }
  raw(data: string | Uint8Array) {
    this.socket!.send(data);
  }
  listen(mode: 'auto' | 'manual' | 'realtime') {
    this.send({ type: 'listen', mode });
  }
  speak(samples: Int16Array) {
    for (const packet of opusPackets(samples)) this.raw(packet);
  }
  // One sentence with the button held. Returns where its messages begin.
  press(samples: Int16Array) {
    const from = this.told.length;
    this.listen('manual');
    this.speak(samples);
    this.send({ type: 'release' });
    return from;
  }
  // As if the network were gone: nothing says goodbye.
  drop() {
    this.socket!.terminate();
  }
  async until(match: (message: Told) => boolean, from = 0, ms = 20_000): Promise<Told> {
    for (const end = performance.now() + ms; performance.now() < end; await delay(10)) {
      const found = this.told.slice(from).find(match);
      if (found) return found;
    }
    throw new Error(`nothing came: ${JSON.stringify(this.told.slice(from))} ${JSON.stringify(this.closed)}`);
  }
  async gone(ms = 8000) {
    for (const end = performance.now() + ms; !this.closed; await delay(10))
      if (performance.now() > end) throw new Error('still connected');
    return this.closed;
  }
}

// An Ogg file with these packets, as any recorder writes it. The checksums stay empty, nobody here looks at them.
export function oggFile(packets: Uint8Array[]) {
  const text = (value: string) => Buffer.from(value.padEnd(19, '\0'));
  return Buffer.concat(
    [text('OpusHead'), text('OpusTags'), ...packets].map((packet, i) => {
      const sizes = [...Array(Math.floor(packet.length / 255)).fill(255), packet.length % 255];
      const head = Buffer.alloc(27);
      head.write('OggS');
      head.writeUInt32LE(i, 18);
      head[26] = sizes.length;
      return Buffer.concat([head, Buffer.from(sizes), packet]);
    })
  );
}
