import {
  asUser,
  buildContext,
  queueFacts,
  finishAttempt,
  reserve,
  syntheticBudget,
  sql,
  type Budget,
  type Database,
  type Purpose,
  type Transaction
} from '@aiao/ember-database';
import {
  Refused,
  Indeterminate,
  syntheticProvider,
  budgetReply,
  emotion,
  safeReply,
  support,
  version,
  type Kind,
  type Provider,
  type Vad
} from './policy.js';
import { claim, Denied, Stale, validClaim, type Turn, type Relation } from './store.js';

export { syntheticBudget } from '@aiao/ember-database';
export interface Engine {
  db: Database;
  admit: (user: string) => boolean;
  synthesize?: import('./speech.js').Synthesize;
  channels: { greeting: boolean; speech: boolean };
  provider: Provider;
  standby?: URL;
  clock: () => Date;
  budget: Budget;
  leaseMs: number;
  timeoutMs: number;
  beforeDispatch?: (purpose: Purpose) => Promise<void>;
}
export function createEngine(db: Database, provider: Provider, admit: Engine['admit']): Engine {
  return {
    db,
    admit,
    provider,
    channels: { greeting: false, speech: false },
    clock: () => new Date(),
    budget: syntheticBudget,
    leaseMs: 15000,
    timeoutMs: 3500
  };
}
// Re-evaluate server-owned scope at each boundary. An old session or a valid lease is not a grant.
export function requireAdmission(engine: Engine, user: string) {
  if (engine.admit(user) !== true) throw new Denied(401);
}
class Changed extends Error {}
class BudgetLimit extends Error {}
class Unknown extends Error {}

async function checked<T>(engine: Engine, turn: Turn, fn: (tx: Transaction) => Promise<T>) {
  return asUser(engine.db, turn.user_id, async tx => {
    await validClaim(tx, turn);
    requireAdmission(engine, turn.user_id);
    return fn(tx);
  });
}

async function invoke<T>(
  engine: Engine,
  turn: Turn,
  purpose: Purpose,
  action: (id: string, signal: AbortSignal) => Promise<T>,
  route = 'primary'
) {
  await engine.beforeDispatch?.(purpose);
  const attempt = await checked(engine, turn, tx =>
    reserve(
      tx,
      turn.user_id,
      `${turn.id}/${purpose}`,
      purpose,
      `${version.model}/${route}`,
      1,
      engine.budget,
      engine.clock()
    )
  );
  if (attempt === 'exhausted') throw new BudgetLimit();
  if (attempt === 'unresolved') throw new Unknown();
  const revoked = new AbortController();
  const signal = AbortSignal.any([revoked.signal, AbortSignal.timeout(engine.timeoutMs)]);
  let rechecking = false;
  const watchdog = setInterval(async () => {
    if (rechecking || signal.aborted) return;
    rechecking = true;
    try {
      await checked(engine, turn, async () => true);
    } catch {
      revoked.abort();
    } finally {
      rechecking = false;
    }
  }, 100);
  let output: T;
  let started = false;
  try {
    // Opening a request and authorizing it share the same account lock. Never hold it while awaiting a provider.
    const { result } = await checked(engine, turn, async () => {
      started = true;
      const result = Promise.race([
        action(attempt.id, signal),
        new Promise<never>((_, reject) => {
          if (signal.aborted) reject(signal.reason);
          else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        })
      ]).then(
        value => ({ value }),
        (error: unknown) => ({ error })
      );
      return { result };
    });
    const reply = await result;
    if ('error' in reply) throw reply.error;
    output = reply.value;
  } catch (error) {
    const unknown = signal.aborted || error instanceof Indeterminate;
    await finishAttempt(engine.db, attempt, !started ? 'cancelled' : unknown ? 'unknown' : 'failed');
    if (revoked.signal.aborted) throw new Stale();
    if (error instanceof Stale || error instanceof Denied) throw error;
    if (error instanceof Refused) throw error;
    if (unknown && purpose === 'generation') throw new Unknown();
    throw new Error('provider failed', { cause: error });
  } finally {
    clearInterval(watchdog);
  }
  await finishAttempt(engine.db, attempt, 'success');
  return output;
}

async function routed<T>(
  engine: Engine,
  t: Turn,
  purpose: 'generation' | 'review',
  operation: (provider: Provider, id: string, signal: AbortSignal) => Promise<T>
) {
  for (const route of ['primary', 'retry', 'standby']) {
    if (route === 'standby' && !engine.standby) break;
    const provider = route === 'standby' ? syntheticProvider(engine.standby!) : engine.provider;
    try {
      return await invoke(engine, t, purpose, (id, signal) => operation(provider, id, signal), route);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
    }
  }
  throw new Refused();
}

