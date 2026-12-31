import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concat, hex, unhex, utf8 } from './bytes.js';

// How the round display, the server and the phone or web page prove who they are to each other (MOMO-US-627). The whole
// protocol is in BLUETOOTH.md of the momo_esp32 repository. The firmware works out the same values.

// What a display calls itself over Bluetooth. Anyone may see and repeat it, so it finds a device and proves nothing. The
// server gets both numbers with every request of a display.
export const displayId = (address: string, client: string) =>
  hex(sha256(utf8(`momo display id${address.toLowerCase()}|${client.toLowerCase()}`)).subarray(0, 8));

// Only the display and the server know its token. Whoever has this secret was let in by the server, for one connection
// only: both random numbers are new each time.
export function sessionSecret(token: string, id: string, phone: string, display: string) {
  const key = hmac(sha256, utf8(token), utf8('momo display key'));
  return hex(hmac(sha256, key, concat(utf8('momo display session'), unhex(id), unhex(phone), unhex(display))));
}
export const proof = (secret: Uint8Array, who: 'phone' | 'display') => hmac(sha256, secret, utf8(who));

export type ChannelKeys = { phone: { key: Uint8Array; iv: Uint8Array }; display: { key: Uint8Array; iv: Uint8Array } };
export function channelKeys(secret: Uint8Array, phone: Uint8Array, display: Uint8Array): ChannelKeys {
  const all = hkdf(sha256, secret, concat(phone, display), utf8('momo display channel'), 56);
  return {
    phone: { key: all.subarray(0, 16), iv: all.subarray(32, 44) },
    display: { key: all.subarray(16, 32), iv: all.subarray(44, 56) }
  };
}
