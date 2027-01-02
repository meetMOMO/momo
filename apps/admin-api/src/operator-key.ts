import { text } from 'node:stream/consumers';
import { keep, weakPassword } from '@meetmomo/momo-probe/secret';

// For momo.sh (MOMO-US-501): reads a password from standard input and prints what may be kept of it, the salt and the
// derived key. The password is in no argument, no log and no file. The argument is the name of the account.
const secret = (await text(process.stdin)).replace(/\r?\n$/, '');
if (secret.length < 12 || secret.length > 128 || secret.trim().length < 12) {
  console.error('口令要 12 到 128 位，首尾空格不算。');
  process.exitCode = 1;
} else if (weakPassword(secret, process.argv[2])) {
  console.error('这个口令太常见，或者和账号名太像，容易被人猜到。请换一个。');
  process.exitCode = 1;
} else {
  const { salt, key } = await keep(secret);
  console.log(`${salt} ${key}`);
}
