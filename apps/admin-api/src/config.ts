import { z } from 'zod';
import { StartupError } from '@meetmomo/momo-probe/profile';
import { notifyKinds, type NotifyKind } from './notify.js';

// Every environment variable the console reads (MOMO-US-501). It gets no key of any model or voice service.
export type Price = { input: number; output: number };
export type Config = {
  listen: { hostname?: string; port: number };
  database: string;
  // Where people open the console. It goes into the notices, and decides whether the cookie needs https.
  origin?: string;
  oncall: { key?: string; plan?: string; notify?: { kind: NotifyKind; url: string } };
  // What it keeps an eye on (MOMO-US-412): the two programs, the proxy, and the notes the scripts on the server leave.
  watch: { programs: { chat?: string; worker?: string; web?: string }; evidence?: string };
  prices: Map<string, Price>;
};

const local = (url: URL) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const price = /^([\w./:-]{1,128})=(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const problems: string[] = [];
  const read = (name: string) => env[name]?.trim() || undefined;
  const database = read('DATABASE_URL');
  if (!database) problems.push('缺 DATABASE_URL（后台的数据库连接）');
  const port = Number(read('PORT') ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT 要填 1 到 65535 之间的整数');

  const origin = read('MOMO_ADMIN_ORIGIN');
  const address = origin === undefined ? undefined : URL.parse(origin);
  if (origin && (!address || address.origin !== origin || !(address.protocol === 'https:' || local(address))))
    problems.push('MOMO_ADMIN_ORIGIN 要填后台的 https 网址，不带路径');

  const key = read('MOMO_ADMIN_ONCALL_KEY');
  if (key && key.length < 32) problems.push('MOMO_ADMIN_ONCALL_KEY 太短，至少 32 个字符');
  const url = read('MOMO_ADMIN_NOTIFY_URL');
  const kind = z.enum(notifyKinds).safeParse(read('MOMO_ADMIN_NOTIFY_KIND'));
  if (url) {
    const target = URL.parse(url);
    if (!target || !(target.protocol === 'https:' || (target.protocol === 'http:' && local(target))))
      problems.push('MOMO_ADMIN_NOTIFY_URL 要填值班群机器人的 https 地址');
    if (!kind.success)
      problems.push('MOMO_ADMIN_NOTIFY_KIND 要填 feishu（飞书）、dingtalk（钉钉）或 wecom（企业微信）');
    if (!key) problems.push('填了值班群地址，还缺 MOMO_ADMIN_ONCALL_KEY');
  }

  const program = (name: string) => {
    const address = read(name);
    if (address && URL.parse(address)?.origin !== address) problems.push(`${name} 要填内部网址，不带路径`);
    return address;
  };
  const programs = {
    chat: program('MOMO_ADMIN_WATCH_CHAT'),
    worker: program('MOMO_ADMIN_WATCH_WORKER'),
    web: program('MOMO_ADMIN_WATCH_WEB')
  };

  const prices: Config['prices'] = new Map();
  for (const entry of read('MOMO_ADMIN_PRICES')?.split(',') ?? []) {
    const [, model, input, output] = price.exec(entry.trim()) ?? [];
    if (!model) {
      problems.push(
        'MOMO_ADMIN_PRICES 的格式不对。聊天模型写「模型名=输入价/输出价」（元每百万 token），朗读写「模型名=单价」（元每万字符），用逗号隔开'
      );
      break;
    }
    prices.set(model, { input: Number(input), output: Number(output ?? input) });
  }
  if (problems.length) throw new StartupError(problems);
  return {
    listen: { hostname: read('LISTEN_HOST'), port },
    database: database!,
    origin,
    oncall: {
      key,
      plan: read('MOMO_ONCALL_PLAN'),
      notify: url && kind.success ? { kind: kind.data, url } : undefined
    },
    watch: { programs, evidence: read('MOMO_EVIDENCE') },
    prices
  };
}
