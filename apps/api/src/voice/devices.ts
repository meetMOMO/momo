import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { isIP } from 'node:net';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { upgradeWebSocket } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { replyLanguage } from '@meetmomo/momo-core';
import { iso, sql, type Transaction } from '@meetmomo/momo-database';
import type {
  DeviceBinding,
  DeviceRecord,
  Devices,
  DeviceSettings,
  DisplayConnection,
  DisplaySecret,
  DisplayTicket,
  DisplayTicketMade
} from '@meetmomo/momo-contract';
import { displayId, sessionSecret } from '@meetmomo/momo-display/keys';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { requireAdmission, type Engine } from '../chat/engine.js';
import { engineOf, sharesNotices } from '../chat/places.js';
import { hearsWith } from '../chat/local-voice.js';
import { bearer, deviceSession, deviceToken } from '../chat/logins.js';
import { loginLimiter } from '../chat/login-limit.js';
import { authorized, Denied, Refused, type Session } from '../chat/store.js';
import type { CallDesk, Opening } from './call.js';
import { deviceControls, order } from './controls.js';
import type { NoticeShelf } from './notices.js';
import type { RestTimer } from './rest.js';
import { connectionLimiter } from './socket.js';
import { xiaozhiLine } from './xiaozhi.js';

// Xiaozhi devices with the official firmware (MOMO-US-621). A device asks one address for its settings. Until someone
// links it, the answer is a six-digit code that it shows and reads out. Afterwards it is where to connect and, once,
// the token to do so.
// A network address can be read off a device or its box, so it proves nothing: it only decides which code to show.
const codeMs = 10 * 60_000;
// The answer with the token can get lost, so it is repeated for a while, but never after the device has used it.
const tokenSeconds = 10 * 60;
const capacity = 2000;
// A code costs nothing to ask for, so one place cannot take them all.
const perSource = 20;
const forever = new Date('9999-12-31T00:00:00Z');
// Round displays (MOMO-US-627). Somebody who stands in front of one gets a ticket for it over Bluetooth instead.
const ticketMs = 15 * 60_000;
const ticketsEach = 5;
const roundDisplay = 'momo146';

export type DeviceSetup = {
  key: string;
  // Where devices reach this server, for instance https://momo.example. No path.
  origin: string;
  // Invented accounts only: the safety checks are off, or a notice cannot be spoken yet (MOMO-US-623).
  trial: boolean;
};
type About = { board: string | null; firmware: string | null; display: string | null; from?: string };
type Waiting = About & { code: string; until: number };
type Ticket = {
  session: Session;
  name: string;
  receiver: string;
  until: number;
  // The device that handed it in, and when linking that one is over.
  used?: { hardware: string; done: Promise<void> };
};

const plain = (pattern: RegExp) => z.string().regex(pattern).nullable().catch(null);
const report = z.object({
  application: z.object({ version: plain(/^[\w.+-]{1,32}$/) }).catch({ version: null }),
  board: z.object({ type: plain(/^[\w.+-]{1,64}$/) }).catch({ type: null }),
  ticket: plain(/^[0-9a-f]{64}$/)
});
const digestOf = (ticket: string) => createHash('sha256').update(ticket).digest('hex');

