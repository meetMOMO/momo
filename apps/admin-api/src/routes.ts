import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { OncallPlan } from '@meetmomo/momo-admission';
import {
  alerts,
  intentAlerts,
  intentLimitsFrom,
  latencyAlerts,
  latencyLimitsFrom,
  limitsFrom,
  screeningAlerts,
  stepAlerts,
  unansweredAlerts,
  type Database,
  type IntentHealth,
  type LatencyHealth,
  type QueueHealth,
  type ScreeningHealth,
  type StepHealth,
  type Unanswered
} from '@meetmomo/momo-database';
import { errorCode, logger } from '@meetmomo/momo-probe/log';
import { guessLimiter, lanes, sourceOf } from '@meetmomo/momo-probe/limit';
import { deriveKey, keep, same, weakPassword } from '@meetmomo/momo-probe/secret';
import type { Price } from './config.js';
import { call, callAs, Refusal } from './database.js';
import { nameOf } from './faults.js';
import type { Notify, Send } from './notify.js';
import { providerRoutes } from './providers.js';
import { iso, pausedUntil, type FaultRow } from './watch.js';

const uuid = z.uuid();
const password = z.string().min(12).max(128);
const reason = z.string().trim().min(2).max(200);
const account = z.string().trim().min(1).max(64);
const instant = z.iso.datetime({ offset: true }).optional();
const days = z.coerce.number().int().min(1).max(92);

export type Signed = { Variables: { token: string } };
export type Asks = <T>(c: Context<Signed>, name: string, ...values: Parameters<typeof call>[2][]) => Promise<T>;
export type Console = {
  db: Database;
  origin?: string;
  prices: Map<string, Price>;
  // The key only the chat service on this server has, the plan it follows and the group it leads to.
  oncall: { key?: string; plan: () => OncallPlan | undefined; notify?: Notify; send?: Send };
  // Where a pause of the notices about faults is written down.
  evidence?: string;
};

