import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { streamSSE } from 'hono/streaming';
import { sign, verify } from 'hono/jwt';
import { z } from 'zod';
import {
  sql,
  asUser,
  consent,
  preview,
  erase,
  deletionProgress,
  exportFile,
  memoryList,
  candidateList,
  decide,
  editPerson,
  createManualPerson,
  editManualPerson,
  aboutMe,
  removeConversationMemory,
  isLocalUser
} from '@meetmomo/momo-database';
import {
  deletionRequest,
  deletionScope,
  loginRequest as login,
  memoryFeatures,
  manualPerson,
  messageRequest as message,
  personEdit,
  uuid,
  type AgentProfile,
  type Channels,
  type Conversations,
  type Created,
  type Decision,
  type DeletionPlan,
  type DeletionReceipt,
  type DeletionStatus,
  type ExportTicket,
  type History,
  type MemoryStatus,
  type ModelResponse,
  type TurnAccepted
} from '@meetmomo/momo-contract';
import { ticket, speechConsent, streamAudio } from './speech.js';
import { speakerEmbedding, transcribe } from './local-voice.js';
import { inbox, greetingConsent } from './greetings.js';
import { localLogin } from './local-account.js';
import { agentInput, readAgent, saveAgent } from './agent.js';
import { authorized, conversation, Denied, openSession, read, register, type Session } from './store.js';
import { requireAdmission, screenInput, type Engine } from './engine.js';
import { loginLimiter } from './login-limit.js';
import { errorCode, logger } from '@meetmomo/momo-probe/log';

const claims = { iss: 'momo-local', aud: 'momo-api' };

export type LoginConfig = { key: string } & (
  | { local: true; warmup?: () => Promise<void> }
  | { local?: false; users: Map<string, { password: string; region: string }>; editableAgent?: boolean }
);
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
    return { user: payload.sub, id: uuid.parse(payload.jti) };
  } catch {
    throw new Denied(401);
  }
}

