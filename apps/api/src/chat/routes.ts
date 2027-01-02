import { timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { sign, verify } from 'hono/jwt';
import { z } from 'zod';
import { classify, proposals } from '@meetmomo/momo-core';
import {
  sql,
  asUser,
  consent,
  preview,
  erase,
  deletionProgress,
  exportFile,
  fileComplaint,
  putFeedback,
  withdrawFeedback,
  listComplaints,
  memoryList,
  noteList,
  rewordNote,
  candidateList,
  decide,
  editPerson,
  createManualPerson,
  editManualPerson,
  aboutMe,
  removeConversationMemory,
  isLocalUser,
  iso,
  setFeatures,
  skipOnboarding,
  chooseOnboarding,
  resolveOnboarding,
  claimMemoryHint,
  onboardingState,
  signupOpen,
  agreedNotice,
  agreeToNotice,
  emergencyContact,
  replaceContact,
  appleAccount,
  appleSubject,
  signInWays,
  staffCanRead,
  dismissOpening,
  waitingOpening
} from '@meetmomo/momo-database';
import {
  agentEdit,
  appClient,
  appleStatement,
  complaintRequest,
  deletionRequest,
  deletionScope,
  deviceBinding,
  deviceSettings,
  displayConnection,
  displayTicket,
  handoffRequest,
  loginRequest as login,
  memoryFeatures,
  manualPerson,
  onboardingChoice,
  onboardingHint,
  messageRequest as message,
  noticeAgreement,
  passwordErrors,
  recoveryCodeRequest,
  noteEdit,
  personEdit,
  playerAction,
  refreshRequest,
  renameRequest,
  replyFeedbackRequest,
  signupNoticeVersion,
  uuid,
  voiceSample,
  type AgentProfile,
  type AppClient,
  type AppTokens,
  type Channels,
  type ComplaintReceipt,
  type ComplaintRecord,
  type ConversationRecord,
  type Conversations,
  type Created,
  type Decision,
  type DeletionPlan,
  type DeletionReceipt,
  type DeletionStatus,
  type Devices,
  type DisplaySecret,
  type DisplayTicketMade,
  type EmergencyContact,
  type ExportTicket,
  type HandoffCode,
  type History,
  type LoginRecord,
  type MemoryStatus,
  type NoteSaved,
  type ModelResponse,
  type NoticeState,
  type OnboardingHintResult,
  type PlayerState,
  type RecoveryCode,
  type ReplyFeedback,
  type SignupState,
  type TurnAccepted,
  type Voices
} from '@meetmomo/momo-contract';
import { contactRequest, historyQuery } from '@meetmomo/momo-contract/api';
import { engineOf } from './places.js';
import { chosenReader, followVoice, speechConsent, speechOn, streamAudio, ticket } from './speech.js';
import { voiceRoom } from './voices.js';
import { speakerEmbedding, transcribe } from './local-voice.js';
import { follow } from './events.js';
import { openingConsent } from './openings.js';
import {
  changePassword,
  giveRecoveryCode,
  knownTimezone,
  localLogin,
  recoverAccount,
  WeakPassword
} from './local-account.js';
import { readAgent, saveAgent } from './agent.js';
import { handoffs } from './handoff.js';
import type { Apple, AppleStatement } from './apple.js';
import { bearer, exchange, firstTokens, leave, listLogins, phoneSession, renameLogin, stopLogin } from './logins.js';
import {
  authorized,
  cancelTurns,
  conversation,
  Denied,
  haltedBy,
  openSession,
  read,
  Refused,
  noticePair,
  renewSession,
  startConversation,
  type Session,
  type Voucher
} from './store.js';
import { requireAdmission, type Engine } from './engine.js';
import type { DeviceRoom } from '../voice/devices.js';
import { wavOf } from '../skills/library.js';
import { submitTurn } from './submit.js';
import { loginLimiter, sourceOf } from './login-limit.js';
import { lanes, seats } from '@meetmomo/momo-probe/limit';
import { signUp, signUpOpenly } from './signup.js';
import { crashReport } from '@meetmomo/momo-contract/api';
import { errorCode, logger } from '@meetmomo/momo-probe/log';

const claims = { iss: 'momo-local', aud: 'momo-api' };

// `server`: how long a login lasts without use and at most (MOMO-US-401). It also closes registration without an
// invitation, marks the cookie HTTPS-only and takes away what only a developer may see. Without it a login of the page
// lasts one hour. `signup`: whether the settings allow anyone real to sign up with an invitation (MOMO-US-404), or that
// anyone may without one (D-41). `apple`: set up to check who Apple vouches for (MOMO-US-615). `filing`: the numbers the
// page shows before a login (MOMO-US-404).
type ServerLogin = {
  idleMs: number;
  maxMs: number;
  signup?: boolean | 'anyone' | (() => boolean | Promise<ReadonlySet<string>>);
  apple?: Apple;
  filing?: NoticeState['filing'];
};
const pageHour = 3_600_000;
// A phone stays logged in like on a server, also on a developer's machine.
const phoneLogin: ServerLogin = { idleMs: 7 * 24 * pageHour, maxMs: 30 * 24 * pageHour };
export type LoginConfig = { key: string } & (
  | { local: true; warmup?: () => Promise<void>; server?: ServerLogin }
  | { local?: false; users: Map<string, { password: string; region: string }>; editableAgent?: boolean }
);
// How long the login of a phone lasts without use.
export const phoneIdleMs = (config: LoginConfig) => ((config.local && config.server) || phoneLogin).idleMs;
export async function authenticate(token: string | undefined, config: LoginConfig): Promise<Session> {
  if (!token) throw new Denied(401);
  try {
    const payload = await verify(token, config.key, { alg: 'HS256', ...claims });
    if (
      typeof payload.sub !== 'string' ||
      !(config.local ? isLocalUser(payload.sub) : config.users.has(payload.sub)) ||
      typeof payload.exp !== 'number' ||
      !Number.isSafeInteger(payload.exp) ||
      payload.iss !== claims.iss ||
      payload.aud !== claims.aud ||
      payload.exp <= Date.now() / 1000
    )
      throw new Denied(401);
    return { user: payload.sub, id: uuid.parse(payload.jti), until: new Date(payload.exp * 1000) };
  } catch {
    throw new Denied(401);
  }
}

export function chatRoutes(
  engine: Engine,
  config: LoginConfig,
  wake: (user: string, urgent?: boolean) => void,
  devices?: DeviceRoom
) {
  const db = engine.db;
  const { server, warmup } = config.local ? config : {};
  engine.developerDiagnostics = config.local === true && !server;
  const cookie = config.local ? 'momo_local_session' : 'momo_session';
  const path = config.local ? '/api/local' : '/api/chat';
  const cookieScope = { path, ...(server ? { secure: true } : {}) };
  const editableAgent = config.local || config.editableAgent === true;
  const lasting = server ?? phoneLogin;
  const isAccount = (user: string) => (config.local ? isLocalUser(user) : config.users.has(user));
  const app = new Hono<{ Variables: { session: Session } }>();
  const voices = voiceRoom(engine);
  const attempts = loginLimiter(() => engine.clock().getTime());
  // Wrong tries by where they come from, whatever the name (MOMO-US-404). Every name has a budget of its own, and every
  // try costs a password hash. A family or an office shares an address, so there is room for more than one of them. Only
  // a server knows addresses: on a development machine one person's wrong tries would shut out everybody.
  const sources = server && loginLimiter(() => engine.clock().getTime(), 60);
  const wrongCodes = loginLimiter(() => engine.clock().getTime());
  const passes = handoffs(() => engine.clock().getTime());
  const newcomers = loginLimiter(() => engine.clock().getTime(), 20, 60 * 60_000);
  // The connections to the database are shared out by asUser(). Here an account gets as many requests in hand as no page
  // ever needs, and three messages whose check is under way, because all accounts share the model that checks them
  // (MOMO-US-001). More messages wait, and a cry for help does not wait behind the others. Whoever is turned away all the
  // same hears that the server is busy, and the page and the phone send it again.
  const crowded = () => {
    throw new Denied(503);
  };
  const enter = seats(crowded, 50, Infinity);
  const checks = { ordinary: lanes(crowded, 3, 200), urgent: lanes(crowded, 3, 200) };
  // Only a server has a proxy in front that replaces the header. Elsewhere anyone could write it.
  const source = (c: Context) => (server ? sourceOf(c.req.header('X-Forwarded-For')) : 'local');
  // One try at an account with a password or a recovery code. By the name the client typed and where it came from, so
  // guesses against one account share a budget and nobody can lock the owner out from somewhere else, and by where it came
  // from alone. Both are counted before any credential work.
  const guess = (c: Context, user: unknown) => {
    const from = source(c);
    const name = `${from} ${typeof user === 'string' ? user.trim().toLowerCase().slice(0, 64) : ''}`;
    attempts.take(name);
    try {
      sources?.take(from);
    } catch (error) {
      attempts.release(name);
      throw error;
    }
    return {
      right() {
        attempts.clear(name);
        sources?.release(from);
      },
      none() {
        attempts.release(name);
        sources?.release(from);
      }
    };
  };
  app.onError((error, c) => {
    if (error instanceof Denied) return c.json({ error: 'unavailable' }, error.status);
    if (error instanceof Refused) return c.json({ error: error.reason }, 403);
    if (error instanceof WeakPassword) return c.json({ error: passwordErrors[0] }, 400);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: 'invalid_request' }, 400);
    // The client only sees a generic 503. Keep the error class and PostgreSQL or Node code (never the message)
    // so a database timeout can be told from a closed channel or a logic fault. Voice routes, including the speech
    // switch and reply audio tickets, log nothing (306).
    if (!/\/(transcribe|speaker-embedding|audio\/|speech(?:\/|$))/.test(c.req.path))
      logger.warn('request_failed', {
        method: c.req.method,
        path: c.req.path,
        error: errorCode(error),
        cause: error instanceof Error && error.cause ? errorCode(error.cause) : null
      });
    return c.json({ error: 'unavailable' }, 503);
  });
  // Nothing a page sends here comes near this size, and a request without a login must not fill the memory. Recordings
  // have their own limit.
  const small = bodyLimit({ maxSize: 64 * 1024, onError: c => c.json({ error: 'too_large' }, 413) });
  const recording = (c: Context) => /\/(?:transcribe|speaker-embedding)$/.test(c.req.path);
  app.use('*', (c, next) => (recording(c) ? next() : small(c, next)));
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    if (
      c.req.method !== 'GET' &&
      (c.req.header('Sec-Fetch-Site') === 'cross-site' || c.req.header('X-Momo') !== 'chat')
    )
      return c.json({ error: 'forbidden' }, 403);
    await next();
  });
  const modelStatus = engine.provider.modelStatus;
  if (config.local && !server && modelStatus)
    app.get('/model', async c => {
      const [local, external] = await Promise.all([modelStatus(), engine.openai?.modelStatus?.()]);
      if (local.state !== 'ready') {
        if (external) return c.json({ ...external, options: [external] } satisfies ModelResponse);
        return c.json({ provider: 'openai', state: 'unconfigured', model: null, options: [] } satisfies ModelResponse);
      }
      const option = warmup ? { ...local, warmup: true as const } : local;
      const selected = engine.preferOpenai && external ? external : option;
      return c.json({ ...selected, options: external ? [option, external] : [option] } satisfies ModelResponse);
    });
  app.post('/login', async c => {
    const { app: phone, ...body } = z.looseObject({ app: appClient.optional() }).parse(await c.req.json());
    const tried = guess(c, body.user);
    let user: string;
    let timezone: string | undefined;
    let credential: number | undefined;
    let region = 'unknown';
    try {
      if (config.local) {
        ({ user, timezone, credential } = await localLogin(db, body, !server));
      } else {
        const parsed = login.parse(body);
        user = parsed.user;
        const fixture = config.users.get(user);
        const supplied = Buffer.from(parsed.password);
        if (
          !fixture ||
          supplied.length !== Buffer.byteLength(fixture.password) ||
          !timingSafeEqual(supplied, Buffer.from(fixture.password))
        )
          throw new Denied(401);
        region = fixture.region;
      }
    } catch (error) {
      // A malformed request, an outage or asking to register where nobody can is not a password guess, and must not lock
      // the name for its owner.
      if (!(error instanceof Denied) || error.status === 403) tried.none();
      throw error;
    }
    tried.right();
    requireAdmission(engine, user);
    if (phone) return c.json((await keepPhone(phone, user, region, timezone, credential)) satisfies AppTokens);
    const { restricted } = await keepPage(c, user, region, timezone, credential);
    // A temporary password opens nothing but the form for a new one (MOMO-US-502).
    return c.json(restricted ? { user, newPassword: true } : { user });
  });
  async function keepPhone(
    phone: AppClient,
    user: string,
    region: string,
    timezone: string | undefined,
    credential: number | undefined,
    voucher?: Voucher
  ) {
    const id = crypto.randomUUID();
    const now = Date.now();
    const end = new Date(now + lasting.maxMs);
    const expires = new Date(now + Math.min(lasting.idleMs, lasting.maxMs));
    await openSession(db, user, id, expires, region, timezone, credential, phone, voucher);
    requireAdmission(engine, user);
    if (config.local) wake(user);
    return firstTokens(config.key, user, id, end);
  }
  async function keepPage(
    c: Context,
    user: string,
    region: string,
    timezone: string | undefined,
    credential: number | undefined
  ) {
    const id = crypto.randomUUID();
    const maxAge = server ? Math.floor(server.maxMs / 1000) : pageHour / 1000;
    const exp = Math.floor(Date.now() / 1000) + maxAge;
    // The cookie carries the longest a login can last. The stored row ends an unused one earlier.
    const expires = server ? Math.min(Date.now() + server.idleMs, exp * 1000) : exp * 1000;
    const opened = await openSession(db, user, id, new Date(expires), region, timezone, credential);
    const token = await sign({ ...claims, sub: user, jti: id, exp }, config.key, 'HS256');
    requireAdmission(engine, user);
    setCookie(c, cookie, token, { httpOnly: true, sameSite: 'Strict', maxAge, ...cookieScope });
    if (config.local) wake(user);
    return opened;
  }
  // Who can read along, for the line that is always on the page, also before a login (MOMO-US-503).
  app.get('/notice', async c =>
    c.json({
      version: signupNoticeVersion,
      staff: !!server && (await staffCanRead(db)),
      ...(server?.filing ? { filing: server.filing } : {})
    } satisfies NoticeState)
  );
  // A new password with the recovery code (MOMO-US-509). It shares the budget of the login form, so guessing here is no
  // second chance, and every refusal reads the same.
  if (config.local)
    app.post('/recover', async c => {
      const body = z.looseObject({}).parse(await c.req.json());
      const tried = guess(c, body.user);
      let code: string;
      try {
        code = await recoverAccount(db, body);
      } catch (error) {
        if (!(error instanceof Denied)) tried.none();
        throw error;
      }
      tried.right();
      return c.json({ code } satisfies RecoveryCode);
    });
  if (server) {
    // Says only whether the page should offer a signup form. With both conditions met it still takes an invitation.
    // The conditions are asked for each time, because one of them can go missing while the switch stays on.
    const { signup, apple } = server;
    const home = engine.support?.region ?? 'unknown';
    const anyone = signup === 'anyone';
    const ready = async (): Promise<ReadonlySet<string>> => {
      const found = typeof signup === 'function' ? await signup() : anyone || signup === true;
      return typeof found === 'boolean' ? new Set(found ? [home] : []) : found;
    };
    app.get('/register', async c =>
      c.json({
        open: !!(await ready()).size && (await signupOpen(db)),
        notice: signupNoticeVersion,
        ...(anyone ? { anyone } : {}),
        ...(apple ? { apple: true } : {})
      } satisfies SignupState)
    );
    const register = async (c: Context, body: unknown, subject?: string) =>
      anyone
        ? signUpOpenly(db, body, { source: source(c), tries: newcomers, region: home, apple: subject })
        : signUp(db, body, {
            source: source(c),
            wrongCodes,
            ready: await ready(),
            now: engine.clock(),
            region: home,
            apple: subject
          });
    app.post('/register', async c => {
      const { app: phone, ...body } = z.looseObject({ app: appClient.optional() }).parse(await c.req.json());
      const { user, timezone, region } = await register(c, body);
      if (phone) return c.json((await keepPhone(phone, user, region, timezone, 0)) satisfies AppTokens, 201);
      await keepPage(c, user, region, timezone, 0);
      return c.json({ user }, 201);
    });
    // Sign in with Apple, on phones only (MOMO-US-615).
    if (apple) {
      // There is no name to count tries by, only where they come from. A statement that holds costs nothing.
      const vouched = async (c: Context, statement: AppleStatement) => {
        const from = `apple ${source(c)}`;
        attempts.take(from);
        try {
          const subject = await apple.whoIs(statement);
          attempts.release(from);
          return subject;
        } catch (error) {
          if (!(error instanceof Denied) || error.status !== 401) attempts.release(from);
          throw error;
        }
      };
      const enter = (statement: AppleStatement, phone: AppClient, user: string, region: string, timezone?: string) => {
        requireAdmission(engine, user);
        apple.spend(statement);
        return keepPhone(phone, user, region, timezone, undefined);
      };
      const asked = z.strictObject({
        app: appClient,
        ...appleStatement.shape,
        timezone: knownTimezone.optional()
      });
      app.post('/login/apple', async c => {
        const { app: phone, timezone, ...statement } = asked.parse(await c.req.json());
        const user = await appleAccount(db, await vouched(c, statement));
        if (!user) throw new Refused('signup_needed');
        return c.json((await enter(statement, phone, user, home, timezone)) satisfies AppTokens);
      });
      app.post('/register/apple', async c => {
        const { app: phone, token, nonce, ...body } = z.looseObject(asked.shape).parse(await c.req.json());
        const statement = { token, nonce };
        const subject = await vouched(c, statement);
        const known = async () => {
          const user = await appleAccount(db, subject);
          return user ? { user, region: home } : undefined;
        };
        // Somebody whose first answer got lost asks again and has an account by now. Of two at once the second one finds
        // out later, from whatever stood in its way: their number is taken, or the first one used up the invitation.
        const { user, region } =
          (await known()) ??
          (await register(c, body, subject).catch(async (error: unknown) => {
            const first = await known();
            if (!first) throw error;
            return first;
          }));
        return c.json((await enter(statement, phone, user, region, body.timezone)) satisfies AppTokens, 201);
      });
    }
  }
  // A phone asks before it knows what this server offers. Without this the answer would be about its login.
  for (const [path, there] of [
    ['/register', server],
    ['/login/apple', server?.apple],
    ['/register/apple', server?.apple]
  ] as const)
    if (!there)
      app.all(path, () => {
        throw new Denied(404);
      });
  const admitted = (user: string) => {
    if (!isAccount(user)) throw new Denied(401);
    requireAdmission(engine, user);
  };
  app.post('/login/refresh', async c => {
    const { refresh } = refreshRequest.parse(await c.req.json());
    const { tokens } = await exchange(db, config.key, refresh, lasting.idleMs, passes, admitted);
    return c.json(tokens satisfies AppTokens);
  });
  // For the user's own watch (MOMO-US-609). Only for who has a refresh token, and it is used up: with less than that, a
  // copy that is good for a few minutes could be turned into a login that lasts, and nobody would notice.
  app.post('/sessions/handoff', async c => {
    const { refresh } = refreshRequest.parse(await c.req.json());
    const admit = (user: string, id: string) => {
      admitted(user);
      attempts.take(`handoff ${id}`);
    };
    const { tokens, handed } = await exchange(db, config.key, refresh, lasting.idleMs, passes, admit, true);
    return c.json({ ...handed!, tokens } satisfies HandoffCode, 201);
  });
  // Another device of somebody whose phone asked for a code (MOMO-US-609). There is no name to count wrong tries by, only
  // where they come from. A good code counts as none, so that nobody can keep others at the same address out.
  app.post('/login/handoff', async c => {
    const asked = handoffRequest.extend({ app: appClient, timezone: knownTimezone.optional() });
    const { app: phone, code, timezone } = asked.parse(await c.req.json());
    const by = passes.find(code);
    if (!by) {
      attempts.take(`handoff ${source(c)}`);
      throw new Denied(401);
    }
    requireAdmission(engine, by.user);
    // The account is there already, so no region is written.
    const tokens = await keepPhone(phone, by.user, 'unknown', timezone, undefined, by);
    attempts.clear(`handoff ${by.id}`);
    return c.json(tokens satisfies AppTokens);
  });
  // A one-time receipt can check cleanup progress after full deletion, without restoring account access.
  app.post('/deletions/:id/status', async c => {
    const { user, proof } = z.strictObject({ user: z.string().max(64), proof: uuid }).parse(await c.req.json());
    const id = uuid.parse(c.req.param('id'));
    if (!isAccount(user)) throw new Denied(404);
    const progress = await asUser(db, user, tx => deletionProgress(tx, user, id, proof));
    if (!progress) throw new Denied(404);
    return c.json(progress satisfies DeletionStatus);
  });
  app.use('*', async (c, next) => {
    const authorization = c.req.header('Authorization');
    const kept = getCookie(c, cookie);
    // One way in per request. With both, whoever sent it could mean either account.
    if (authorization !== undefined && kept) throw new Denied(400);
    // A device's token is not accepted anywhere here: it only opens the voice channel.
    const session =
      authorization === undefined
        ? await authenticate(kept, config)
        : await phoneSession(config.key, bearer(authorization));
    if (!isAccount(session.user)) throw new Denied(401);
    requireAdmission(engine, session.user);
    c.set('session', session);
    await next();
  });
  app.use('*', async (c, next) => {
    // A message is never turned away because of what else the account does.
    if (c.req.method === 'POST' && c.req.path.endsWith('/turns')) return next();
    const leave = enter(c.get('session').user);
    try {
      await next();
    } finally {
      leave();
    }
  });
  app.use('*', async (c, next) => {
    const session = c.get('session');
    // Opening the page or doing something on it counts as use. An open tab also polls and streams, and that must not
    // keep a login alive that nobody is using.
    if (c.req.method !== 'GET' || c.req.path.endsWith('/conversations')) {
      // An idle model of our own takes longer to load than the input check waits, so start before the first message.
      if (server) void warmup?.();
      if (server || session.refresh !== undefined) await renewSession(db, session, lasting.idleMs);
    } else await noticePair(db, session);
    await next();
    requireAdmission(engine, session.user);
  });
  if (warmup && !server) {
    app.post('/model/warmup', async c => {
      // No user content or client-selected model. A warm-up is never a prerequisite for sending.
      await authorized(db, c.get('session'), async () => {}, 'share');
      void warmup().catch(() => {});
      return c.body(null, 204);
    });
  }
  if (config.local || engine.transcribe || engine.externalTranscription) {
    app.post('/transcribe', c => transcribe(engine, c.get('session'), c.req.raw));
  }
  if (engine.transcribe && engine.speakerModel && engine.speakerEmbedding) {
    app.post('/speaker-embedding', c => speakerEmbedding(engine, c.get('session'), c.req.raw));
  }
  if (editableAgent) {
    app.put('/agent', async c => {
      const session = c.get('session');
      const { speechReceiver, ...profile } = agentEdit.parse(await c.req.json());
      const place = await engineOf(engine, session.user);
      // Asked before the account is locked: the list may come from another service.
      const offered = await voices.offers(place, profile.voice);
      const saved = await authorized(db, session, async (tx, a) => {
        const saved = await saveAgent(tx, session.user, profile, offered);
        await followVoice(place, tx, a, speechReceiver);
        return saved;
      });
      return c.json(saved satisfies AgentProfile);
    });
  }
  // Several hundred voices, over lines that can be slow. Nothing in it is secret or comes from the request.
  app.get('/voices', compress(), async c => c.json((await voices.list(c.get('session'))) satisfies Voices));
  app.post('/voices/sample', async c => {
    const { voice } = voiceSample.parse(await c.req.json());
    return c.body(await voices.sample(c.get('session'), voice), 200, {
      'Content-Type': 'audio/wav',
      'X-Content-Type-Options': 'nosniff'
    });
  });
  app.put('/speech', async c => {
    const place = await engineOf(engine, c.get('session').user);
    if (!place.channels.speech) throw new Denied(404);
    const { enabled, receiver } = z
      .strictObject({ enabled: z.boolean(), receiver: z.string().max(200).optional() })
      .parse(await c.req.json());
    await authorized(db, c.get('session'), (tx, a) => speechConsent(place, tx, a, enabled, receiver));
    return c.body(null, 204);
  });
  app.post('/speech/:reply', async c =>
    c.json(await ticket(engine, c.get('session'), uuid.parse(c.req.param('reply'))))
  );
  app.get('/audio/:id', async c =>
    streamAudio(engine, c.get('session'), uuid.parse(c.req.param('id')), c.req.raw.signal)
  );
  app.delete('/audio/:id', async c => {
    const id = uuid.parse(c.req.param('id'));
    const changed = await authorized(db, c.get('session'), (tx, a) =>
      tx.execute(
        sql`update audio_requests set revoked_at=clock_timestamp() where id=${id} and user_id=${a.user_id} and revoked_at is null`
      )
    );
    if (!changed.rowCount) throw new Denied(404);
    return c.body(null, 204);
  });
  app.get('/channels', async c => {
    const place = await engineOf(engine, c.get('session').user);
    return c.json(
      (await authorized(
        db,
        c.get('session'),
        async (tx, a) => {
          const chosen = await chosenReader(place, tx, a.user_id);
          const waiting = place.channels.greeting ? await waitingOpening(tx, a, engine.clock()) : undefined;
          return {
            user: a.user_id,
            available: {
              ...place.channels,
              ...(config.local || place.transcribe || place.externalTranscription
                ? { input: !!(place.transcribe || place.externalTranscription) }
                : {}),
              ...(place.externalTranscription ? { inputReceiver: place.externalTranscription.service } : {}),
              ...(place.provider.external ? { replyService: place.provider.external.service } : {}),
              ...(place.localSpeech ? { localSpeech: true } : {}),
              ...(chosen.outside
                ? { speechReceiver: chosen.outside.target, speechService: chosen.outside.service }
                : {}),
              ...(place.transcribe && place.speakerEmbedding && place.speakerModel
                ? { speaker: place.speakerModel }
                : {})
            },
            greeting: a.greeting && place.channels.greeting,
            speech: speechOn(place, a, chosen),
            paused: !!a.paused_at,
            timezone: a.timezone,
            inbox: waiting ? [waiting] : [],
            ...(a.greeting_quieted_at ? { quieted: true } : {}),
            // Only confirmed plans are asked about, and both switches have to be on for those.
            ...(a.memory && a.events ? { plans: true } : {})
          };
        },
        'share'
      )) satisfies Channels
    );
  });
  app.put('/greeting', async c => {
    if (!engine.channels.greeting) throw new Denied(404);
    const { enabled, timezone } = z
      .strictObject({ enabled: z.boolean(), timezone: z.string().max(80).nullable() })
      .parse(await c.req.json());
    await authorized(db, c.get('session'), (tx, a) => openingConsent(tx, a, enabled, timezone, engine.clock()));
    return c.body(null, 204);
  });
  app.post('/greeting/resume', async c => {
    if (!engine.channels.greeting) throw new Denied(404);
    await authorized(db, c.get('session'), (tx, a) =>
      tx.execute(
        sql`update accounts set paused_at=null,greeting_version=greeting_version+1 where user_id=${a.user_id} and paused_at is not null`
      )
    );
    return c.body(null, 204);
  });
  // Seen, which is no answer: it stays until it is answered, turned away or too old.
  app.post('/greeting/:id/read', async c => {
    if (!engine.channels.greeting) throw new Denied(404);
    const id = uuid.parse(c.req.param('id'));
    const result = await authorized(db, c.get('session'), (tx, a) =>
      tx.execute(
        sql`update greetings set read_at=coalesce(read_at,${engine.clock()}) where id=${id} and user_id=${a.user_id} and sent_at is not null and hidden_at is null`
      )
    );
    if (!result.rowCount) throw new Denied(404);
    return c.body(null, 204);
  });
  // Not about this plan any more. The switch stays as it is, unless this is the second one in a row (MOMO-US-308).
  app.post('/greeting/:id/dismiss', async c => {
    if (!engine.channels.greeting) throw new Denied(404);
    const id = uuid.parse(c.req.param('id'));
    const gone = await authorized(db, c.get('session'), (tx, a) => dismissOpening(tx, a, id, engine.clock()));
    if (!gone) throw new Denied(404);
    return c.body(null, 204);
  });
  // A page that shows it asks every few seconds, so it waits for a writer and never for another reader. It grows with
  // every memory and repeats its field names.
  app.get('/memory', compress(), async c =>
    c.json(
      (await authorized(
        db,
        c.get('session'),
        async (tx, a) => ({
          enabled: a.memory,
          version: a.data_version,
          reflection: a.reflection,
          events: a.events,
          people: a.people,
          traits: a.traits,
          timezone: a.timezone,
          facts: await memoryList(tx, engine.clock()),
          candidates: await candidateList(tx, a, engine.clock()),
          about: await aboutMe(tx, engine.clock()),
          notes: await noteList(tx)
        }),
        'share'
      )) satisfies MemoryStatus
    )
  );
  // Every switch needs long-term memory. Turning one off stops new proposals and drops undecided ones, including
  // evidence a trait was still collecting. What the user already confirmed applies until they withdraw it.
  app.put('/memory/features', async c => {
    const body = memoryFeatures.parse(await c.req.json());
    await authorized(db, c.get('session'), async (tx, a) => {
      if (!(await setFeatures(tx, a, body))) throw new Denied(409);
      await resolveOnboarding(tx, a);
    });
    return c.body(null, 204);
  });
  // First-run explanation (MOMO-US-112). Choosing applies the selected switches in one transaction. Skipping changes
  // none. Either way it is decided once: later changes go through the memory page.
  app.post('/onboarding', async c => {
    const choice = onboardingChoice.parse(await c.req.json());
    await authorized(db, c.get('session'), async (tx, a) => {
      if (choice.action === 'skip') return skipOnboarding(tx, a);
      if (!(await chooseOnboarding(tx, a, choice))) throw new Denied(409);
    });
    return c.body(null, 204);
  });
  // The one reminder for someone who skipped, after they said something Momo could remember. The page names the
  // message it just sent. The same extraction rules that would run with memory on decide whether it qualifies, in
  // memory only: nothing about the message is stored, and no switch changes. The reminder is claimed once.
  app.post('/onboarding/hint', async c => {
    const { client_message_id } = onboardingHint.parse(await c.req.json());
    const show = await authorized(db, c.get('session'), async (tx, a) => {
      if (onboardingState(a) !== 'skipped') return false;
      const [turn] = (
        await tx.execute<{ input: string | null }>(
          sql`select input from turns where client_message_id=${client_message_id} and kind='normal' and state<>'removed' and input is not null limit 1`
        )
      ).rows;
      if (!turn?.input || !proposals(turn.input, engine.clock()).length) return false;
      return claimMemoryHint(tx, a);
    });
    return c.json({ show } satisfies OnboardingHintResult);
  });
  const decision = z.strictObject({
    revision: z.number().int().nonnegative(),
    title: z.string().max(48).optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
  });
  for (const action of ['confirm', 'reject', 'edit', 'end', 'withdraw'] as const)
    app.post(`/candidates/:id/${action}`, async c => {
      const id = uuid.parse(c.req.param('id'));
      const { revision, title, date } = decision.parse(await c.req.json());
      const result = await authorized(db, c.get('session'), (tx, a) =>
        decide(tx, a, id, action, revision, engine.clock(), { title, date })
      );
      if (!result) throw new Denied(409);
      return c.json(result satisfies Decision);
    });
  // Rename, change aliases or merge a confirmed person (MOMO-US-110 AC7). Ending and withdrawing use the candidate
  // actions; deleting one person uses the deletion preview with key `people` and the person's id.
  app.post('/people', async c => {
    const { name, relation } = manualPerson.parse(await c.req.json());
    const result = await authorized(db, c.get('session'), (tx, a) => createManualPerson(tx, a, name, relation));
    if (!result) throw new Denied(409);
    return c.json(result, 201);
  });
  app.post('/people/:id', async c => {
    const id = uuid.parse(c.req.param('id'));
    const edit = personEdit.parse(await c.req.json());
    const result = await authorized(db, c.get('session'), async (tx, a) => {
      return (await editPerson(tx, a, id, edit)) ?? (await editManualPerson(tx, a, id, edit));
    });
    if (!result) throw new Denied(409);
    return c.json(result satisfies Decision);
  });
  // The user's own rewording of something they asked to have remembered (MOMO-US-115). Only the new words are used after.
  app.post('/notes/:id', async c => {
    const id = uuid.parse(c.req.param('id'));
    const { revision, text } = noteEdit.parse(await c.req.json());
    const result = await authorized(db, c.get('session'), (tx, a) =>
      rewordNote(tx, a, id, revision, text, engine.clock())
    );
    if (!result) throw new Denied(409);
    return c.json(result satisfies NoteSaved);
  });
  app.put('/memory', async c => {
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(await c.req.json());
    await authorized(db, c.get('session'), async (tx, a) => {
      await consent(tx, a, enabled);
      await resolveOnboarding(tx, a);
    });
    return c.body(null, 204);
  });
  app.post('/deletions/preview', async c => {
    const { key, extras, item } = deletionScope.parse(await c.req.json());
    const plan = await authorized(db, c.get('session'), (tx, a) => preview(tx, a, key, extras, item, engine.clock()));
    if (!plan) throw new Denied(404);
    return c.json(plan satisfies DeletionPlan);
  });
  app.post('/deletions', async c => {
    const { key, revision, extras, item, appleCode } = deletionRequest.parse(await c.req.json());
    let owner: string | undefined;
    const result = await authorized(db, c.get('session'), async (tx, a) => {
      if (key === 'all') owner = await appleSubject(tx, a.user_id);
      return erase(tx, a, key, revision, extras, item, engine.clock());
    }).catch((error: unknown) => {
      // A server-side SQL error aborts the transaction. A lost COMMIT acknowledgement is ambiguous.
      if (
        error instanceof Error &&
        error.cause instanceof Error &&
        'code' in error.cause &&
        /^(22|23|40)/.test(String(error.cause.code))
      )
        return null;
      throw error;
    });
    if (result === null) return c.json({ error: 'deletion_rolled_back' }, 503);
    if (!result) throw new Denied(409);
    if (key === 'all') deleteCookie(c, cookie, cookieScope);
    if (!owner) return c.json(result satisfies DeletionReceipt, 201);
    // The account is gone by now, whatever Apple answers. What could not be ended there the user can end themselves.
    const ended = !!appleCode && !!(await server?.apple?.end(appleCode, owner));
    return c.json({ ...result, apple: ended ? 'ended' : 'by_hand' } satisfies DeletionReceipt, 201);
  });
  app.post('/exports', async c => {
    const { id, expires } = await authorized(db, c.get('session'), (tx, a) => exportFile(tx, a, engine.clock()));
    return c.json({ id, expires: expires.toISOString() } satisfies ExportTicket, 202);
  });
  // Complaints, appeals and exit requests (MOMO-US-013 AC5). Filing returns a number and when an answer is due. The
  // text is stored for the account alone: it reaches no model, job or log, and a full deletion clears it.
  app.post('/complaints', async c => {
    const filing = complaintRequest.parse(await c.req.json());
    const receipt = await authorized(db, c.get('session'), (tx, a) =>
      fileComplaint(tx, a, { kind: filing.kind, category: filing.category, text: filing.text }, engine.clock())
    );
    if (!receipt) return c.json({ error: 'complaint_limit' }, 429);
    return c.json(receipt satisfies ComplaintReceipt, 201);
  });
  // A login is needed to report, but whose it was is not written down (MOMO-US-614).
  app.post('/crashes', async c => {
    const { frames, ...crash } = crashReport.parse(await c.req.json());
    await authorized(db, c.get('session'), async () => {});
    logger.warn('app_crash', { ...crash, place: frames.join(' < ') });
    return c.body(null, 204);
  });
  app.get('/complaints', async c =>
    c.json(
      (await authorized(
        db,
        c.get('session'),
        tx => listComplaints(tx, c.get('session').user),
        'share'
      )) satisfies ComplaintRecord[]
    )
  );
  // Feedback on one delivered reply (MOMO-US-012). It touches the feedback row and nothing else: it does not change
  // the reply, the turn, the screening or the account, queues no job and wakes no worker, so feedback on a safety
  // notice is an appeal with a number and can never alter how that turn was handled or add a normal reply.
  app.put('/replies/:reply/feedback', async c => {
    const reply = uuid.parse(c.req.param('reply'));
    const request = replyFeedbackRequest.parse(await c.req.json());
    const result = await authorized(db, c.get('session'), (tx, a) =>
      putFeedback(tx, a, reply, request, engine.clock())
    );
    if (result === 'missing') throw new Denied(404);
    if (result === 'invalid') return c.json({ error: 'invalid_request' }, 400);
    return c.json(result satisfies ReplyFeedback);
  });
  app.delete('/replies/:reply/feedback', async c => {
    const reply = uuid.parse(c.req.param('reply'));
    if (!(await authorized(db, c.get('session'), (tx, a) => withdrawFeedback(tx, a, reply)))) throw new Denied(404);
    return c.body(null, 204);
  });
  // The notice every account agrees to. Whoever has not seen the current one agrees before going on (MOMO-US-503).
  app.post('/notice', async c => {
    const { version } = noticeAgreement.parse(await c.req.json());
    if (version !== signupNoticeVersion) throw new Denied(409);
    await authorized(db, c.get('session'), (tx, a) => agreeToNotice(tx, a.user_id, version));
    return c.body(null, 204);
  });
  // Whom staff may call in a crisis (MOMO-US-404). It can be replaced and not taken away, as it was needed to sign up.
  app.get('/contact', async c => {
    const s = c.get('session');
    const contact = await authorized(db, s, tx => emergencyContact(tx, s.user), 'share');
    if (!contact) throw new Denied(404);
    return c.json(contact satisfies EmergencyContact);
  });
  app.put('/contact', async c => {
    const s = c.get('session');
    const { contact } = contactRequest.parse(await c.req.json());
    if (!(await authorized(db, s, tx => replaceContact(tx, s.user, contact)))) throw new Denied(404);
    return c.body(null, 204);
  });
  app.get('/exports/:id', async c => {
    const id = uuid.parse(c.req.param('id'));
    const file = await authorized(
      db,
      c.get('session'),
      async (tx, a) =>
        (
          await tx.execute<{ body: { turns: unknown[]; facts: unknown[] } | null }>(
            sql`select body from exports where id=${id} and data_version=${a.data_version} and expires_at>${engine.clock()} and revoked_at is null`
          )
        ).rows[0]
    );
    if (!file) throw new Denied(404);
    if (!file.body) return c.json({ status: 'pending' }, 202);
    c.header('Content-Disposition', 'attachment; filename="momo.json"');
    return c.json(file.body);
  });
  // Local accounts only. The failure budget is the login one, so a stolen login cannot guess the password here
  // without the owner's attempts running out too. Every other login of the account ends with the change.
  if (config.local)
    app.post('/password', async c => {
      const s = c.get('session');
      const name = s.user.replace(/^local:/, '');
      // Shared with the login form of the same source, and once more for the account: a stolen login could otherwise go
      // on guessing from one address after another.
      const keys = [`${source(c)} ${name}`, `password ${name}`];
      for (const key of keys) attempts.take(key);
      try {
        await changePassword(db, s, await c.req.json());
      } catch (error) {
        if (!(error instanceof Denied) || error.status !== 403) for (const key of keys) attempts.release(key);
        throw error;
      }
      for (const key of keys) attempts.clear(key);
      return c.body(null, 204);
    });
  // The recovery code, shown this once (MOMO-US-509). An account without one gets it for the asking, right after a login.
  // Afterwards it takes the password, and the code before stops working.
  if (config.local)
    app.post('/recovery-code', async c => {
      const s = c.get('session');
      const { password } = recoveryCodeRequest.parse(await c.req.json());
      const name = s.user.replace(/^local:/, '');
      const keys = password === undefined ? [] : [`${source(c)} ${name}`, `password ${name}`];
      for (const key of keys) attempts.take(key);
      try {
        const code = await giveRecoveryCode(db, s, password);
        for (const key of keys) attempts.clear(key);
        return c.json({ code } satisfies RecoveryCode, 201);
      } catch (error) {
        if (!(error instanceof Denied) || error.status !== 403) for (const key of keys) attempts.release(key);
        throw error;
      }
    });
  app.post('/logout', async c => {
    const s = c.get('session');
    if (s.refresh === undefined) deleteCookie(c, cookie, cookieScope);
    await authorized(db, s, tx => leave(tx, s), 'update', true);
    return c.body(null, 204);
  });
  // Everything that is logged in to this account (MOMO-US-601). Whatever is stopped finds out on its next request, and
  // an open stream or call on its next check.
  app.get('/sessions', async c => c.json((await listLogins(db, c.get('session'))) satisfies LoginRecord[]));
  app.put('/sessions/:id', async c => {
    const { name } = renameRequest.parse(await c.req.json());
    if (!(await renameLogin(db, c.get('session'), uuid.parse(c.req.param('id')), name))) throw new Denied(404);
    return c.body(null, 204);
  });
  app.delete('/sessions/:id', async c => {
    const s = c.get('session');
    const id = uuid.parse(c.req.param('id'));
    if (!(await authorized(db, s, tx => (id === s.id ? leave(tx, s) : stopLogin(tx, s.user, id)))))
      throw new Denied(404);
    if (id === s.id && s.refresh === undefined) deleteCookie(c, cookie, cookieScope);
    return c.body(null, 204);
  });
  // Xiaozhi devices (MOMO-US-621). One is unlinked by stopping its login.
  app.get('/devices', async c =>
    c.json((devices ? await devices.list(c.get('session')) : { devices: [] }) satisfies Devices)
  );
  if (devices) {
    app.post('/devices', async c =>
      c.json((await devices.bind(c.get('session'), deviceBinding.parse(await c.req.json()))) satisfies Created, 201)
    );
    app.put('/devices/:id', async c => {
      const id = uuid.parse(c.req.param('id'));
      await devices.change(c.get('session'), id, deviceSettings.parse(await c.req.json()));
      return c.body(null, 204);
    });
    // The round display over Bluetooth (MOMO-US-627).
    app.post('/devices/tickets', async c =>
      c.json(
        (await devices.ticket(c.get('session'), displayTicket.parse(await c.req.json()))) satisfies DisplayTicketMade,
        201
      )
    );
    app.post('/devices/:id/secret', async c => {
      const id = uuid.parse(c.req.param('id'));
      const connection = displayConnection.parse(await c.req.json());
      return c.json((await devices.secret(c.get('session'), id, connection)) satisfies DisplaySecret);
    });
  }
  app.get('/conversations', async c => {
    const s = c.get('session');
    return c.json(
      (await authorized(db, s, async (tx, a) => ({
        user: s.user,
        stopped: a.minor_at ? ('minor' as const) : await haltedBy(tx, a),
        ...(server ? { agreed: (await agreedNotice(tx, s.user)) === signupNoticeVersion } : {}),
        ...(config.local ? { signIn: await signInWays(tx, s.user) } : {}),
        contact: await emergencyContact(tx, s.user).then(found => found && (found.check ? 'check' : 'given')),
        ...(editableAgent ? { agent: await readAgent(tx, s.user) } : {}),
        onboarding: onboardingState(a),
        ...(engine.music ? { music: true as const } : {}),
        // Where it was started, under the name that login has now, or had last.
        conversations: (
          await tx.execute<ConversationRecord>(
            sql`select c.id,c.created_at,c.client,coalesce(l.name,c.client_name) as name from conversations c
              left join login_sessions l on l.id=c.login_id where c.revoked_at is null order by c.created_at desc`
          )
        ).rows.map(row => ({ ...row, created_at: iso(row.created_at) }))
      }))) satisfies Conversations
    );
  });
  app.post('/conversations', async c => {
    const s = c.get('session');
    const id = crypto.randomUUID();
    await authorized(db, s, tx => startConversation(tx, s, id));
    return c.json({ id } satisfies Created, 201);
  });
  app.post('/conversations/:id/turns', async c => {
    const s = c.get('session');
    const id = uuid.parse(c.req.param('id'));
    // All of it is here before it takes a place, so one that is stuck on a bad line keeps none.
    const { client_message_id, input, externalModel, player, mood, opening } = message.parse(await c.req.json());
    const { urgent, ...result } = await checks[classify(input) === 'crisis' ? 'urgent' : 'ordinary'](s.user, () =>
      submitTurn(engine, s, id, client_message_id, input, {
        externalModel: config.local ? externalModel : undefined,
        unknownModel: !config.local && externalModel !== undefined,
        player: player && `${s.id}/${player}`,
        mood,
        opening
      })
    );
    if (result.state === 'queued' || result.state === 'processing') wake(s.user, urgent);
    return c.json(result satisfies TurnAccepted, 202);
  });
  // The music of one page (MOMO-US-702). It reads this after an answer and when a button was pressed, and makes the sound
  // itself. A device gets its sound in the call instead.
  const { music } = engine;
  if (music) {
    app.on(['GET', 'POST'], '/players/:player', async c => {
      const s = c.get('session');
      const action = c.req.method === 'POST' ? playerAction.parse(await c.req.json()) : undefined;
      const key = `${s.id}/${uuid.parse(c.req.param('player'))}`;
      await authorized(db, s, async () => {}, 'share');
      return c.json(
        (await (action ? music.press(key, s.user, action) : music.view(key, s.user))) satisfies PlayerState
      );
    });
    app.get('/songs/:song/sound', async c => {
      const s = c.get('session');
      await authorized(db, s, async () => {}, 'share');
      const sound = await music.library.sound(s.user, c.req.param('song'));
      if (!sound) throw new Denied(404);
      if (c.req.query('as') !== 'wav') return c.body(Uint8Array.from(sound.file), 200, { 'Content-Type': 'audio/ogg' });
      const { size, body } = wavOf(sound.packets);
      return c.body(body, 200, { 'Content-Type': 'audio/wav', 'Content-Length': String(size) });
    });
  }
  app.get('/conversations/:id/turns', async c => {
    const id = uuid.parse(c.req.param('id'));
    const at = historyQuery.parse(c.req.query());
    return c.json(
      await authorized(
        db,
        c.get('session'),
        async (tx, a) =>
          ({
            ...(await read(tx, id, at, a)),
            dataVersion: a.data_version
          }) satisfies History,
        'share'
      )
    );
  });
  app.get('/conversations/:id/events', c => follow(engine, c, c.get('session'), uuid.parse(c.req.param('id'))));
  // For a client that shows no conversation, such as the list on a phone.
  app.get('/events', c => follow(engine, c, c.get('session')));
  // A new paid attempt is explicit. A charged, unsettled or deleted request cannot be replayed here.
  app.post('/conversations/:id/turns/:client/resume', async c => {
    const s = c.get('session');
    const id = uuid.parse(c.req.param('id'));
    const client = uuid.parse(c.req.param('client'));
    await authorized(db, s, async (tx, a) => {
      await conversation(tx, id);
      const changed = await tx.execute(sql`update turns t set state='queued' where t.conversation_id=${id}
        and t.user_id=${a.user_id} and t.client_message_id=${client} and t.state='paused' and t.kind='normal' and t.removed_at is null
        and t.data_version=${a.data_version} and t.memory_version=${a.memory_version}
        and exists(select 1 from call_attempts x where x.operation=t.id::text||'/generation' and x.outcome='unknown')
        and not exists(select 1 from call_attempts x where x.operation=t.id::text||'/generation' and x.outcome in ('started','unknown')
          and (x.receipt is null or x.amount is distinct from 0))`);
      if (!changed.rowCount) throw new Denied(409);
      await tx.execute(sql`update conversations set revision=revision+1 where id=${id} and user_id=${a.user_id}`);
    });
    wake(s.user);
    return c.body(null, 204);
  });
  app.delete('/conversations/:id/turns/:client', async c => {
    const s = c.get('session');
    const id = uuid.parse(c.req.param('id'));
    const client = uuid.parse(c.req.param('client'));
    await authorized(db, s, async (tx, a) => {
      await conversation(tx, id);
      if (!(await cancelTurns(tx, a.user_id, id, client))) throw new Denied(409);
    });
    wake(s.user);
    return c.body(null, 204);
  });
  app.delete('/conversations/:id', async c => {
    const id = uuid.parse(c.req.param('id'));
    await authorized(db, c.get('session'), async (tx, a) => {
      const user = a.user_id;
      await conversation(tx, id);
      // Every memory item from this conversation, every fact one of its messages corrected, and whatever people
      // and traits rest on its messages.
      await removeConversationMemory(tx, user, id);
      await tx.execute(
        sql`update outbox set state='cancelled',lease_until=null where user_id=${user} and operation in ('memory','reflect') and reference in(select id from turns where user_id=${user} and conversation_id=${id}) and state<>'done'`
      );
      await tx.execute(sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${user}`);
      await tx.execute(
        sql`update conversations set revoked_at=clock_timestamp(),login_id=null,client=null,client_name=null where id=${id} and user_id=${user}`
      );
      await tx.execute(
        sql`update turns set state='removed',input=null,reply=null,removed_at=clock_timestamp(),lease_until=null where user_id=${user} and conversation_id=${id}`
      );
    });
    return c.body(null, 204);
  });
  return app;
}
