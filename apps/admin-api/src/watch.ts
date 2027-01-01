import { existsSync } from 'node:fs';
import { readFile, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { connect } from 'node:tls';
import { limitsFrom, screeningLimits, type Database } from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { z } from 'zod';
import { filedText, untold, type Filed } from './complaints.js';
import { call, currentRole } from './database.js';
import {
  answered,
  away,
  backupNote,
  backupReadings,
  certificateReading,
  databaseReading,
  diskReading,
  due,
  faultText,
  follow,
  knownItems,
  numberReadings,
  type Certificate,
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
  programs: { chat?: string; worker?: string; web?: string };
  // The folder momo.sh and backup.sh leave their notes in.
  evidence?: string;
  // How many GB are left.
  space?: () => Promise<number>;
  timeoutMs?: number;
  // Where the proxy answers everybody. Only a test has another one.
  securePort?: number;
};
// Where it is least. In the container `/` is on the disk where Docker keeps the database, and `evidence` on the one with
// the backups.
export const spaceLeft = (folders: string[]) => async () => {
  // In units of `frsize`. On a shared folder `bsize` is something else.
  const free = await Promise.all(folders.map(folder => statfs(folder).then(({ bavail, frsize }) => bavail * frsize)));
  return Math.floor(Math.min(...free) / 2 ** 30);
};
// As the database keeps it.
export type FaultRow = Record<'item' | 'says' | 'since', string> &
  Record<'cleared_at' | 'told_at' | 'failed_at', string | null> & { calm_ms: number };
const codeOf = (error: unknown) => errorCode((error as Error)?.cause ?? error);
const ids = (filed: Filed[]) => filed.map(({ id }) => id);
const ms = (at: string | null) => (at === null ? null : Date.parse(at));
const read = ({ item, says, since, cleared_at, calm_ms, told_at, failed_at }: FaultRow): Fault => ({
  item,
  says,
  since: Date.parse(since),
  cleared: ms(cleared_at),
  calm: calm_ms,
  told: ms(told_at),
  failed: ms(failed_at)
});
export const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
const write = ({ item, says, since, cleared, calm, told, failed }: Fault): FaultRow => ({
  item,
  says,
  since: new Date(since).toISOString(),
  cleared_at: iso(cleared),
  calm_ms: calm,
  told_at: iso(told),
  failed_at: iso(failed)
});

// What an earlier console wrote down, and what this one saw before it could read that.
const joined = (rows: Fault[], seen: Fault[]) => [
  ...rows.filter(({ item }) => !seen.some(fault => fault.item === item)),
  ...seen.map(fault => {
    const row = rows.find(({ item }) => item === fault.item);
    return row ? { ...fault, since: Math.min(row.since, fault.since), told: fault.told ?? row.told } : fault;
  })
];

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

// What the proxy shows whoever opens the page. Asked for no name it takes the one of the page, as it does for an address
// (`default_sni` in the Caddyfile). `secure` comes before Node looks at who signed it and maybe hangs up. Only the dates are
// wanted, so nobody has to be trusted and nothing is sent.
const certificateAt = (host: string, port: number, timeoutMs: number) =>
  new Promise<Certificate | undefined>(resolve => {
    let seen: Certificate | undefined;
    const socket = connect({ host, port, timeout: timeoutMs });
    socket.prependListener('secure', () => {
      const { valid_from, valid_to } = socket.getPeerCertificate();
      if (valid_to) seen = { from: Date.parse(valid_from), until: Date.parse(valid_to) };
    });
    for (const event of ['secureConnect', 'timeout', 'error']) socket.on(event, () => socket.destroy());
    socket.on('close', () => resolve(seen));
  });

export function watcher({
  db,
  key,
  send,
  origin,
  programs,
  evidence,
  space,
  timeoutMs = 10_000,
  securePort = 443
}: Watch) {
  // What was last known. The database keeps it as well, for the status page and for a console that starts anew. While it
  // cannot, this is all there is, so a console that starts in the middle of that counts from the start again.
  let known: Fault[] = [];
  let kept = true;
  let fresh = true;
  // Complaints the group was told of, while the database does not know it yet. Without this they would be sent again.
  let arrived: string[] = [];

  // A database that is frozen takes the question and never answers.
  function inTime<T>(work: (signal: AbortSignal) => Promise<T>) {
    const signal = AbortSignal.timeout(timeoutMs);
    const late = new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true })
    );
    return Promise.race([work(signal), late]);
  }
  async function change(up: boolean, step: (faults: Fault[]) => Fault[]) {
    let from = known;
    const written =
      up &&
      (await inTime(signal =>
        db.transaction(async tx => {
          const rows = (await call<FaultRow[]>(tx, 'alert_state', key, knownItems)).map(read);
          // Too late: this console has gone on without the database.
          signal.throwIfAborted();
          if (kept) from = rows;
          else if (fresh) from = joined(rows, known);
          fresh = false;
          const next = step(from);
          await call(tx, 'keep_alerts', key, JSON.stringify(next.map(write)));
          signal.throwIfAborted();
          return next;
        })
      ).catch(error => {
        logger.warn('faults_not_kept', { error: codeOf(error) });
        return false as const;
      }));
    known = written || step(from);
    kept = !!written;
  }

  // Written down before it is sent, like a fault. If it did not arrive, it is sent again later.
  async function tellComplaints(now: number) {
    const noteAll = (on: Pick<Database, 'execute'>, ids: string[], told: boolean) =>
      call(on, 'note_complaints', key, ids, told, iso(now));
    const { filed, fresh } = await inTime(signal =>
      db.transaction(async tx => {
        if (arrived.length) await noteAll(tx, arrived, true);
        const filed = await call<Filed[]>(tx, 'complaint_state', key);
        const fresh = untold(filed, now);
        if (fresh.length) await noteAll(tx, ids(fresh), false);
        signal.throwIfAborted();
        return { filed, fresh };
      })
    );
    arrived = [];
    if (!fresh.length) return;
    try {
      await send(filedText(fresh, filed.length, origin), AbortSignal.timeout(timeoutMs));
    } catch {
      logger.warn('complaint_notice_not_delivered', { new: fresh.length });
      return;
    }
    arrived = ids(fresh);
    await inTime(() => noteAll(db, arrived, true));
    arrived = [];
  }

  return async (now = Date.now()) => {
    let trouble: unknown;
    const numbers = await inTime(() => call<Numbers>(db, 'watch_numbers', key, screeningLimits.windowSeconds)).catch(
      error => void (trouble = error)
    );
    const up =
      !!numbers ||
      (await inTime(() => currentRole(db)).then(
        () => true,
        () => false
      ));
    const readings: Readings = new Map();
    if (up) {
      if (!numbers) logger.warn('watch_numbers_missing', { error: codeOf(trouble) });
      readings.set('database', databaseReading(numbers && kept ? 'fine' : 'stuck'));
      const left = space && (await inTime(space).catch(() => undefined));
      if (left !== undefined) readings.set('disk', diskReading(left));
      for (const [item, reading] of [
        ...backupReadings(await note(evidence, 'backup.json', backupNote), now),
        ...(numbers ? numberReadings(numbers, now, limitsFrom()) : [])
      ])
        readings.set(item, reading);
      // After a restore the page is off on purpose, until `reopen`.
      const off = !!evidence && existsSync(join(evidence, 'closed'));
      await Promise.all(
        (['chat', 'worker', 'web'] as const).map(async name => {
          const address = programs[name];
          if (!address) return;
          readings.set(name, name === 'web' && off ? 'off' : away(await answers(address, timeoutMs)));
          if (name !== 'web') return;
          // No answer says nothing about it: the page may be down, or this server has no https at all.
          const seen = off ? undefined : await certificateAt(new URL(address).hostname, securePort, timeoutMs);
          if (off) readings.set('certificate', 'off');
          else if (seen) readings.set('certificate', certificateReading(seen, now));
        })
      );
    } else readings.set('database', databaseReading('away'));

    // Written down before it is sent, so that two consoles never send the same thing, nor one of them the same thing twice.
    const paused = await pausedUntil(evidence, now);
    let news: Fault[] = [];
    await change(up, faults => {
      const next = follow(faults, readings, now);
      // Nothing else works without the database, so then it is the only thing to say.
      news = paused ? [] : due(next, readings, now).filter(({ item }) => up || item === 'database');
      return answered(next, news, false, now);
    });
    if (up && !paused)
      await tellComplaints(now).catch(error => logger.warn('complaints_not_kept', { error: codeOf(error) }));
    if (!news.length) return;
    try {
      await send(faultText(news, origin), AbortSignal.timeout(timeoutMs));
    } catch {
      logger.warn('fault_notice_not_delivered', { items: news.map(({ item }) => item).join(',') });
      return;
    }
    await change(up, faults => answered(faults, news, true, now));
  };
}

export function startWatch(watch: Watch, everyMs = 30_000) {
  const round = watcher(watch);
  return repeat(() => round(), everyMs, 'watch_round_failed');
}
