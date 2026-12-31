import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { limitsFrom, screeningLimits, type Database } from '@meetmomo/momo-database';
import { logger } from '@meetmomo/momo-probe/log';
import { z } from 'zod';
import { call, currentRole } from './database.js';
import {
  answered,
  away,
  backupNote,
  backupReadings,
  due,
  faultText,
  follow,
  numberReadings,
  type Fault,
  type Numbers,
  type Readings
} from './faults.js';
import type { Send } from './notify.js';
import { repeat } from './repeat.js';

// Tells the group on duty when part of the service is broken (MOMO-US-412). The console does it because it is neither of
// the two programs that matter most, reaches both of them, and is the only one that holds the address of the group. A
// server that is off as a whole, and the console itself, are for scripts/outside-check.sh on another machine.
export type Watch = {
  db: Database;
  key: string;
  send: Send;
  origin?: string;
  programs: { chat?: string; worker?: string };
  // The folder momo.sh and backup.sh leave their notes in.
  evidence?: string;
  timeoutMs?: number;
};
// As the database keeps it.
export type FaultRow = Record<'item' | 'says' | 'since', string> &
  Record<'cleared_at' | 'told_at' | 'failed_at', string | null>;
const ms = (at: string | null) => (at === null ? null : Date.parse(at));
const read = ({ item, says, since, cleared_at, told_at, failed_at }: FaultRow): Fault => ({
  item,
  says,
  since: Date.parse(since),
  cleared: ms(cleared_at),
  told: ms(told_at),
  failed: ms(failed_at)
});
export const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
const write = ({ item, says, since, cleared, told, failed }: Fault): FaultRow => ({
  item,
  says,
  since: new Date(since).toISOString(),
  cleared_at: iso(cleared),
  told_at: iso(told),
  failed_at: iso(failed)
});

const pauseNote = z.object({ until: z.number() });
async function note<T>(folder: string | undefined, name: string, shape: z.ZodType<T>): Promise<T | undefined> {
  if (!folder) return;
  try {
    return shape.parse(JSON.parse(await readFile(join(folder, name), 'utf8')));
  } catch {
    return;
  }
}
// `./momo.sh alerts pause`. A file, so that it also counts while the database is down for the maintenance.
export async function pausedUntil(folder: string | undefined, now = Date.now()) {
  const until = ((await note(folder, 'pause.json', pauseNote))?.until ?? 0) * 1000;
  return until > now ? until : undefined;
}
const answers = (address: string, timeoutMs: number) =>
  fetch(`${address}/health/ready`, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }).then(
    async response => {
      await response.body?.cancel();
      return response.ok;
    },
    () => false
  );

export function watcher({ db, key, send, origin, programs, evidence, timeoutMs = 10_000 }: Watch) {
  // What was last known about the database. It cannot keep that itself while it is down, so a console that starts anew in
  // the middle of such an outage counts from the start again.
  let database: Fault | undefined;
  let alone = false;

  async function tell(faults: Fault[], readings: Readings, now: number) {
    const news = (await pausedUntil(evidence, now)) ? [] : due(faults, readings, now);
    if (!news.length) return faults;
    const arrived = await send(faultText(news, origin), AbortSignal.timeout(timeoutMs)).then(
      () => true,
      () => false
    );
    if (!arrived) logger.warn('fault_notice_not_delivered', { items: news.map(({ item }) => item).join(',') });
    return answered(faults, news, arrived, now);
  }

  return async (now = Date.now()) => {
    const up = await Promise.race([
      currentRole(db).then(
        () => true,
        () => false
      ),
      // One that is frozen takes the question and never answers.
      new Promise<false>(resolve => setTimeout(resolve, timeoutMs, false).unref())
    ]);
    if (!up) {
      // Nothing else works without it, so this is the only thing to say.
      const readings: Readings = new Map([['database', away('database', false)]]);
      [database] = await tell(follow(database ? [database] : [], readings, now), readings, now);
      alone = true;
      return;
    }
    const readings = backupReadings(await note(evidence, 'backup.json', backupNote), now).set('database', 'fine');
    await Promise.all(
      (['chat', 'worker'] as const).map(async name => {
        const address = programs[name];
        if (address) readings.set(name, away(name, await answers(address, timeoutMs)));
      })
    );
    // Sent and written down in one go, so that two consoles never send the same thing.
    const kept = await db.transaction(async tx => {
      const state = await call<FaultRow[] | null>(tx, 'alert_state', key);
      if (!state) return;
      const numbers = await call<Numbers>(tx, 'watch_numbers', key, screeningLimits.windowSeconds);
      for (const [item, reading] of numberReadings(numbers, now, limitsFrom())) readings.set(item, reading);
      const known = state.map(read).filter(({ item }) => !alone || item !== 'database');
      if (alone && database) known.push(database);
      const faults = await tell(follow(known, readings, now), readings, now);
      await call(tx, 'keep_alerts', key, JSON.stringify(faults.map(write)));
      return faults;
    });
    if (!kept) return;
    database = kept.find(({ item }) => item === 'database');
    alone = false;
  };
}

export function startWatch(watch: Watch, everyMs = 30_000) {
  const round = watcher(watch);
  return repeat(() => round(), everyMs, 'watch_round_failed');
}