export function deviceRoom(engine: Engine, setup: DeviceSetup, shelf: NoticeShelf, now = () => Date.now()) {
  const { db } = engine;
  // For real accounts nothing opens before every fixed notice was found on the disk (MOMO-US-623).
  let open = setup.trial;
  const { key, origin } = setup;
  const waiting = new Map<string, Waiting>();
  const codes = new Map<string, string>();
  const guesses = loginLimiter(now);
  // Under a digest only: what the display hands in is nowhere to be read here.
  const tickets = new Map<string, Ticket>();
  const asked = loginLimiter(now);
  const secrets = loginLimiter(now, 60);

  const identity = (address?: string, client?: string) => {
    if (!address || !/^[0-9a-f]{2}([:-][0-9a-f]{2}){5}$/i.test(address) || !client || !/^[\w-]{8,64}$/.test(client))
      throw new Denied(400);
    // The second number is made up by the device and changes when its memory is erased, so it is a new device then.
    return createHmac('sha256', key).update(`device|${address.toLowerCase()}|${client}`).digest('hex');
  };
  const drop = (hardware: string) => {
    const entry = waiting.get(hardware);
    if (entry) codes.delete(entry.code);
    waiting.delete(hardware);
    return entry;
  };
  function code(hardware: string, about: About) {
    const at = now();
    const known = waiting.get(hardware);
    if (known && known.until > at) return known.code;
    drop(hardware);
    if (about.from) {
      let held = 0;
      for (const { from, until } of waiting.values()) if (from === about.from && until > at) held++;
      if (held >= perSource) throw new Denied(429);
    }
    if (waiting.size >= capacity) for (const [other, { until }] of waiting) if (until <= at) drop(other);
    if (waiting.size >= capacity) throw new Denied(503);
    let next: string;
    do next = String(randomInt(1_000_000)).padStart(6, '0');
    while (codes.has(next));
    waiting.set(hardware, { ...about, code: next, until: at + codeMs });
    codes.set(next, hardware);
    return next;
  }
  async function bound(hardware: string) {
    const [row] = (
      await db.execute<{ id: string; user_id: string; confirmed: boolean; age_seconds: number }>(
        sql`select * from bound_device(${hardware})`
      )
    ).rows;
    if (!row || row.confirmed || row.age_seconds < tokenSeconds) return row;
    await db.execute(sql`select release_device(${hardware},${tokenSeconds})`);
  }
  async function add(
    tx: Transaction,
    s: Session,
    hardware: string,
    { board, firmware, display }: About,
    { name, receiver }: Pick<DeviceBinding, 'name' | 'receiver'>
  ) {
    const id = crypto.randomUUID();
    await tx.execute(
      sql`insert into login_sessions(id,user_id,expires,client,name) values (${id},${s.user},${forever},'device',${name})`
    );
    await tx.execute(sql`insert into devices(id,user_id,hardware,board,firmware,heard_by,display)
      values (${id},${s.user},${hardware},${board},${firmware},${receiver},${display})`);
    return id;
  }
  // Links a device whose ticket is good. Any other ticket changes nothing, and the answer does not mention it.
  // Guessing one is hopeless, so guesses are not counted: that would only hit others at the same address.
  async function redeem(given: string, hardware: string, about: About, proof?: string) {
    const ticket = tickets.get(digestOf(given));
    if (!ticket) return;
    // The display asks again when an answer is late. Then it waits for the first request and gets the same answer.
    if (ticket.used) return ticket.used.hardware === hardware ? ticket.used.done : undefined;
    if (ticket.until <= now()) return;
    // Set before anything is waited for: of two requests at once only one gets here.
    ticket.used = { hardware, done: take(ticket, hardware, about, proof) };
    try {
      await ticket.used.done;
    } catch (error) {
      // An outage, or somebody else was linking the same device. The display may try again.
      ticket.used = undefined;
      throw error;
    }
  }
  async function take(ticket: Ticket, hardware: string, about: About, proof?: string) {
    const { session } = ticket;
    let free = false;
    try {
      requireAdmission(engine, session.user);
      await authorized(db, session, async tx => {
        // Whoever read the digits on its screen has the display in front of them, so it leaves the account it was in.
        const [row] = (
          await tx.execute<{ free: boolean }>(sql`select free_device(${hardware},${proof ?? null}::uuid) as free`)
        ).rows;
        free = !!row?.free;
        if (free) await add(tx, session, hardware, about, ticket);
      });
    } catch (error) {
      logger.warn('device_ticket_failed', { error: errorCode(error) });
      // Whoever asked for the ticket is not logged in any more, so it is worth nothing.
      if (error instanceof Refused || (error instanceof Denied && error.status === 401)) return;
      throw error;
    }
    // Somebody who only knows the addresses of a linked display. It stays where it is.
    if (!free) return logger.warn('device_ticket_unproven');
    drop(hardware);
  }
  // The login of the token that a device sends along with a ticket.
  async function proven(authorization?: string) {
    try {
      return (await deviceSession(key, bearer(authorization ?? ''))).id;
    } catch {
      return;
    }
  }
  // What linking takes, by digits or by ticket.
  async function mayLink(s: Session, receiver: string) {
    if (!open) throw new Denied(503);
    const place = await engineOf(engine, s.user);
    if (!sharesNotices(place, engine)) throw new Denied(503);
    if (receiver !== hearsWith(place)) throw new Denied(409);
  }

  return {
    setup,
    shelf,
    get open() {
      return open;
    },
    async prepare() {
      const missing = await shelf.missing();
      open = setup.trial || !missing.length;
      return missing;
    },
    // GET or POST <address>: the settings of one device.
    async settings(
      address: string | undefined,
      client: string | undefined,
      body: unknown,
      { from, authorization }: { from?: string; authorization?: string } = {}
    ) {
      const hardware = identity(address, client);
      const { application, board, ticket } = report.parse(body ?? {});
      const display = board.type === roundDisplay ? displayId(address!, client!) : null;
      const about = { firmware: application.version, board: board.type, display, from };
      if (ticket) await redeem(ticket, hardware, about, await proven(authorization));
      const device = await bound(hardware);
      const answer = {
        // Momo never sends firmware. The device's own version means that there is nothing newer.
        firmware: { version: application.version ?? '0.0.0', url: '' },
        server_time: { timestamp: now(), timezone_offset: offsetMinutes(engine.budget.timezone, new Date(now())) }
      };
      // Any `mqtt` entry, even an empty one, would switch the device to that protocol. It must never appear here.
      if (!device) {
        const shown = code(hardware, about);
        return {
          ...answer,
          // With a challenge the device asks every three seconds whether it was linked.
          activation: {
            code: shown,
            message: `Momo\n${shown}`,
            challenge: createHmac('sha256', key).update(`challenge|${hardware}|${shown}`).digest('hex'),
            timeout_ms: 30_000
          }
        };
      }
      const token = device.confirmed ? {} : { token: await deviceToken(key, device.user_id, device.id) };
      return {
        ...answer,
        websocket: { url: `${origin.replace(/^http/, 'ws')}/api/device/voice`, version: 1, ...token }
      };
    },
    linked: async (address: string | undefined, client: string | undefined) =>
      !!(await bound(identity(address, client))),

    // POST /devices. Every reason a code cannot be used gives the same answer.
    async bind(s: Session, { code, name, receiver }: DeviceBinding): Promise<{ id: string }> {
      await mayLink(s, receiver);
      guesses.take(s.user);
      const hardware = codes.get(code);
      const entry = hardware && drop(hardware);
      if (!hardware || !entry || entry.until <= now()) throw new Denied(404);
      let id: string;
      try {
        id = await authorized(db, s, tx => add(tx, s, hardware, entry, { name, receiver }));
      } catch (error) {
        logger.warn('device_binding_failed', { error: errorCode(error) });
        throw error instanceof Denied ? error : new Denied(404);
      }
      // Only this one was no guess. Clearing the count would let a device of one's own buy ten more, again and again.
      guesses.release(s.user);
      return { id };
    },
    // POST /devices/tickets. The display hands it in as soon as it is online.
    async ticket(s: Session, { name, receiver }: DisplayTicket): Promise<DisplayTicketMade> {
      await mayLink(s, receiver);
      asked.take(s.user);
      await authorized(db, s, async () => {}, 'share');
      const mine = [...tickets].filter(([, { session }]) => session.user === s.user);
      if (mine.length >= ticketsEach) tickets.delete(mine[0]![0]);
      if (tickets.size >= capacity) throw new Denied(503);
      const made = randomBytes(32).toString('hex');
      const digest = digestOf(made);
      const until = now() + ticketMs;
      tickets.set(digest, { session: s, name, receiver, until });
      // It says who wanted to link something, so it does not stay longer than it is good.
      setTimeout(() => tickets.delete(digest), ticketMs).unref();
      return { ticket: made, expires: new Date(until).toISOString() };
    },
    // POST /devices/:id/secret. Good for one Bluetooth connection: the display works out the same from its token.
    async secret(s: Session, id: string, { phone, display }: DisplayConnection): Promise<DisplaySecret> {
      // Also while no new devices are taken: it is theirs already, and this links nothing.
      secrets.take(s.user);
      const [device] = await authorized(
        db,
        s,
        async tx =>
          (
            await tx.execute<{ display: string | null }>(
              sql`select display from devices where id=${id} and user_id=${s.user}`
            )
          ).rows,
        'share'
      );
      if (!device?.display) throw new Denied(404);
      return { secret: sessionSecret(await deviceToken(key, s.user, id), device.display, phone, display) };
    },
    // What the headers of a device say about it. Its token says whose it is.
    named(address: string | undefined, client: string | undefined) {
      try {
        return { hardware: identity(address, client), display: displayId(address!, client!) };
      } catch {
        return;
      }
    },
    async list(s: Session): Promise<Devices> {
      const place = await engineOf(engine, s.user);
      const receiver = hearsWith(place);
      const { memory, devices } = await authorized(
        db,
        s,
        async (tx, a) => ({
          memory: a.memory,
          devices: (
            await tx.execute<DeviceRecord>(sql`select d.id,l.name,d.board,d.firmware,d.bound_at,l.last_used,d.recall,d.remember,d.display,
              d.heard_by is distinct from ${receiver ?? null} as outdated
              from devices d join login_sessions l on l.id=d.id where d.user_id=${s.user} order by d.bound_at,d.id`)
          ).rows.map(row => ({ ...row, bound_at: iso(row.bound_at), last_used: iso(row.last_used) }))
        }),
        'share'
      );
      return {
        // Without it nothing can be linked. What was linked can still be renamed and unlinked.
        ...(open && sharesNotices(place, engine) ? { address: `${origin}/api/device/` } : {}),
        ...(setup.trial ? { trial: true as const } : {}),
        ...(receiver ? { receiver } : {}),
        memory,
        devices
      };
    },
    async change(s: Session, id: string, { recall, remember, receiver }: DeviceSettings) {
      if (receiver !== undefined && receiver !== hearsWith(await engineOf(engine, s.user))) throw new Denied(409);
      const changed = await authorized(db, s, async (tx, a) => {
        // The account's own switch comes first (MOMO-US-624).
        if ((recall || remember) && !a.memory) throw new Denied(409);
        const result = await tx.execute(sql`update devices set recall=coalesce(${recall ?? null}::boolean,recall),
          remember=coalesce(${remember ?? null}::boolean,remember),heard_by=coalesce(${receiver ?? null}::text,heard_by)
          where id=${id} and user_id=${s.user}`);
        if (recall === false && result.rowCount) {
          // A guest may have come in. What was asked before is not answered either, and nobody hears the rest of it.
          const asked = sql`select t.id from turns t join conversations c on c.id=t.conversation_id
            where t.user_id=${s.user} and c.login_id=${id} and t.recall`;
          await tx.execute(sql`update turns set state='cancelled',lease_until=null
            where user_id=${s.user} and state in ('queued','processing','paused') and kind='normal' and id in (${asked})`);
          await tx.execute(sql`update audio_requests set revoked_at=clock_timestamp()
            where user_id=${s.user} and revoked_at is null and turn_id in (${asked})`);
          await tx.execute(
            sql`update conversations set revision=revision+1 where user_id=${s.user} and login_id=${id}`
          );
        }
        return result;
      });
      if (!changed.rowCount) throw new Denied(404);
    }
  };
}
export type DeviceRoom = ReturnType<typeof deviceRoom>;

