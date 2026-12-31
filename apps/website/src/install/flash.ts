import { ESPLoader, ESPRESSIF_VID, Transport } from '@espressif/esptool-js';
import type { Board, Print } from './firmware';

/** What went wrong, as far as someone at the page can do something about it. */
export type Why = 'busy' | 'silent' | 'chip' | 'size' | 'download' | 'lost' | 'broken';
export class Trouble extends Error {
  constructor(
    readonly why: Why,
    cause?: unknown
  ) {
    super(cause instanceof Error ? cause.message : String(cause ?? why), { cause });
  }
}

export interface Link {
  loader: ESPLoader;
  transport: Transport;
  /** Its Wi-Fi, account link and character can stay. */
  keeps: boolean;
}
export type Stage = 'erasing' | 'writing' | 'checking';

/** Only boards that speak USB themselves. All of ours do. */
export const ours = { filters: [{ usbVendorId: ESPRESSIF_VID }] };

export const close = (transport: Transport) => transport.disconnect().catch(() => {});

export async function connect(port: SerialPort, board: Board, log: (text: string) => void): Promise<Link> {
  const transport = new Transport(port);
  const terminal = { clean() {}, write: log, writeLine: (line: string) => log(`${line}\n`) };
  // USB has no baud rate. One and the same for both keeps the port from being opened again halfway.
  const loader = new ESPLoader({ transport, terminal, baudrate: 115200, romBaudrate: 115200 });
  try {
    await loader.main().catch(problem => {
      // The port opens for one program at a time.
      throw new Trouble(port.readable ? 'silent' : 'busy', problem);
    });
    if (loader.chip.CHIP_NAME !== board.chip) throw new Trouble('chip', loader.chip.CHIP_NAME);
    const size = await loader.detectFlashSize();
    if (size !== `${board.flash}MB`) throw new Trouble('size', size);
    const holds = async ({ offset, size, md5 }: Print) => (await loader.flashMd5sum(offset, size)) === md5;
    let keeps = false;
    if (await holds(board.layout)) for (const print of board.store) keeps ||= await holds(print);
    return { loader, transport, keeps };
  } catch (problem) {
    await close(transport);
    throw problem instanceof Trouble ? problem : new Trouble('silent', problem);
  }
}

/** `files` are the parts of the board, in their order. */
export async function install(
  { loader }: Link,
  { parts }: Board,
  files: Uint8Array[],
  erase: boolean,
  report: (stage: Stage, share: number) => void
) {
  if (erase) {
    report('erasing', 0);
    await loader.eraseFlash();
  }
  const total = parts.reduce((sum, { size }) => sum + size, 0);
  report('writing', 0);
  // It compares every part with what it reads back.
  await loader.writeFlash({
    fileArray: parts.map(({ offset }, i) => ({ address: offset, data: files[i]! })),
    flashMode: 'keep',
    flashFreq: 'keep',
    flashSize: 'keep',
    eraseAll: false,
    compress: true,
    reportProgress(index, written, size) {
      const before = parts.slice(0, index).reduce((sum, part) => sum + part.size, 0);
      const share = (before + (written / size) * parts[index]!.size) / total;
      report(share < 1 ? 'writing' : 'checking', share);
    }
  });
  // The firmware is in place by now. A board that will not restart by itself has a button for it.
  await loader.after('hard_reset').catch(() => {});
}
