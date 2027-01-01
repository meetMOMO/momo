import {
  alerts,
  failingSteps,
  limitsFrom,
  screeningAlerts,
  unansweredLimits,
  watchedSteps,
  type QueueHealth,
  type ScreeningHealth,
  type StepFault,
  type StepHealth,
  type Unanswered
} from '@meetmomo/momo-database';
import { z } from 'zod';
import { time } from './notify.js';

// What the people on duty are told about the service itself (MOMO-US-412), when, and in which words. Sending and
// remembering is in watch.ts. A line names what is broken and counts. It never quotes a setting, an address or a person.
const minute = 60_000;
const hour = 60 * minute;
// With a look every half minute, a service that stops is told within five minutes. A restart is over before that.
const lastsMs = 3 * minute;
export const remindMs = hour;
// After a notice that did not arrive.
export const retryMs = 5 * minute;
// One night may go wrong before the backup counts as missing, as in backup.sh.
const backupLastsMs = 36 * hour;
// By then a service that failed and was not asked again is one that nobody uses any more.
const forgottenSeconds = 86_400;

type Place = 'status' | 'answers' | 'server';
// `calmMs`: how long it has to be gone before a fault nobody was told of is forgotten. Three minutes when left out.
// `fromSeen`: `lastsMs` counts from when it was first seen, although the notice says that it began earlier.
type Item = { name: string; over?: string; at?: Place; lastsMs?: number; calmMs?: number; fromSeen?: boolean };
// Everything that rings. The status page shows more, on purpose: a crisis case has its own notice (MOMO-US-504), one lost
// call would ring until somebody marks it as seen, and what is slow is not broken.
const items: Record<string, Item> = {
  database: { name: '数据库', at: 'server' },
  disk: { name: '磁盘', at: 'server' },
  chat: { name: '聊天服务', over: '停了', at: 'server' },
  worker: { name: '后台任务', over: '停了', at: 'server' },
  web: { name: '网页', over: '停了', at: 'server' },
  // A server that was off for days still shows the old one for a moment when it starts, and then gets a new one.
  certificate: { name: '网页的证书', at: 'server', fromSeen: true },
  backup_failed: { name: '每日备份', at: 'server' },
  backup_offsite: { name: '服务器外的备份', at: 'server' },
  backup_expired: { name: '过期的备份', at: 'server' },
  backup_stale: { name: '新的备份', at: 'server' },
  step_generation: { name: '生成回复' },
  step_review: { name: '审核回复' },
  step_speech: { name: '朗读' },
  step_transcription: { name: '语音识别' },
  screen_timeouts: { name: '输入检查' },
  screen_errors: { name: '输入检查' },
  // By then somebody has waited for two minutes. One more, and it is three like for all others. After a stop of an hour
  // there are messages that waited for as long, and they too get that minute.
  unanswered: { name: '等回复的消息', lastsMs: minute, fromSeen: true },
  failed: { name: '失败的任务' },
  // The model that reads along after a chat can keep a few jobs waiting for minutes, and that is nothing to report. Nor is
  // a queue that was short in between.
  backlog: { name: '排队的任务', lastsMs: 15 * minute, calmMs: 0 },
  online: { name: '删除请求' },
  retention: { name: '到期清理' },
  answers: { name: '投诉和申诉', at: 'answers' }
};
export const knownItems = Object.keys(items);
const faultNames: Record<StepFault, string> = {
  unreachable: '连不上',
  timeout: '超时',
  indeterminate: '对方出故障，没有答完',
  error: '对方返回错误，先看密钥和余额'
};
const closedName = '密钥解不开，或者域名不再允许';

// `fine` needs a sign of life. An item without a reading was not used lately: nobody knows, so nothing changes. `off`
// means that nobody wants to know any more. `remindMs`: what can wait for days is not repeated every hour.
export type Reading = { says: string; since?: number; remindMs?: number } | 'fine' | 'off';
export type Readings = Map<string, Reading>;
export type Numbers = {
  queue: QueueHealth;
  screening: ScreeningHealth;
  steps: StepHealth[];
  // How many there are, with the server's own.
  regions: number;
  // Something that expired over an hour ago is still there.
  overdue: boolean;
  unanswered: Unanswered;
  answers: number;
};

export const away = (ok: boolean): Reading => (ok ? 'fine' : { says: '停了，或者没有就绪' });
// `stuck`: it answers, but what the console asked for or wanted to keep did not go through in time.
export const databaseReading = (state: 'fine' | 'stuck' | 'away'): Reading =>
  state === 'fine'
    ? 'fine'
    : {
        says:
          state === 'away'
            ? '连不上，聊天和后台任务都用不了'
            : '连得上，但是太慢，或者读不出、存不进。先看磁盘是不是满了'
      };

// A deployment asks for as much (`disk` in momo.sh).
const leastGb = 5;
export const diskReading = (gb: number): Reading =>
  gb >= leastGb ? 'fine' : { says: `只剩 ${gb} GB，写满以后聊天会停。先删不用的旧镜像和旧备份` };