export function chatRoutes(engine: Engine, config: LoginConfig, wake: (user: string) => void) {
  const db = engine.db;
  engine.developerDiagnostics = config.local === true;
  const cookie = config.local ? 'momo_local_session' : 'momo_session';
  const path = config.local ? '/api/local' : '/api/chat';
  const editableAgent = config.local || config.editableAgent === true;
  const app = new Hono<{ Variables: { session: Session } }>();
  const attempts = loginLimiter(() => engine.clock().getTime());
  app.onError((error, c) => {
    if (error instanceof Denied) return c.json({ error: 'unavailable' }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: 'invalid_request' }, 400);
    // The client only sees a generic 503. Keep the error class and PostgreSQL or Node code (never the message)
    // so a database timeout can be told from a closed channel or a logic fault. Voice routes log nothing (306).
    if (!/\/(transcribe|speaker-embedding|audio\/)/.test(c.req.path))
      logger.warn('request_failed', {
        method: c.req.method,
        path: c.req.path,
        error: errorCode(error),
        cause: error instanceof Error && error.cause ? errorCode(error.cause) : null
      });
    return c.json({ error: 'unavailable' }, 503);
  });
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
  if (config.local && modelStatus)
    app.get('/model', async c => {
      const [local, external] = await Promise.all([modelStatus(), engine.openai?.modelStatus?.()]);
      if (local.state !== 'ready') {
        if (external) return c.json({ ...external, options: [external] } satisfies ModelResponse);
        return c.json({ provider: 'openai', state: 'unconfigured', model: null, options: [] } satisfies ModelResponse);
      }
      const option = config.warmup ? { ...local, warmup: true as const } : local;
      const selected = engine.preferOpenai && external ? external : option;
      return c.json({ ...selected, options: external ? [option, external] : [option] } satisfies ModelResponse);
    });
  app.post('/login', async c => {
    const body: unknown = await c.req.json();
    // Count by the name the client typed, so guesses against one account share a budget.
    const name =
      typeof (body as { user?: unknown } | null)?.user === 'string'
        ? (body as { user: string }).user.trim().toLowerCase().slice(0, 64)
        : '';
    attempts.check(name);
    let user: string;
    let timezone: string | undefined;
    let region = 'unknown';
    try {
      if (config.local) {
        ({ user, timezone } = await localLogin(db, body));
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
      if (error instanceof Denied) attempts.fail(name);
      throw error;
    }
    attempts.clear(name);
    requireAdmission(engine, user);
    const id = crypto.randomUUID();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await openSession(db, user, id, new Date(exp * 1000), region, timezone);
    const token = await sign({ ...claims, sub: user, jti: id, exp }, config.key, 'HS256');
    requireAdmission(engine, user);
    setCookie(c, cookie, token, { httpOnly: true, sameSite: 'Strict', path, maxAge: 3600 });
    if (config.local) wake(user);
    return c.json({ user });
  });
  // A one-time receipt can check cleanup progress after full deletion, without restoring account access.
  app.post('/deletions/:id/status', async c => {
    const { user, proof } = z.strictObject({ user: z.string().max(64), proof: uuid }).parse(await c.req.json());
    const id = uuid.parse(c.req.param('id'));
    if (config.local ? !isLocalUser(user) : !config.users.has(user)) throw new Denied(404);
    const progress = await asUser(db, user, tx => deletionProgress(tx, id, proof));
    if (!progress) throw new Denied(404);
    return c.json(progress satisfies DeletionStatus);
  });
  app.use('*', async (c, next) => {
    const session = await authenticate(getCookie(c, cookie), config);
    requireAdmission(engine, session.user);
    c.set('session', session);
    await next();
    requireAdmission(engine, session.user);
  });
  if (config.local && config.warmup) {
    const warmup = config.warmup;
    app.post('/model/warmup', async c => {
      // No user content or client-selected model. A warm-up is never a prerequisite for sending.
      await authorized(db, c.get('session'), async () => {}, 'share');
      void warmup().catch(() => {});
      return c.body(null, 204);
    });
  }
  if (config.local || engine.transcribe) {
    app.post('/transcribe', c => transcribe(engine, c.get('session'), c.req.raw));
  }
  if (engine.transcribe && engine.speakerModel && engine.speakerEmbedding) {
    app.post('/speaker-embedding', c => speakerEmbedding(engine, c.get('session'), c.req.raw));
  }
  if (editableAgent) {
    app.put('/agent', async c => {
      const session = c.get('session');
      const profile = agentInput.parse(await c.req.json());
      return c.json((await authorized(db, session, tx => saveAgent(tx, session.user, profile))) satisfies AgentProfile);
    });
  }
  app.put('/speech', async c => {
    if (!engine.channels.speech) throw new Denied(404);
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(await c.req.json());
    await authorized(db, c.get('session'), (tx, a) => speechConsent(tx, a, enabled));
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
  app.get('/channels', async c =>
    c.json(
      (await authorized(db, c.get('session'), async (tx, a) => ({
        user: a.user_id,
        available: {
          ...engine.channels,
          ...(config.local || engine.transcribe ? { input: !!engine.transcribe } : {}),
          ...(engine.localSpeech ? { localSpeech: true } : {}),
          ...(engine.transcribe && engine.speakerEmbedding && engine.speakerModel
            ? { speaker: engine.speakerModel }
            : {})
        },
        greeting: a.greeting && engine.channels.greeting,
        speech: a.speech && engine.channels.speech,
        paused: !!a.paused_at,
        timezone: a.timezone,
        inbox: engine.channels.greeting ? await inbox(tx) : []
      }))) satisfies Channels
    )
  );
  app.put('/greeting', async c => {
    if (!engine.channels.greeting) throw new Denied(404);
    const { enabled, timezone } = z
      .strictObject({ enabled: z.boolean(), timezone: z.string().max(80).nullable() })
      .parse(await c.req.json());
    await authorized(db, c.get('session'), (tx, a) => greetingConsent(tx, a, enabled, timezone, engine.clock()));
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
  app.get('/memory', async c =>
    c.json(
      (await authorized(db, c.get('session'), async (tx, a) => ({
        enabled: a.memory,
        version: a.data_version,
        reflection: a.reflection,
        events: a.events,
        people: a.people,
        traits: a.traits,
        timezone: a.timezone,
        facts: await memoryList(tx, engine.clock()),
        candidates: await candidateList(tx, a, engine.clock()),
        about: await aboutMe(tx, engine.clock())
      }))) satisfies MemoryStatus
    )
  );
  // Every switch needs long-term memory. Turning one off stops new proposals and drops undecided ones, including
  // evidence a trait was still collecting. What the user already confirmed applies until they withdraw it.
  app.put('/memory/features', async c => {
    const body = memoryFeatures.parse(await c.req.json());
    await authorized(db, c.get('session'), async (tx, a) => {
      if (!a.memory && (body.reflection || body.events || body.people || body.traits)) throw new Denied(409);
      for (const [feature, kind] of [
        ['reflection', 'habit'],
        ['events', 'event'],
        ['people', 'person'],
        ['traits', 'trait']
      ] as const) {
        if (body[feature] === undefined || body[feature] === a[feature]) continue;
        await tx.execute(sql`update accounts set ${sql.raw(feature)}=${body[feature]} where user_id=${a.user_id}`);
        if (!body[feature])
          await tx.execute(
            sql`update memory_items set state='blocked',proposal=null where user_id=${a.user_id} and kind=${kind} and state in ('proposed','collecting')`
          );
      }
      const [after] = (
        await tx.execute<{ reflection: boolean; events: boolean; people: boolean; traits: boolean }>(
          sql`select reflection,events,people,traits from accounts where user_id=${a.user_id}`
        )
      ).rows;
      if (!after!.reflection && !after!.events && !after!.people && !after!.traits)
        await tx.execute(
          sql`update outbox set state='cancelled',lease_until=null where user_id=${a.user_id} and operation='reflect' and state in ('queued','processing','failed')`
        );
    });
    return c.body(null, 204);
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
  app.put('/memory', async c => {
    const { enabled } = z.strictObject({ enabled: z.boolean() }).parse(await c.req.json());
    await authorized(db, c.get('session'), (tx, a) => consent(tx, a, enabled));
    return c.body(null, 204);
  });
  app.post('/deletions/preview', async c => {
    const { key, extras, item } = deletionScope.parse(await c.req.json());
    const plan = await authorized(db, c.get('session'), (tx, a) => preview(tx, a, key, extras, item));
    if (!plan) throw new Denied(404);
    return c.json(plan satisfies DeletionPlan);
  });
  app.post('/deletions', async c => {
    const { key, revision, extras, item } = deletionRequest.parse(await c.req.json());
    const result = await authorized(db, c.get('session'), (tx, a) => erase(tx, a, key, revision, extras, item)).catch(
      (error: unknown) => {
        // A server-side SQL error aborts the transaction. A lost COMMIT acknowledgement is ambiguous.
        if (
          error instanceof Error &&
          error.cause instanceof Error &&
          'code' in error.cause &&
          /^(22|23|40)/.test(String(error.cause.code))
        )
          return null;
        throw error;
      }
    );
    if (result === null) return c.json({ error: 'deletion_rolled_back' }, 503);
    if (!result) throw new Denied(409);
    if (key === 'all') deleteCookie(c, cookie, { path });
    return c.json(result satisfies DeletionReceipt, 201);
  });
  app.post('/exports', async c => {
    const { id, expires } = await authorized(db, c.get('session'), (tx, a) => exportFile(tx, a, engine.clock()));
    return c.json({ id, expires: expires.toISOString() } satisfies ExportTicket, 202);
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
  app.post('/logout', async c => {
    const s = c.get('session');
    deleteCookie(c, cookie, { path });
    await authorized(db, s, tx => tx.execute(sql`delete from login_sessions where id=${s.id}`));
    return c.body(null, 204);
  });
  app.get('/conversations', async c => {
    const s = c.get('session');
    return c.json(
      (await authorized(db, s, async tx => ({
        user: s.user,
        ...(editableAgent ? { agent: await readAgent(tx, s.user) } : {}),
        conversations: (
          await tx.execute<{ id: string; created_at: string }>(
            sql`select id,created_at from conversations where revoked_at is null order by created_at desc`
          )
        ).rows
      }))) satisfies Conversations
    );
  });
  app.post('/conversations', async c => {
    const s = c.get('session');
    const id = crypto.randomUUID();
    await authorized(db, s, tx => tx.execute(sql`insert into conversations(id,user_id) values (${id},${s.user})`));
    return c.json({ id } satisfies Created, 201);
  });
  app.post('/conversations/:id/turns', async c => {
    const s = c.get('session');
    const id = uuid.parse(c.req.param('id'));
    const body = message.parse(await c.req.json());
    // Omitted model always means the existing local or synthetic path, even after a default change.
    const external = config.local && body.externalModel ? engine.openai?.external : undefined;
    if (body.externalModel !== external?.model) throw new Denied(409);
    // Capture the speaker's calendar before screening. A retry keeps the original message and calendar.
    const messageAt = engine.clock();
    const { registered, zone, speechVersion } = await authorized(db, s, async (tx, a) => {
      await conversation(tx, id);
      const registered = (
        await tx.execute(
          sql`select 1 from turns where conversation_id=${id} and client_message_id=${body.client_message_id}`
        )
      ).rowCount;
      return {
        registered,
        zone: a.memory ? a.timezone : null,
        speechVersion: engine.localSpeech && a.speech ? a.speech_version : undefined
      };
    });
    requireAdmission(engine, s.user);
    // The receiver chosen for this turn also checks it, so a local outage does not block the external path.
    const receiver = external && engine.openai ? engine.openai : engine.provider;
    const screenStarted = performance.now();
    const screening = registered
      ? undefined
      : await screenInput(engine, s, receiver, id, body.client_message_id, body.input);
    const screenMs = screening ? performance.now() - screenStarted : undefined;
    const result = await authorized(db, s, (tx, a) => {
      requireAdmission(engine, s.user);
      return register(
        tx,
        a,
        id,
        body.client_message_id,
        body.input,
        screening,
        engine.clock(),
        external?.target,
        screenMs,
        { messageAt, zone },
        speechVersion
      );
    });
    if (result.state === 'queued' || result.state === 'processing') wake(s.user);
    return c.json(result satisfies TurnAccepted, 202);
  });
  app.get('/conversations/:id/turns', async c => {
    const id = uuid.parse(c.req.param('id'));
    const after = z.coerce
      .number()
      .int()
      .min(0)
      .max(2147483647)
      .parse(c.req.query('after') ?? 0);
    return c.json(
      await authorized(
        db,
        c.get('session'),
        async (tx, a) =>
          ({
            ...(await read(tx, id, after)),
            dataVersion: a.data_version
          }) satisfies History,
        'share'
      )
    );
  });
  app.get('/conversations/:id/events', async c => {
    const s = c.get('session');
    const id = uuid.parse(c.req.param('id'));
    // Read-only and repeated every 400 ms: a shared lock keeps it from queueing behind the account's other work.
    const status = () => authorized(db, s, tx => conversation(tx, id), 'share');
    const { id: conversationId } = await status();
    const response = streamSSE(c, async stream => {
      let revision = -1;
      // Subscribe before reading so a commit during status() or writeSSE() also interrupts the wait.
      const key = `${s.user}/${conversationId}`;
      const listeners = engine.commitListeners;
      let change = config.local || engine.localSpeech ? Promise.withResolvers<void>() : undefined;
      const signal = () => change?.resolve();
      const unsubscribe = () => {
        const group = listeners.get(key);
        if (group?.delete(signal) && !group.size) listeners.delete(key);
        signal();
      };
      if (change) {
        const group = listeners.get(key) ?? new Set<() => void>();
        group.add(signal);
        listeners.set(key, group);
        stream.onAbort(unsubscribe);
      }
      try {
        while (!stream.aborted && !stream.closed) {
          const current = await status();
          requireAdmission(engine, s.user);
          if (current.revision !== revision) {
            revision = current.revision;
            await stream.writeSSE({ event: 'change', data: JSON.stringify({ revision }) });
          }
          if (change) {
            const timer = setTimeout(signal, 400);
            await change.promise;
            clearTimeout(timer);
            change = Promise.withResolvers<void>();
          } else await stream.sleep(400);
        }
      } catch {
        if (!stream.aborted) await stream.writeSSE({ event: 'unavailable', data: '{}' });
      } finally {
        if (change) unsubscribe();
      }
    });
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  });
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
      const changed = await tx.execute(
        sql`update turns set state='cancelled',lease_until=null where user_id=${a.user_id} and conversation_id=${id} and client_message_id=${client} and state in ('queued','processing','paused')`
      );
      if (!changed.rowCount) throw new Denied(409);
      await tx.execute(sql`update conversations set revision=revision+1 where id=${id} and user_id=${a.user_id}`);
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
      await tx.execute(sql`update conversations set revoked_at=clock_timestamp() where id=${id} and user_id=${user}`);
      await tx.execute(
        sql`update turns set state='removed',input=null,reply=null,removed_at=clock_timestamp(),lease_until=null where user_id=${user} and conversation_id=${id}`
      );
    });
    return c.body(null, 204);
  });
  return app;
}
