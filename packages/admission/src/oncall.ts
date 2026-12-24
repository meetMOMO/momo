import { readFileSync } from 'node:fs';

// The safety lead owns this plan. It is mounted with other operator trust material and reread on each use.
// Only opaque receiver ids reach the database. Names and endpoints stay in the operator's file.
export interface Receiver {
  id: string;
  name: string;
  endpoint: string;
}
export interface Shift {
  days: number[];
  start: string;
  end: string;
  chain: string[];
}
export interface OncallPlan {
  version: string;
  owner: string;
  timezone: string;
  responseSeconds: number;
  receivers: Receiver[];
  shifts: Shift[];
  offHours: { mode: 'receivers'; chain: string[] } | { mode: 'next_shift' };
}
export interface Assignment {
  shift: 'on' | 'off';
  chain: Receiver[];
}

const placeholder = /^(?:tbd|todo|tba|unknown|none|n\/a|-+|待定|未定|暂无|无|值班员|接收方)$/i;
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const id = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const named = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 64 && !placeholder.test(value.trim());
function validZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
function endpoint(value: unknown) {
  const url = typeof value === 'string' ? URL.parse(value) : null;
  if (!url || url.username || url.password || url.hash) return false;
  // `admin` is the console inside the server's own network (MOMO-US-504).
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['admin', 'mock', '127.0.0.1', 'localhost'].includes(url.hostname))
  );
}

// A plan without a named owner, a named receiver for every chain entry and an off-hours rule is no plan.
export function parsePlan(raw: unknown): OncallPlan | undefined {
  if (typeof raw !== 'object' || raw === null) return;
  const p = raw as Record<string, unknown>;
  if (!named(p.version) || !named(p.owner) || !validZone(p.timezone)) return;
  const response = p.responseSeconds;
  if (typeof response !== 'number' || !(response > 0 && response <= 3600)) return;
  if (!Array.isArray(p.receivers) || !p.receivers.length || !Array.isArray(p.shifts) || !p.shifts.length) return;
  const receivers: Receiver[] = [];
  for (const r of p.receivers as Record<string, unknown>[]) {
    if (typeof r !== 'object' || r === null || typeof r.id !== 'string' || !id.test(r.id)) return;
    if (!named(r.name) || !endpoint(r.endpoint) || receivers.some(x => x.id === r.id)) return;
    receivers.push({ id: r.id, name: r.name.trim(), endpoint: r.endpoint as string });
  }
  const known = (chain: unknown): chain is string[] =>
    Array.isArray(chain) &&
    chain.length > 0 &&
    chain.length <= 10 &&
    chain.every(c => receivers.some(r => r.id === c)) &&
    new Set(chain).size === chain.length;
  const shifts: Shift[] = [];
  for (const s of p.shifts as Record<string, unknown>[]) {
    if (typeof s !== 'object' || s === null) return;
    const days = s.days;
    if (!Array.isArray(days) || !days.length || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return;
    if (typeof s.start !== 'string' || typeof s.end !== 'string' || !time.test(s.start) || !time.test(s.end)) return;
    if (s.start === s.end || !known(s.chain)) return;
    shifts.push({ days: [...new Set(days as number[])], start: s.start, end: s.end, chain: s.chain });
  }
  const off = p.offHours as Record<string, unknown> | undefined;
  let offHours: OncallPlan['offHours'];
  if (off?.mode === 'next_shift') offHours = { mode: 'next_shift' };
  else if (off?.mode === 'receivers' && known(off.chain)) offHours = { mode: 'receivers', chain: off.chain };
  else return;
  return {
    version: p.version as string,
    owner: (p.owner as string).trim(),
    timezone: p.timezone as string,
    responseSeconds: response,
    receivers,
    shifts,
    offHours
  };
}

export function loadPlan(path: string | undefined): OncallPlan | undefined {
  if (!path) return;
  try {
    return parsePlan(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return;
  }
}

const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
// Local weekday and minute in the plan's zone. A shift that crosses midnight belongs to its starting day.
export function assignment(plan: OncallPlan, at: Date): Assignment {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: plan.timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(at);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find(x => x.type === 'weekday')!.value);
  const now =
    Number(parts.find(x => x.type === 'hour')!.value) * 60 + Number(parts.find(x => x.type === 'minute')!.value);
  const resolve = (chain: string[]) => chain.map(c => plan.receivers.find(r => r.id === c)!);
  for (const shift of plan.shifts) {
    const start = minutes(shift.start);
    const end = minutes(shift.end);
    const within =
      start < end
        ? shift.days.includes(day) && now >= start && now < end
        : (shift.days.includes(day) && now >= start) || (shift.days.includes((day + 6) % 7) && now < end);
    if (within) return { shift: 'on', chain: resolve(shift.chain) };
  }
  return { shift: 'off', chain: plan.offHours.mode === 'receivers' ? resolve(plan.offHours.chain) : [] };
}