// Minutes ahead of UTC, as the device adds them to its clock.
function offsetMinutes(timeZone: string, at: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at);
  const [, sign, hours, minutes] =
    /GMT([+-])(\d{2}):(\d{2})/.exec(parts.find(part => part.type === 'timeZoneName')?.value ?? '') ?? [];
  return sign ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) : 0;
}

// Where a request comes from, only to count waiting codes, and only in memory. Caddy replaces whatever the request
// claims. One household has a whole range of IPv6 addresses, so those count by their first half.
function source(c: Context) {
  const address = c.req.header('X-Forwarded-For') ?? getConnInfo(c).remote.address ?? '';
  if (isIP(address) !== 6) return address;
  const [head = '', tail] = address.split('::');
  const [first, last] = [head, tail].map(half => (half ? half.split(':') : [])) as [string[], string[]];
  const gap = tail === undefined ? [] : Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0');
  return [...first, ...gap, ...last].slice(0, 4).join(':');
}

type Opened = { session: Session; heardBy: string };
async function open(tx: Transaction, session: Session, named: ReturnType<DeviceRoom['named']>): Promise<Opened> {
  // Using the token once proves that the device has it. It is not handed out again. A round display that was linked
  // before its owner's phone could find it gets its number here (MOMO-US-627).
  const [row] = (
    await tx.execute<{ heard_by: string }>(sql`update devices set confirmed_at=coalesce(confirmed_at,clock_timestamp()),
      display=case when display is null and board=${roundDisplay} and hardware=${named?.hardware ?? null}::text
        then ${named?.display ?? null}::text else display end
      where id=${session.id} and user_id=${session.user} returning heard_by`)
  ).rows;
  if (!row) throw new Denied(401);
  await tx.execute(sql`update login_sessions set last_used=clock_timestamp() where id=${session.id}`);
  return { session, heardBy: row.heard_by };
}