const sessionHours = 12;
export function consoleRoutes({ db, origin, prices, oncall, evidence }: Console) {
  const app = new Hono();
  const secure = !origin?.startsWith('http:');
  const cookie = secure ? '__Secure-momo-console' : 'momo-console';
  // The chat may have the same address (D-40). Its requests must not carry this.
  const scope = { path: '/admin/', secure, httpOnly: true, sameSite: 'Strict' } as const;

  app.onError((error, c) => {
    if (error instanceof Refusal) return c.json({ error: error.code }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: 'invalid' }, 400);
    // The place and a code, never a message: a database error can quote what it refused.
    logger.warn('console_failed', {
      method: c.req.method,
      route: c.req.path.replace(/[0-9a-f-]{36}/g, ':id').replace(/^(\/api\/accounts\/).*(\/\w+)$/, '$1:name$2'),
      error: errorCode(error instanceof Error && error.cause ? error.cause : error)
    });
    return c.json({ error: 'unavailable' }, 503);
  });
  app.use('*', bodyLimit({ maxSize: 32 * 1024, onError: c => c.json({ error: 'invalid' }, 413) }));
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    await next();
  });

  // The chat service asks for a notice (MOMO-US-504). The proxy does not lead here. The key has to be right and the case
  // has to exist, so nobody can make the group ring.
  app.post('/internal/oncall', async c => {
    const token = /^Bearer (\S+)$/.exec(c.req.header('Authorization') ?? '')?.[1];
    if (!oncall.key || !token || !same(token, oncall.key)) throw new Refusal(401);
    const body = z.looseObject({ case: uuid, receiver: z.string().max(32) }).parse(await c.req.json());
    const item = await call<{ case: string; reason: string; at: string } | null>(
      db,
      'case_known',
      oncall.key,
      body.case
    );
    if (!item) throw new Refusal(404);
    if (!oncall.notify) return c.json({ status: 'refused' });
    const duty = oncall.plan()?.receivers.find(({ id }) => id === body.receiver)?.name;
    try {
      await oncall.notify({ ...item, duty }, AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(10_000)]));
    } catch {
      return c.json({ error: 'not_delivered' }, 502);
    }
    return c.json({ status: 'accepted' });
  });

  const api = new Hono<Signed>();
  api.use('*', async (c, next) => {
    // Another site can neither send this header nor read an answer.
    if (
      c.req.method !== 'GET' &&
      (c.req.header('X-Momo') !== 'console' || c.req.header('Sec-Fetch-Site') === 'cross-site')
    )
      return c.json({ error: 'forbidden' }, 403);
    await next();
  });

  // The database counts wrong tries by name and by where they come from, so that nobody can keep somebody else out. Where
  // they come from has a budget for all names together, as in the chat (MOMO-US-404), or one computer could fill the record
  // that nobody can delete from. And a try costs a hash and two questions to the database, and the notices to the group on
  // duty (MOMO-US-504) need the same threads and connections. So only two go on at once, and one of each place. With IPv6 a
  // place is a whole network here, because one computer can have any number of addresses in it.
  const sources = guessLimiter(
    () => {
      throw new Refusal(429, 'limited');
    },
    Date.now,
    60
  );
  // Too many wait. Whoever hears this may have tried nothing yet, and need not wait for 15 minutes.
  const busy = () => {
    throw new Refusal(503, 'busy');
  };
  const ofSource = lanes(busy, 1, 10);
  const ofAll = lanes(busy, 2, 100);
  // The name decides which salt to use, whether or not anyone has it. The database counts, compares and records.
  api.post('/login', async c => {
    const { name, password } = z
      .strictObject({ name: z.string().min(1).max(64), password: z.string().min(1).max(128) })
      .parse(await c.req.json());
    const token = randomBytes(32).toString('base64url');
    const from = sourceOf(c.req.header('X-Forwarded-For'), 3);
    const work = async () => {
      const salt = await call<string>(db, 'login_salt', name);
      return call<'ok' | 'wrong' | 'limited'>(db, 'login', name, await deriveKey(password, salt), token, from);
    };
    const result = await ofSource(from, async () => {
      // Counted here, one after the other: those that still wait have not guessed anything.
      sources.take(from);
      let result: Awaited<ReturnType<typeof work>> | undefined;
      try {
        return (result = await ofAll('login', work));
      } finally {
        // The right password, or no answer at all.
        if (!result || result === 'ok') sources.release(from);
      }
    });
    if (result !== 'ok') return c.json({ error: result }, result === 'limited' ? 429 : 401);
    setCookie(c, cookie, token, { ...scope, maxAge: sessionHours * 3600 });
    return c.json(await call(db, 'me', token));
  });
  api.use('*', async (c, next) => {
    const token = getCookie(c, cookie);
    if (!token) throw new Refusal(401);
    c.set('token', token);
    await next();
  });
  const ask: Asks = (c, name, ...values) => callAs(db, c.get('token'), name, ...values);
  const because = async (c: Context) => z.strictObject({ reason }).parse(await c.req.json()).reason;

  api.get('/me', async c => c.json(await ask(c, 'me')));
  api.post('/logout', async c => {
    await ask(c, 'logout');
    deleteCookie(c, cookie, scope);
    return c.body(null, 204);
  });
  api.post('/password', async c => {
    const { current, next } = z
      .strictObject({ current: z.string().min(1).max(128), next: password })
      .refine(value => value.current !== value.next)
      .parse(await c.req.json());
    if (weakPassword(next, (await ask<{ name: string }>(c, 'me')).name)) throw new Refusal(400, 'invalid');
    const salt = await ask<string>(c, 'own_salt');
    const fresh = await keep(next);
    const result = await ask<'ok' | 'wrong' | 'limited'>(
      c,
      'change_password',
      await deriveKey(current, salt),
      fresh.salt,
      fresh.key
    );
    // 403, because the page takes a 401 for a login that ended.
    if (result !== 'ok') return c.json({ error: result }, result === 'limited' ? 429 : 403);
    return c.body(null, 204);
  });

  api.get('/audit', async c => {
    const query = z
      .object({
        since: instant,
        until: instant,
        before: instant,
        operator: z.string().max(64).optional(),
        account: z.string().max(64).optional()
      })
      .parse(c.req.query());
    return c.json(await ask(c, 'audit_log', query.since, query.until, query.operator, query.account, query.before));
  });

  // ── Accounts and invitations (MOMO-US-502) ──
  api.get('/accounts', async c => {
    const { search, skip } = z
      .object({ search: z.string().max(64).optional(), skip: z.coerce.number().int().min(0).max(1e6).default(0) })
      .parse(c.req.query());
    return c.json(await ask(c, 'accounts', search, skip));
  });
  // `suspend` stops the replies and nothing else (MOMO-US-510). `disable` lets nobody in, for a password that got out.
  const steps = {
    suspend: 'suspend_account',
    unsuspend: 'unsuspend_account',
    disable: 'disable_account',
    enable: 'enable_account',
    logout: 'end_logins'
  } as const;
  for (const [path, name] of Object.entries(steps))
    api.post(`/accounts/:name/${path}`, async c => {
      await ask(c, name, account.parse(c.req.param('name')), await because(c));
      return c.body(null, 204);
    });
  // It leaves here once and is kept nowhere. The database refuses while the debug switch is off.
  api.post('/accounts/:name/password', async c => {
    const why = await because(c);
    const temporary = randomBytes(12).toString('base64url');
    const { salt, key } = await keep(temporary);
    await ask(c, 'reset_password', account.parse(c.req.param('name')), salt, key, why);
    return c.json({ password: temporary }, 201);
  });
  api.get('/invitations', async c => c.json(await ask(c, 'invitation_list')));
  api.post('/invitations', async c => {
    const body = z
      .strictObject({
        uses: z.number().int().min(1).max(100),
        days: z.number().int().min(1).max(90),
        region: z
          .string()
          .regex(/^[A-Z]{2}$/)
          .optional()
      })
      .parse(await c.req.json());
    return c.json(await ask(c, 'invite', body.uses, body.days, body.region), 201);
  });
  api.get('/invitations/regions', async c => c.json(await ask(c, 'invitation_regions')));
  api.post('/invitations/:id/revoke', async c => {
    await ask(c, 'uninvite', uuid.parse(c.req.param('id')));
    return c.body(null, 204);
  });

  providerRoutes(api, ask, { send: oncall.send, origin });

  // ── Chats (MOMO-US-503) ── Every request is its own transaction, so the record is in before anything can be read.
  api.post('/chats', async c => {
    const body = z.strictObject({ account, reason }).parse(await c.req.json());
    return c.json({ view: await ask<string>(c, 'open_chat', body.account, body.reason) }, 201);
  });
  api.get('/chats/:view', async c => c.json(await ask(c, 'chat_conversations', uuid.parse(c.req.param('view')))));
  api.get('/chats/:view/memory', async c => c.json(await ask(c, 'chat_memory', uuid.parse(c.req.param('view')))));
  api.get('/chats/:view/turns', async c => {
    const query = z
      .object({ conversation: uuid, before: z.coerce.number().int().min(1).optional() })
      .parse(c.req.query());
    return c.json(await ask(c, 'chat_turns', uuid.parse(c.req.param('view')), query.conversation, query.before));
  });

  // ── Crisis cases (MOMO-US-504) ──
  api.get('/cases', async c => c.json(await ask(c, 'cases')));
  api.post('/cases/:id/claim', async c => {
    await ask(c, 'claim_case', uuid.parse(c.req.param('id')));
    return c.body(null, 204);
  });
  api.post('/cases/:id/contact', async c => {
    const view = await ask<string>(c, 'open_case', uuid.parse(c.req.param('id')));
    return c.json(await ask(c, 'read_case', view));
  });
  api.post('/cases/:id/close', async c => {
    const { decision, contact } = z
      .strictObject({
        decision: z.enum(['handoff_confirmed', 'reviewed_no_contact', 'false_positive']),
        // Left out only by a page that was open while the console was updated. It does not know the question, and the case
        // has to be closed from there all the same. The answer stays empty, as with a program from before.
        contact: z.enum(['reached', 'not_reached', 'not_tried']).optional()
      })
      .parse(await c.req.json());
    // None of it can be changed later, and the one says that nobody was to be called.
    if (decision === 'reviewed_no_contact' && contact === 'reached') throw new Refusal(400, 'contradiction');
    await ask(c, 'close_case', uuid.parse(c.req.param('id')), decision, contact);
    return c.body(null, 204);
  });

  // ── Complaints and appeals (MOMO-US-505) ──
  api.get('/complaints', async c => c.json(await ask(c, 'complaint_queue')));
  api.post('/complaints/:source/:id/answer', async c => {
    // `resume` answers an appeal by someone whose replies stopped because of their age (MOMO-US-013 AC6).
    const { answer, resume } = z
      .strictObject({ answer: z.string().trim().min(1).max(2000), resume: z.boolean().optional() })
      .parse(await c.req.json());
    const source = z.enum(['complaint', 'notice']).parse(c.req.param('source'));
    await ask(c, 'answer_complaint', source, uuid.parse(c.req.param('id')), answer, resume ?? null);
    return c.body(null, 204);
  });

  // ── State of the service (MOMO-US-506) ── The same numbers and the same limits as the worker's own alerts.
  api.get('/status', async c => {
    const screening = limitsFrom();
    const latency = latencyLimitsFrom();
    const intent = intentLimitsFrom();
    const state = await ask<{
      queue: QueueHealth;
      screening: ScreeningHealth;
      intent: IntentHealth;
      latency: LatencyHealth;
    }>(c, 'health', screening.windowSeconds, intent.windowSeconds, latency.windowSeconds);
    const { steps, overdue, unanswered, faults } = await ask<{
      steps: StepHealth[];
      overdue: boolean;
      unanswered: Unanswered;
      faults: FaultRow[];
    }>(c, 'fault_state');
    return c.json({
      ...state,
      unanswered,
      // What the group on duty was told (MOMO-US-412). Nothing without a group.
      notices: oncall.notify
        ? {
            paused_until: iso((await pausedUntil(evidence)) ?? null),
            faults: faults.map(({ item, says, since, cleared_at, told_at, failed_at }) => ({
              item,
              name: nameOf(item),
              says,
              since,
              cleared_at,
              state: failed_at ? 'undelivered' : told_at ? 'told' : 'waiting'
            }))
          }
        : null,
      alerts: [
        ...unansweredAlerts(unanswered),
        ...alerts(state.queue),
        ...(overdue ? ['retention'] : []),
        ...screeningAlerts(state.screening, screening),
        ...stepAlerts(steps),
        ...intentAlerts(state.intent, intent),
        ...latencyAlerts(state.latency, latency)
      ]
    });
  });
  api.post('/status/unknown', async c => {
    await ask(c, 'seen_unknown');
    return c.body(null, 204);
  });
  api.post('/jobs/:id/replay', async c => {
    await ask(c, 'replay_job', uuid.parse(c.req.param('id')));
    return c.body(null, 204);
  });
  const fault = z.string().regex(/^[a-z_]{2,32}$/);
  api.post('/channels/:channel/stop', async c => {
    const body = z.strictObject({ faults: z.array(fault).min(1).max(10), reason }).parse(await c.req.json());
    const channel = z.enum(['replies', 'text', 'speech']).parse(c.req.param('channel'));
    return c.json({ id: await ask<string>(c, 'stop_channel', channel, body.faults, body.reason) }, 201);
  });
  api.post('/incidents/:id/resume', async c => {
    const body = z
      .strictObject({ build: z.string().trim().min(1).max(64), passed: z.array(fault).max(10), reason })
      .parse(await c.req.json());
    await ask(c, 'resume_channel', uuid.parse(c.req.param('id')), body.build, body.passed, body.reason);
    return c.body(null, 204);
  });

  // ── Reports (MOMO-US-507) ──
  api.get('/usage', async c => {
    const rows = await ask<Usage[]>(c, 'usage', days.default(30).parse(c.req.query('days')));
    return c.json({ priced: prices.size > 0, rows: rows.map(row => ({ ...row, cost: costOf(row, prices) })) });
  });
  api.get('/feedback', async c => c.json(await ask(c, 'feedback', days.default(7).parse(c.req.query('days')))));
  api.get('/deletions', async c => c.json(await ask(c, 'deletion_list')));
  api.get('/settings', async c => c.json(await ask(c, 'settings')));
  api.all('*', () => {
    throw new Refusal(404);
  });
  app.route('/api', api);
  return app;
}

export type Usage = {
  day: string;
  model: string;
  speech: boolean;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  characters: number;
  uncounted: number;
  unknown: number;
};
// In the ledger a model is written as service/model/route. Only what the service itself counted has a cost.
export function costOf(row: Usage, prices: Map<string, Price>) {
  const price = prices.get(row.model.split('/')[1] ?? '');
  if (!price) return null;
  return row.speech
    ? (row.characters * price.input) / 10_000
    : (row.input_tokens * price.input + row.output_tokens * price.output) / 1_000_000;
}
