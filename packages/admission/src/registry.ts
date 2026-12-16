import { createPublicKey, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { roles } from './core.js';
// Trust material comes from an independently distributed directory, never from the submitted document.
export function registry(directory: string) {
  const keys: Partial<Record<(typeof roles)[number], KeyObject>> = {};
  for (const role of roles) {
    const path = join(directory, `${role}.pem`);
    if (!existsSync(path)) continue;
    const pem = readFileSync(path, 'utf8').trim();
    if (!/^-----BEGIN PUBLIC KEY-----\s+[A-Za-z0-9+/=\s]+-----END PUBLIC KEY-----$/.test(pem))
      throw Error('invalid public key');
    keys[role] = createPublicKey(pem);
  }
  return keys;
}
