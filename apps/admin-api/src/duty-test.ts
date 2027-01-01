import { createHash } from 'node:crypto';
import { orExit } from '@meetmomo/momo-probe/profile';
import { loadConfig } from './config.js';
import { groupSender, NotTaken, testText } from './notify.js';

// For momo.sh (MOMO-US-206), inside the running console: sends the group on duty one test notice, the way a real one goes.
// Prints a one-way mark of the group once it arrived, and otherwise why it did not. Never the address. With `mark` it
// sends nothing: the mark alone shows whether the group is still the one that got the test.
const waitSeconds = 10;
const { oncall, origin } = orExit(() => loadConfig(process.env));
const group = oncall.notify;
const mark = group && createHash('sha256').update(`${group.kind} ${group.url}`).digest('hex');

async function problem() {
  if (!group) return '没有值班群。填 MOMO_ADMIN_NOTIFY_URL 和 MOMO_ADMIN_NOTIFY_KIND，部署一次再试';
  const signal = AbortSignal.timeout(waitSeconds * 1000);
  try {
    await groupSender(group)(testText(new Date(), origin), signal);
    return;
  } catch (error) {
    if (signal.aborted) return `群机器人 ${waitSeconds} 秒没有回答`;
    if (!(error instanceof NotTaken)) return '连不上群机器人的地址';
    const code = error.code === undefined ? '' : `，它回答的代号是 ${error.code}`;
    return `群机器人没有收下${code}。核对地址和 MOMO_ADMIN_NOTIFY_KIND，再看机器人的安全设置，例如自定义关键词有没有 Momo`;
  }
}
const found = process.argv[2] === 'mark' ? undefined : await problem();
if (found) process.exitCode = 1;
console.log(found ?? mark ?? '');