type Candidate = {
  memory?: Awaited<ReturnType<typeof buildContext>>;
  kind: Kind;
  text: string;
  update?: { version: number; vad: Vad; at: Date };
};
async function prepare(engine: Engine, t: Turn): Promise<Candidate> {
  if (t.kind === 'safe') return { kind: 'safe', text: safeReply };
  if (t.kind === 'crisis') {
    const region = await checked(engine, t, async tx => {
      const [row] = (await tx.execute<{ region: string }>(sql`select region from safety_cases where turn_id=${t.id}`))
        .rows;
      return row!.region;
    });
    return { kind: 'crisis', text: support(region) };
  }
  const at = engine.clock();
  const { relation, memory } = await checked(engine, t, async tx => {
    const [row] = (
      await tx.execute<Relation>(sql`select version,vad,updated_at from relations where user_id=${t.user_id}`)
    ).rows;
    if (!row) throw new Stale();
    const [settings] = (
      await tx.execute<{ memory: boolean }>(sql`select memory from accounts where user_id=${t.user_id}`)
    ).rows;
    return { relation: row, memory: await buildContext(tx, t, !!settings?.memory, at) };
  });
  const { vad, tone } = emotion(t.input, relation.vad, at.getTime() - new Date(relation.updated_at).getTime());
  try {
    const draft = await routed(engine, t, 'generation', (provider, id, signal) =>
      provider.generate({ persona: version.persona, tone, input: t.input, context: memory.context }, id, signal)
    );
    if (
      draft.trim() &&
      draft.length <= 4000 &&
      (await routed(engine, t, 'review', (provider, id, signal) => provider.review(draft, id, signal)))
    ) {
      return { memory, kind: 'normal', text: draft, update: { version: relation.version, vad, at } };
    }
  } catch (error) {
    if (error instanceof BudgetLimit) return { kind: 'safe', text: budgetReply };
    if (error instanceof Stale || error instanceof Denied || error instanceof Unknown) throw error;
  }
  return { kind: 'safe', text: safeReply };
}

async function commit(engine: Engine, t: Turn, candidate: Candidate) {
  await checked(engine, t, async tx => {
    const u = candidate.update;
    if (u) {
      const updated =
        await tx.execute(sql`update relations set version=version+1, updated_at=${u.at},vad=${JSON.stringify(u.vad)}::jsonb,rules=${version.rules}
        where user_id=${t.user_id} and version=${u.version}`);
      if (!updated.rowCount) throw new Changed();
      if (candidate.memory) await queueFacts(tx, t, candidate.memory.proposals, u.at);
      await tx.execute(
        sql`insert into emotion_changes(user_id,turn_id,version,rules) values (${t.user_id},${t.id},${u.version + 1},${version.rules})`
      );
    }
    const [c] = (
      await tx.execute<{ cursor: number }>(
        sql`update conversations set cursor=cursor+1,revision=revision+1 where id=${t.conversation_id} and revoked_at is null returning cursor`
      )
    ).rows;
    if (!c) throw new Stale();
    const changed =
      await tx.execute(sql`update turns set state='committed',used_keys=${`{${candidate.memory?.keys.join(',') ?? ''}}`}::text[],kind=${candidate.kind}, reply=${candidate.text},reply_id=gen_random_uuid(),
      cursor=${c.cursor}, committed_at=clock_timestamp(),lease_until=null,persona=${version.persona},policy=${version.safety}
      where id=${t.id} and state='processing' and claim_no=${t.claim_no} and lease_until>clock_timestamp()`);
    if (!changed.rowCount) throw new Stale();
  });
}

async function escalate(engine: Engine, t: Turn) {
  const signal = AbortSignal.timeout(engine.timeoutMs);
  const status = await Promise.race([
    Promise.resolve().then(() => {
      requireAdmission(engine, t.user_id);
      return engine.provider.escalate(t.id, signal);
    }),
    new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  ]).then(
    () => 'received',
    () => 'needs_review'
  );
  await asUser(engine.db, t.user_id, tx =>
    tx.execute(sql`update safety_cases set status=${status} where turn_id=${t.id} and status='pending'`)
  );
}

export async function executeTurn(engine: Engine, t: Turn) {
  if (t.kind === 'crisis') void escalate(engine, t).catch(() => console.warn('escalation pending'));
  for (;;) {
    try {
      const candidate = await prepare(engine, t);
      await commit(engine, t, candidate);
      return;
    } catch (error) {
      if (error instanceof Changed) continue;
      if (error instanceof Stale || error instanceof Denied) return;
      if (error instanceof Unknown) {
        await checked(engine, t, async tx => {
          await tx.execute(sql`update turns set state='paused',lease_until=null where id=${t.id}`);
          await tx.execute(sql`update conversations set revision=revision+1 where id=${t.conversation_id}`);
        });
        return;
      }
      throw error;
    }
  }
}

// Multiple API instances may wake at once. The database grants each lease, including after restart.
export function startRunner(engine: Engine, users: string[]) {
  const tasks = new Set<Promise<void>>();
  let stopped = false;
  function wake(user: string) {
    if (stopped || tasks.size >= 24) return;
    const task = (async () => {
      for (;;) {
        if (stopped) return;
        requireAdmission(engine, user);
        const turn = await claim(engine.db, user, engine.leaseMs);
        if (!turn) return;
        await executeTurn(engine, turn);
      }
    })().catch(error => {
      if (!(error instanceof Denied)) console.warn('turn interrupted, awaiting recovery');
    });
    tasks.add(task);
    void task.finally(() => tasks.delete(task));
  }
  // Keep scanning from the first unvisited account if a polling cycle fills all slots.
  let next = 0;
  const interval = setInterval(() => {
    for (let i = 0; i < users.length && tasks.size < 24; i++) {
      wake(users[next]!);
      next = (next + 1) % users.length;
    }
  }, 1000);
  return {
    wake,
    async stop() {
      stopped = true;
      clearInterval(interval);
      await Promise.all(tasks);
    }
  };
}
