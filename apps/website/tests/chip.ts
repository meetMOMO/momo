import { md5 } from '@espressif/esptool-js/lib/md5.js';

const word = (value: number) => [0, 8, 16, 24].map(shift => (value >>> shift) & 0xff);
const read = (bytes: Uint8Array, at: number) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at, true);
const sector = 4096;

/** An ESP32-S3 in download mode, behind a serial port. It speaks as much of the protocol as esptool-js needs. */
export class Chip extends EventTarget {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  readonly flash = new Uint8Array(16 * 1024 * 1024).fill(0xff);
  /** It was reset, and nobody has talked to it since. */
  running = true;
  /** What is different about this one. */
  id = 9;
  size = 0x18;
  taken = false;
  silent = false;
  /** Fails when it is about to write here. */
  unplugAt = -1;
  spoilAt = -1;
  /** For looking at the page while it works. */
  slow = 0;

  #out!: ReadableStreamDefaultController<Uint8Array>;
  #packet: number[] | undefined;
  #escaped = false;
  #reset = false;
  #put = { offset: 0, blocks: 0, pieces: [] as Uint8Array<ArrayBuffer>[] };

  getInfo() {
    return { usbVendorId: 0x303a, usbProductId: 0x1001 };
  }
  async open() {
    if (this.taken) throw new DOMException('Failed to open serial port.', 'NetworkError');
    this.readable = new ReadableStream({ start: out => void (this.#out = out) });
    this.writable = new WritableStream({ write: bytes => this.#take(bytes) });
  }
  async close() {
    this.readable = this.writable = null;
  }
  async setSignals({ requestToSend }: SerialOutputSignals) {
    if (this.#reset && requestToSend === false) this.running = true;
    this.#reset = requestToSend ?? this.#reset;
  }
  unplug() {
    this.dispatchEvent(new Event('disconnect'));
    this.#out.error(new DOMException('The device has been lost.', 'NetworkError'));
    this.readable = this.writable = null;
  }

  async #take(bytes: Uint8Array) {
    for (const byte of bytes) {
      if (byte === 0xc0) {
        if (this.#packet?.length) {
          const packet = Uint8Array.from(this.#packet);
          this.#packet = undefined;
          await this.#answer(packet);
        } else this.#packet = [];
      } else if (byte === 0xdb) this.#escaped = true;
      else {
        this.#packet?.push(this.#escaped ? (byte === 0xdc ? 0xc0 : 0xdb) : byte);
        this.#escaped = false;
      }
    }
  }
  #send(bytes: number[]) {
    const escaped = bytes.flatMap(byte => (byte === 0xc0 ? [0xdb, 0xdc] : byte === 0xdb ? [0xdb, 0xdd] : [byte]));
    this.#out.enqueue(Uint8Array.from([0xc0, ...escaped, 0xc0]));
  }

  async #answer(packet: Uint8Array) {
    if (this.silent) return;
    this.running = false;
    const op = packet[1];
    const data = packet.slice(8);
    const reply = (value = 0, more: number[] = []) => {
      const body = [...more, 0, 0];
      this.#send([1, op, body.length, 0, ...word(value), ...body]);
    };
    if (op === 0x08) for (let i = 0; i < 8; i++) reply(0x20120707);
    else if (op === 0x14) reply(0, [...word(0), 0, 0, 0, 0, 0, 0, 0, 0, ...word(this.id), ...word(0)]);
    // The one register that matters holds the maker, the kind and the size of the flash.
    else if (op === 0x0a) reply(read(data, 0) === 0x60002058 ? (this.size << 16) | 0x40ef : 0);
    else if (op === 0x06) {
      reply();
      this.#send([...'OHAI'].map(letter => letter.charCodeAt(0)));
    } else if (op === 0xd0) {
      if (this.slow) await new Promise(done => setTimeout(done, 60 * this.slow));
      this.flash.fill(0xff);
      reply();
    } else if (op === 0x10) {
      const [size, blocks, , offset] = [0, 4, 8, 12].map(at => read(data, at));
      this.flash.fill(0xff, offset, Math.ceil((offset + size) / sector) * sector);
      this.#put = { offset, blocks, pieces: [] };
      reply();
    } else if (op === 0x11) {
      const { offset, blocks, pieces } = this.#put;
      if (offset === this.unplugAt) return this.unplug();
      if (this.slow) await new Promise(done => setTimeout(done, this.slow));
      pieces.push(data.slice(16));
      if (pieces.length === blocks) {
        const whole = new Blob(pieces).stream().pipeThrough(new DecompressionStream('deflate'));
        this.flash.set(new Uint8Array(await new Response(whole).arrayBuffer()), offset);
        if (offset === this.spoilAt) this.flash[offset] ^= 1;
      }
      reply();
    } else if (op === 0x13) {
      const at = read(data, 0);
      reply(0, [...md5(this.flash.subarray(at, at + read(data, 4)))]);
    } else reply();
  }
}
