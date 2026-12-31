// What scripts/flasher-firmware.mjs puts next to the page.
export interface Part {
  path: string;
  offset: number;
  size: number;
  sha256: string;
}
/** A stretch of the flash and what it holds. */
export interface Print {
  offset: number;
  size: number;
  md5: string;
}
export interface Board {
  id: string;
  name: string;
  chip: string;
  /** In MB. */
  flash: number;
  version: string;
  parts: Part[];
  /** The partition table of this firmware. With another one on the board, nothing on it is where it belongs. */
  layout: Print;
  /** The ways the store of the characters may begin. The firmware refuses one that holds anything else. */
  store: Print[];
}

const at = (path: string) => new URL(`firmware/${path}`, document.baseURI);

export async function boards(): Promise<Board[]> {
  const answer = await fetch(at('index.json'), { cache: 'no-cache' });
  if (!answer.ok) throw new Error(`index.json: HTTP ${answer.status}`);
  return ((await answer.json()) as { boards: Board[] }).boards;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');

/** One part, only if it arrived as it was packed. */
export async function part({ path, size, sha256 }: Part, got: (bytes: number) => void): Promise<Uint8Array> {
  const answer = await fetch(at(path));
  if (!answer.ok || !answer.body) throw new Error(`${path}: HTTP ${answer.status}`);
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  const reader = answer.body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    pieces.push(next.value);
    got(next.value.length);
  }
  const data = await new Blob(pieces).arrayBuffer();
  if (data.byteLength !== size || hex(await crypto.subtle.digest('SHA-256', data)) !== sha256)
    throw new Error(`${path}: ${data.byteLength} of ${size} bytes, or another SHA-256`);
  return new Uint8Array(data);
}
