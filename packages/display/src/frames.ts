import { concat } from './bytes.js';

// A message travels in parts, because one Bluetooth write is short. The first byte of each part says whether it is the
// first (128) or the last (64) and counts up from 0.
export const largestMessage = 1200;
// What every connection can carry before the display said how much it takes.
export const smallestPart = 20;

export function split(message: Uint8Array, room = smallestPart) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < message.length || !parts.length; at += room - 1) {
    const last = at + room - 1 >= message.length;
    const head = (at ? 0 : 128) | (last ? 64 : 0) | (parts.length & 63);
    parts.push(concat(Uint8Array.of(head), message.subarray(at, at + room - 1)));
  }
  return parts;
}

export function assembler() {
  let parts: Uint8Array[] = [];
  let size = 0;
  let next = -1;
  // Returns the message once it is whole. A part that is missing or out of order drops what came before it.
  return (part: Uint8Array): Uint8Array | undefined => {
    const [head] = part;
    if (head === undefined || part.length < 2) {
      next = -1;
      return;
    }
    if (head & 128) {
      parts = [];
      size = 0;
      next = head & 63;
    }
    size += part.length - 1;
    if (next !== (head & 63) || size > largestMessage) {
      next = -1;
      return;
    }
    parts.push(part.subarray(1));
    next = (next + 1) & 63;
    if (!(head & 64)) return;
    next = -1;
    return concat(...parts);
  };
}
