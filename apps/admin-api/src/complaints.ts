import { retryMs } from './faults.js';
import { time } from './notify.js';

// Tells the group on duty that somebody complained or appealed (MOMO-US-505). That happens once and is not a fault that
// lasts, so it is told once and there is no recovery. The reminder on the last day is one of the faults (MOMO-US-412).
// As the database keeps it, for every one without an answer. `heard_at`: when the group last heard of an appeal on a reply
// by the same person.
export type Filed = { id: string; kind: 'complaint' | 'appeal' } & Record<'created_at' | 'due_at', string> &
  Record<'told_at' | 'failed_at' | 'heard_at', string | null>;

// Several that come close together are one message: the first waits for the others.
const gatherMs = 3 * 60_000;
// Somebody who withdraws such an appeal and makes it again would fill the group with them. So the next one waits.
const samePersonMs = 60 * 60_000;
const at = (when: string | null) => (when === null ? -Infinity : Date.parse(when));
// What the group has to hear of now.
export function untold(filed: Filed[], now: number) {
  const fresh = filed.filter(({ told_at, heard_at }) => told_at === null && now - at(heard_at) >= samePersonMs);
  const first = Math.min(...fresh.map(({ created_at }) => at(created_at)));
  const tried = Math.max(...fresh.map(({ failed_at }) => at(failed_at)));
  return now - first >= gatherMs && now - tried >= retryMs ? fresh : [];
}

// What came in, how many wait, and until when. Never who wrote it or what.
export function filedText(fresh: Filed[], waiting: number, origin?: string) {
  const kinds = [
    ['投诉', 'complaint'],
    ['申诉', 'appeal']
  ].flatMap(([name, kind]) => {
    const count = fresh.filter(row => row.kind === kind).length;
    return count ? `${name} ${count} 条` : [];
  });
  const due = Math.min(...fresh.map(({ due_at }) => at(due_at)));
  return [
    'Momo 值班通知：有新的投诉或申诉',
    `新收到：${kinds.join('，')}`,
    `等答复：一共 ${waiting} 条`,
    `${fresh.length > 1 ? '最早的答复期限' : '答复期限'}：${time.format(due)}`,
    ...(origin ? [`后台：${origin}/admin/complaints`] : [])
  ].join('\n');
}