// The addresses the firmware knows. They answer to a device and to nobody's login.
// What a device says on its own, before an answer: once that it is an AI, and when it is time for a rest (MOMO-US-623).
function reminders(engine: Engine, shelf: NoticeShelf, rest: RestTimer) {
  const introduced = new Set<string>();
  return async (session: Session, text: string): Promise<Opening | undefined> => {
    const due = await rest(session, text);
    if (introduced.has(session.id)) return due;
    const mine = sql`id=${session.id} and user_id=${session.user} and introduced_at is null`;
    const still = await authorized(
      engine.db,
      session,
      tx => tx.execute(sql`select 1 from devices where ${mine}`),
      'share'
    );
    if (!still.rowCount) introduced.add(session.id);
    const notice = still.rowCount ? await shelf.say('intro', replyLanguage(text)) : undefined;
    if (!notice) return due;
    const told = async () => {
      await authorized(engine.db, session, tx =>
        tx.execute(sql`update devices set introduced_at=clock_timestamp() where ${mine}`)
      );
      introduced.add(session.id);
    };
    return { ...notice, told };
  };
}

export function deviceRoutes(engine: Engine, room: DeviceRoom, desk: CallDesk, rest: RestTimer) {
  const app = new Hono<{ Variables: { device: Opened; place: Engine } }>();
  const mayConnect = connectionLimiter();
  const { shelf } = room;
  const remind = reminders(engine, shelf, rest);
  app.onError((error, c) => {
    if (error instanceof Denied) return c.json({ error: 'unavailable' }, error.status);
    if (error instanceof SyntaxError) return c.json({ error: 'invalid_request' }, 400);
    // Neither the address nor anything the device sent.
    logger.warn('device_request_failed', { error: errorCode(error) });
    return c.json({ error: 'unavailable' }, 503);
  });
  app.use('/api/device/*', bodyLimit({ maxSize: 16 * 1024, onError: c => c.json({ error: 'too_large' }, 413) }));
  // Only these addresses: the program that mounts this answers others too.
  app.use('/api/device/*', async (c, next) => {
    if (!room.open) throw new Denied(503);
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.on(['GET', 'POST'], ['/api/device', '/api/device/'], async c => {
    const text = c.req.method === 'POST' ? await c.req.text() : '';
    return c.json(
      await room.settings(c.req.header('Device-Id'), c.req.header('Client-Id'), text ? JSON.parse(text) : undefined, {
        from: source(c),
        authorization: c.req.header('Authorization')
      })
    );
  });
  app.post('/api/device/activate', async c =>
    (await room.linked(c.req.header('Device-Id'), c.req.header('Client-Id')))
      ? c.json({ message: 'linked' })
      : c.json({ message: 'waiting' }, 202)
  );
  app.get(
    '/api/device/voice',
    async (c, next) => {
      const session = await deviceSession(room.setup.key, bearer(c.req.header('Authorization') ?? ''));
      requireAdmission(engine, session.user);
      if (!mayConnect(session.id)) throw new Denied(429);
      const named = room.named(c.req.header('Device-Id'), c.req.header('Client-Id'));
      c.set('device', await authorized(engine.db, session, tx => open(tx, session, named)));
      c.set('place', await engineOf(engine, session.user));
      await next();
    },
    upgradeWebSocket(c => {
      const { session, heardBy } = c.get('device') as Opened;
      const version = Number(c.req.header('Protocol-Version') ?? 1);
      const control = deviceControls();
      return xiaozhiLine(
        desk,
        session,
        {
          agreed: heardBy,
          limits: deviceLimits(session),
          opening: text => remind(session, text),
          async command(text) {
            const wanted = order(text);
            return wanted && shelf.say(await control.obey(wanted), replyLanguage(text));
          },
          notice: reply => shelf.forReply(reply),
          unagreed: text => shelf.say('agree', replyLanguage(text)),
          // Each device has its own music, whichever connection it asks on.
          music: engine.music?.inCall(session.user, session.id)
        },
        { version, control, place: c.get('place') as Engine }
      );
    })
  );
  return app;
}
// Read for every sentence. The account's own switch decides first.
export const deviceLimits = (session: Session) => async (tx: Transaction) => {
  const [row] = (
    await tx.execute<{ recall: boolean; remember: boolean }>(
      sql`select a.memory and d.recall as recall,a.memory and d.remember as remember
        from devices d join accounts a on a.user_id=d.user_id where d.id=${session.id} and d.user_id=${session.user}`
    )
  ).rows;
  if (!row) throw new Denied(401);
  return { recall: row.recall, remember: row.remember ? ('ask' as const) : ('no' as const) };
};
