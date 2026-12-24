import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Readable, Writable } from 'node:stream';

// Encrypts a backup as it streams by (MOMO-US-402). One file is one AES-256-GCM message: mark, nonce, data, tag. Opening a
// file that is cut short, changed or sealed with another key fails, but only at its end: use the output after success.
const mark = Buffer.from('MOMO-SEAL-1\n');
const nonceBytes = 12;
const tagBytes = 16;

export function backupKey(value: string | undefined) {
  if (!/^[0-9a-f]{64}$/.test(value ?? '')) throw new Error('MOMO_BACKUP_KEY 要是 64 位十六进制数字');
  // Its own key, so that the same secret used elsewhere by mistake does not meet the same cipher.
  return createHash('sha256').update('momo-backup').update(Buffer.from(value!, 'hex')).digest();
}
async function write(to: Writable, data: Buffer) {
  if (data.length && !to.write(data)) await once(to, 'drain');
}

export async function seal(key: Buffer, from: Readable, to: Writable) {
  const nonce = randomBytes(nonceBytes);
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(mark);
  await write(to, Buffer.concat([mark, nonce]));
  for await (const part of from) await write(to, cipher.update(part));
  await write(to, Buffer.concat([cipher.final(), cipher.getAuthTag()]));
}

export async function open(key: Buffer, from: Readable, to: Writable) {
  let held = Buffer.alloc(0);
  let decipher: ReturnType<typeof createDecipheriv> | undefined;
  const head = mark.length + nonceBytes;
  for await (const part of from) {
    held = Buffer.concat([held, part]);
    if (!decipher) {
      if (held.length < head) continue;
      if (!held.subarray(0, mark.length).equals(mark)) throw new Error('这不是 Momo 的备份文件');
      const nonce = held.subarray(mark.length, head);
      const gcm = createDecipheriv('aes-256-gcm', key, nonce);
      gcm.setAAD(mark);
      decipher = gcm;
      held = held.subarray(head);
    }
    // The last bytes may be the tag.
    if (held.length <= tagBytes) continue;
    await write(to, decipher.update(held.subarray(0, -tagBytes)));
    held = Buffer.from(held.subarray(-tagBytes));
  }
  if (!decipher || held.length !== tagBytes) throw new Error('备份文件不完整');
  (decipher as ReturnType<typeof createDecipheriv> & { setAuthTag(tag: Buffer): void }).setAuthTag(held);
  try {
    await write(to, decipher.final());
  } catch {
    throw new Error('备份文件被改动过、不完整，或者密钥不对');
  }
}

if (import.meta.main) {
  try {
    const work = { seal, open }[process.argv[2] ?? ''];
    if (!work) throw new Error('用法：seal.js seal|open');
    await work(backupKey(process.env.MOMO_BACKUP_KEY), process.stdin, process.stdout);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
