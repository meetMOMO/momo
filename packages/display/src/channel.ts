import { gcm } from '@noble/ciphers/aes.js';
import { concat } from './bytes.js';

// One direction of the encrypted channel. Each message has the next number, so nothing can be repeated, left out or put
// in another order.
export const sealed = 0x10;
export function lock({ key, iv }: { key: Uint8Array; iv: Uint8Array }) {
  let count = 0;
  const cipher = () => {
    const nonce = iv.slice();
    const view = new DataView(nonce.buffer);
    // 32 bits are far more than one connection ever sends.
    view.setUint32(8, view.getUint32(8) ^ count++);
    return gcm(key, nonce, Uint8Array.of(sealed));
  };
  return {
    seal: (plain: Uint8Array) => concat(Uint8Array.of(sealed), cipher().encrypt(plain)),
    // Throws when it was changed, or is not the next one.
    open: (message: Uint8Array) => cipher().decrypt(message.subarray(1))
  };
}
