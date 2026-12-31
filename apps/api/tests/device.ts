import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

process.env.OPUS_FORCE_WASM = '1';
const { Decoder, Encoder } = await import('@evan/opus');

// A xiaozhi device without the device (MOMO-US-621): it asks for its settings, shows its code, connects and talks as the
// open firmware 2.x does. It is written from the published protocol and not from our server, so that both can disagree.
export type Said = { type: string; state?: string; text?: string; message?: string; [key: string]: unknown };
type Settings = {
  activation?: { code: string; message: string; challenge?: string };
  websocket?: { url: string; token?: string; version?: number };
  mqtt?: object;
  firmware: { version: string; url: string };
};
export class Device {
  mac = [...randomBytes(6)].map(byte => byte.toString(16).padStart(2, '0')).join(':');
  client = randomUUID();
  board = 'esp-box-3';
  // Where its requests seem to come from.
  from?: string;
  // What survives a restart. Erasing it also makes up a new client id.
  stored: { url?: string; token?: string; version?: number } = {};
  said: Said[] = [];
  // `after` is how many messages came before it. Both arrive on one connection, in the order they were sent.
  sound: { at: number; after: number; samples: Int16Array }[] = [];
  closed?: { code: number; reason: string };
  onMcp?: (payload: any, answer: (payload: object) => void) => void;
  private socket?: WebSocket;
  private session = '';
  private encoder = new Encoder({ channels: 1, sample_rate: 16_000, application: 'voip' });
  private decoder = new Decoder({ channels: 1, sample_rate: 24_000 });
  address: string;
  constructor(address: string) {
    this.address = address;
  }

  headers() {
    return {
      'Device-Id': this.mac,
      'Client-Id': this.client,
      'Activation-Version': '1',
      'User-Agent': 'box-3/2.0.5',
      ...(this.from ? { 'X-Forwarded-For': this.from } : {})
    };
  }
  // `ticket`: what a round display got over Bluetooth (MOMO-US-627).
  // With it goes the token it has, which shows that this really is the display.
  async check(ticket?: unknown): Promise<Settings> {
    const proof = ticket !== undefined && this.stored.token;
    const response = await fetch(this.address, {
      method: 'POST',
      headers: {
        ...this.headers(),
        ...(proof ? { Authorization: `Bearer ${proof}` } : {}),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        version: 2,
        application: { name: 'xiaozhi', version: '2.0.5' },
        board: { type: this.board },
        ticket
      })
    });
    if (response.status !== 200) throw new Error(`settings ${response.status}`);
    const settings = (await response.json()) as Settings;
    // The firmware takes any `mqtt` entry as a reason to use that protocol.
    if (settings.mqtt) throw new Error('mqtt');
    // It writes every key it gets into its memory and keeps the others.
    if (settings.websocket) Object.assign(this.stored, settings.websocket);
    return settings;
  }
  async activate() {
    const response = await fetch(`${this.address.replace(/\/$/, '')}/activate`, {
      method: 'POST',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: '{}'
    });
    return response.status;
  }
  erase() {
    this.stored = {};
    this.client = randomUUID();
  }
  async connect(version = this.stored.version ?? 1): Promise<Said> {
    this.closed = undefined;
    const socket = new WebSocket(this.stored.url!, {
      headers: {
        Authorization: `Bearer ${this.stored.token}`,
        'Protocol-Version': String(version),
        'Device-Id': this.mac,
        'Client-Id': this.client
      }
    });
    this.socket = socket;
    socket.on('close', (code, reason) => (this.closed = { code, reason: String(reason) }));
    socket.on('message', (data: Buffer, binary) => {
      if (binary) {
        const packet = version === 3 ? data.subarray(4) : version === 2 ? data.subarray(16) : data;
        const bytes = this.decoder.decode(packet).slice();
        this.sound.push({ at: performance.now(), after: this.said.length, samples: new Int16Array(bytes.buffer) });
        return;
      }
      const message = JSON.parse(String(data)) as Said;
      if (message.type === 'mcp') this.onMcp?.(message.payload, payload => this.send({ type: 'mcp', payload }));
      this.said.push(message);
    });
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
      socket.once('unexpected-response', (_, response) => reject(new Error(`refused ${response.statusCode}`)));
    });
    this.version = version;
    this.send({
      type: 'hello',
      version,
      features: { mcp: true },
      transport: 'websocket',
      audio_params: { format: 'opus', sample_rate: 16_000, channels: 1, frame_duration: 60 }
    });
    const hello = await this.until(message => message.type === 'hello');
    this.session = String(hello.session_id);
    return hello;
  }
  private version = 1;
  send(message: object) {
    this.socket!.send(JSON.stringify({ session_id: this.session, ...message }));
  }
  raw(data: string | Uint8Array) {
    this.socket!.send(data);
  }
  listen(mode: 'auto' | 'manual' | 'realtime') {
    this.send({ type: 'listen', state: 'start', mode });
  }
  release() {
    this.send({ type: 'listen', state: 'stop' });
  }
  abort() {
    this.send({ type: 'abort', reason: 'wake_word_detected' });
  }
  frame(samples: Int16Array): Uint8Array {
    const whole = new Int16Array(960);
    whole.set(samples);
    const packet = Buffer.from(this.encoder.encode(whole).slice());
    if (this.version === 3) {
      const head = Buffer.alloc(4);
      head.writeUInt16BE(packet.length, 2);
      return Buffer.concat([head, packet]);
    }
    if (this.version === 2) {
      const head = Buffer.alloc(16);
      head.writeUInt16BE(2, 0);
      head.writeUInt32BE(packet.length, 12);
      return Buffer.concat([head, packet]);
    }
    return packet;
  }
  // As fast as the connection takes it. A server lets a device catch up by ten seconds.
  speak(samples: Int16Array) {
    for (let i = 0; i < samples.length; i += 960) this.raw(this.frame(samples.subarray(i, i + 960)));
  }
  async until(match: (message: Said) => boolean, ms = 20_000, from = 0): Promise<Said> {
    const end = performance.now() + ms;
    for (;;) {
      const found = this.said.slice(from).find(match);
      if (found) return found;
      if (performance.now() > end)
        throw new Error(
          `nothing came: ${JSON.stringify(this.said.map(message => ({ ...message, session_id: undefined })))} ${JSON.stringify(this.closed)}`
        );
      await delay(10);
    }
  }
  async gone(ms = 8000) {
    const end = performance.now() + ms;
    while (!this.closed) {
      if (performance.now() > end) throw new Error('still connected');
      await delay(10);
    }
    return this.closed;
  }
  async hangup() {
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED) return;
    this.socket.close();
    await once(this.socket, 'close');
  }
}