// The proxy renews a certificate when a third of its life is left, and then keeps trying. Below a sixth that has gone wrong
// for long. It is a share, because a certificate for a name lives for months and one for an address for six days.
export type Certificate = { from: number; until: number };
export function certificateReading({ from, until }: Certificate, now: number): Reading {
  const since = Math.round(until - (until - from) / 6);
  if (now <= since) return 'fine';
  const closed = '浏览器和手机 App 都打不开';
  const when = now < until ? `过期，续期一直没有成功。过期以后${closed}` : `已经过期，${closed}`;
  return {
    says: `${time.format(until)} ${when}。服务器管理员先看 80 端口有没有放行，域名或 IP 是不是指向这台服务器，再用 ./momo.sh logs web 看原因`,
    since,
    remindMs: until - now > 24 * hour ? 24 * hour : remindMs
  };
}

export function numberReadings(
  { queue, screening, steps, regions, overdue, unanswered, answers }: Numbers,
  now: number,
  limits = limitsFrom()
) {
  const found: Readings = new Map();
  const set = (item: string, bad: boolean, says: string) => found.set(item, bad ? { says } : 'fine');
  const active = alerts(queue);
  const { waiting, oldest, lost, lostOldest } = unanswered;
  const late = oldest >= unansweredLimits.oldestSeconds;
  found.set(
    'unanswered',
    late || lost
      ? {
          says: [
            late && `有 ${waiting} 条，最久的等了 ${lasted(oldest * 1000)}`,
            lost && `有 ${lost} 条出错以后没能回复`,
            '用 ./momo.sh logs api 看原因'
          ]
            .filter(Boolean)
            .join('，'),
          // When the person wrote, not when it was noticed here. In whole milliseconds, as the database keeps it.
          since: now - Math.round(Math.max(late ? oldest : 0, lostOldest) * 1000)
        }
      : 'fine'
  );
  set('failed', active.includes('failed'), `有 ${queue.failed} 个，不会自己重试`);
  set('backlog', active.includes('backlog'), `有 ${queue.waiting} 个，一直没有减下来`);
  set('online', active.includes('online'), `有 ${queue.online} 条超过 24 小时还没有清完`);
  set('retention', overdue, '有内容过期超过 1 小时还没有清掉，用 ./momo.sh logs worker 看原因');
  set('answers', answers > 0, `有 ${answers} 条离答复期限不到 1 天，或者已经过期`);
  const checks = screeningAlerts(screening, limits);
  for (const [item, says] of [
    ['screen_timeouts', `15 分钟里有 ${screening.timeout} 次超时`],
    ['screen_errors', `15 分钟里有 ${screening.error} 次出错，${screening.blocked ?? 0} 次被对方拦截`]
  ] as const) {
    if (checks.includes(item)) found.set(item, { says });
    // The last check went well. Fewer failures alone may only mean that people gave up.
    else if (screening.total && !screening.failing) found.set(item, 'fine');
  }
  for (const step of watchedSteps) {
    const own = steps.filter(row => row.step === step);
    const failing = failingSteps(own, now);
    if (failing.length) {
      const kinds = [...new Set(failing.map(row => (row.closed ? closedName : faultNames[row.fault!])))];
      const since = Math.min(...failing.map(row => Date.parse(row.since!)));
      const places = [...new Set(failing.flatMap(({ region }) => region || []))].sort();
      const where = places.map(code => (code === 'unknown' ? '服务器自己的' : code)).join('、');
      const says = `连续失败（${kinds.join('；')}）${regions > 1 && where ? `，区域：${where}` : ''}`;
      found.set(`step_${step}`, { says, since });
      continue;
    }
    // The last call of all went well. One that failed a while ago is no news either way, and neither is another service or
    // region that works: some people have to use the one that broke. Nobody at all is there once it was stopped on purpose.
    const [last] = own.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    if (!last) found.set(`step_${step}`, 'off');
    else if (!last.failures && !failingSteps(own, now, forgottenSeconds).length) found.set(`step_${step}`, 'fine');
  }
  return found;
}

// What backup.sh leaves in evidence/backup.json, in seconds. The reason stays on the server: it can name the place.
export const backupProblems = {
  failed: '没有做成',
  offsite: '没有复制过去',
  expired: '没有清掉'
} as const;
const seconds = z.number().int().nonnegative();
export const backupNote = z.object({
  daily: z.boolean(),
  last: seconds,
  problem: z.enum(Object.keys(backupProblems) as [keyof typeof backupProblems]).nullable(),
  since: seconds.nullable()
});
export type Backup = z.infer<typeof backupNote>;
export function backupReadings(backup: Backup | undefined, now: number): Readings {
  const kinds = Object.keys(backupProblems);
  if (!backup?.daily) return new Map([...kinds, 'stale'].map(kind => [`backup_${kind}`, 'off']));
  const { problem, since } = backup;
  const missing = backup.last * 1000 + backupLastsMs;
  const found: Readings = new Map([
    ['backup_stale', now >= missing ? { says: '超过 36 小时没有了', since: missing } : 'fine']
  ]);
  // One kind of trouble says nothing about the others: a backup that was not made was not copied either.
  if (problem)
    found.set(`backup_${problem}`, { says: backupProblems[problem], since: since ? since * 1000 : undefined });
  else for (const kind of kinds) found.set(`backup_${kind}`, 'fine');
  return found;
}

