import { text } from 'node:stream/consumers';
import { keep } from '@meetmomo/momo-probe/secret';

// For momo.sh (MOMO-US-501): reads a password from standard input and prints what may be kept of it, the salt and the
// derived key. The password is in no argument, no log and no file.
const secret = (await text(process.stdin)).replace(/\r?\n$/, '');
if (secret.length < 12 || secret.length > 128 || secret.trim().length < 12) {
  console.error('口令要 12 到 128 位，首尾空格不算。');
  process.exitCode = 1;
} else {
  const { salt, key } = await keep(secret);
  console.log(`${salt} ${key}`);
}
