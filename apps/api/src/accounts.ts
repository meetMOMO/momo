import { randomBytes } from 'node:crypto';
import { text } from 'node:stream/consumers';
import { ZodError } from 'zod';
import { signupNoticeVersion } from '@meetmomo/momo-contract';
import { connect, recordRegistration } from '@meetmomo/momo-database';
import { errorCode } from '@meetmomo/momo-probe/log';
import { createAccount, WeakPassword } from './chat/local-account.js';
import { Denied } from './chat/store.js';

// Trusted operator entry point. While signup is closed (MOMO-US-404), accounts on a server are opened here:
//   node apps/api/dist/accounts.js create <name>                    prints a new password once
//   node apps/api/dist/accounts.js create <name> --password-stdin   reads it from standard input
// A password is never an argument: arguments stay in the shell history and show up in the process list.
const usage = '用法：accounts.js create <账号名> [--password-stdin]';

async function main([command, name, option, ...rest]: string[]) {
  if (command !== 'create' || !name || rest.length || (option !== undefined && option !== '--password-stdin'))
    throw new Error(usage);
  const supplied = option ? (await text(process.stdin)).replace(/\r?\n$/, '') : undefined;
  const password = supplied ?? randomBytes(12).toString('base64url');
  const db = connect(process.env.DATABASE_URL, 1);
  try {
    const user = await createAccount(db, name, password, process.env.MOMO_SUPPORT_REGION?.trim() || undefined, {
      // It counts as having agreed: whoever opens it does so for a made-up person or for themselves.
      after: (tx, user) => recordRegistration(tx, user, signupNoticeVersion)
    });
    console.log(`已创建账号：${user.replace(/^local:/, '')}`);
    if (!supplied) console.log(`口令：${password}（只显示这一次，请转告本人并让对方登录后修改）`);
  } finally {
    await db.$client.end();
  }
}

// PostgreSQL and Node codes an operator can do something about.
const reasons: [RegExp, string][] = [
  [
    /^(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH)$/,
    '连不上数据库，请检查地址和数据库是否在运行'
  ],
  [/^(?:28P01|28000|3D000)$/, '数据库的账号、口令或库名不对'],
  [/^42501$/, 'DATABASE_URL 要用接口的数据库角色 momo_api'],
  [/^42P01$/, '数据库还没有建表，请先运行迁移']
];
function explain(error: unknown) {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  const code = String((cause as { code?: unknown } | null)?.code ?? '');
  const reason = reasons.find(([pattern]) => pattern.test(code))?.[1];
  return reason ? `${reason}（${code}）` : errorCode(cause);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  const reason =
    error instanceof Denied
      ? '这个名字已经用过了，请换一个。删除过的账号名也不能再用。'
      : error instanceof ZodError
        ? '账号名只能用 1 到 32 个英文字母、数字、下划线或短横线，口令要 8 到 128 位。'
        : error instanceof WeakPassword
          ? '这个口令太常见，或者和账号名太像，容易被人猜到。请换一个。'
          : error instanceof Error && error.message === usage
            ? usage
            : !process.env.DATABASE_URL
              ? '没有创建账号：缺 DATABASE_URL（数据库连接）'
              : `没有创建账号：${explain(error)}`;
  console.error(reason);
  process.exitCode = 1;
}