// One fault, from when it was first seen until the group knows that it is over. Times are in milliseconds.
export type Fault = {
  item: string;
  says: string;
  since: number;
  // When the failures that `says` names began. That is later if another region or service broke first. The database does
  // not keep it.
  began?: number;
  cleared: number | null;
  // How long it was gone in between, before anyone was told. For `fromSeen` also how long it lasted unseen.
  calm: number;
  // The last notice that arrived, and the last attempt if that one did not.
  told: number | null;
  failed: number | null;
};
const untold = ({ told, failed }: Fault) => told === null && failed === null;
export function follow(faults: Fault[], readings: Readings, now: number): Fault[] {
  const next = new Map(faults.map(fault => [fault.item, { ...fault }]));
  for (const [item, reading] of readings) {
    const known = next.get(item);
    if (reading === 'off') next.delete(item);
    else if (reading === 'fine') {
      if (!known) continue;
      known.cleared ??= now;
      // Over for good before anyone was told. That was the ordinary kind of trouble.
      if (untold(known) && now - known.cleared >= (items[item]?.calmMs ?? lastsMs)) next.delete(item);
    } else {
      const since = known?.since ?? Math.min(reading.since ?? now, now);
      const calm = known?.calm ?? (items[item]?.fromSeen ? now - since : 0);
      next.set(item, {
        item,
        says: reading.says,
        since,
        began: reading.since,
        cleared: null,
        calm: calm + (known?.cleared ? now - known.cleared : 0),
        told: known?.told ?? null,
        failed: known?.failed ?? null
      });
    }
  }
  return [...next.values()];
}
export function due(faults: Fault[], readings: Readings, now: number): Fault[] {
  return faults.filter(fault => {
    const { item, since, cleared, calm, told, failed } = fault;
    if (failed !== null && now - failed < retryMs) return false;
    // Something that comes and goes is one fault, not a new one every time.
    if (cleared !== null) return !untold(fault) && now - cleared >= lastsMs;
    if (told === null) return now - since - calm >= (items[item]?.lastsMs ?? lastsMs);
    const reading = readings.get(item);
    return typeof reading === 'object' && now - told >= (reading.remindMs ?? remindMs);
  });
}
// `faults` may have changed since the notice went out, so what counts is what it said.
export const answered = (faults: Fault[], sent: Fault[], arrived: boolean, now: number): Fault[] =>
  faults.flatMap(fault => {
    const notice = sent.find(({ item }) => item === fault.item);
    if (!notice) return fault;
    if (!arrived) return { ...fault, failed: now };
    return notice.cleared === null ? { ...fault, told: now, failed: null } : [];
  });

function lasted(ms: number) {
  const minutes = Math.max(1, Math.round(ms / minute));
  const [days, hours] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60)];
  const parts = [days && `${days} 天`, hours && `${hours} 小时`, !days && minutes % 60 && `${minutes % 60} 分钟`];
  return parts.filter(Boolean).join(' ');
}
export const nameOf = (item: string) => items[item]?.name ?? item;
export function faultText(faults: Fault[], origin?: string) {
  const from = ({ since }: Fault) => time.format(since);
  const over = faults.filter(fault => fault.cleared !== null);
  const open = faults.filter(fault => fault.cleared === null);
  const part = (title: string, lines: string[]) => (lines.length ? [title, ...lines] : []);
  const line = ({ item, says, since, began = since }: Fault) =>
    `- ${nameOf(item)}：${says}。从 ${time.format(began)} 开始${began - since < minute ? '' : `，这一项最早从 ${time.format(since)} 开始`}`;
  const places = new Set(open.map(({ item }) => items[item]?.at ?? 'status'));
  const page = (place: Place, path: string) => (origin && places.has(place) ? [`后台：${origin}/admin/${path}`] : []);
  return [
    ...part('Momo 故障通知', open.filter(({ told }) => told === null).map(line)),
    ...part('Momo 故障提醒，还没有恢复', open.filter(({ told }) => told !== null).map(line)),
    ...part(
      'Momo 恢复通知',
      over.map(
        fault =>
          `- ${nameOf(fault.item)}：恢复了，${items[fault.item]?.over ?? '持续了'} ${lasted(fault.cleared! - fault.since)}。从 ${from(fault)} 开始`
      )
    ),
    ...page('status', 'status'),
    ...page('answers', 'complaints'),
    ...(places.has('server') || (open.length && !origin) ? ['在服务器上看：./momo.sh status'] : [])
  ].join('\n');
}
