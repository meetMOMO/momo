import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { buildExport, isLocalUser } from './privacy.js';
import { guardedJob, finishJob, verifyCleanup, confirmFacts, type Job } from './outbox.js';
import { reserve, finishAttempt, syntheticBudget } from './budget.js';
import { reflect } from './candidates.js';

type Clause = { fact_key: string; value: string };
export interface MemoryReceiver {
  extract: (clauses: Clause[], attempt: string, signal: AbortSignal) => Promise<unknown>;
  beforeDispatch?: () => Promise<void>;
  admit?: (user: string) => boolean;
}
export const localExtractor: MemoryReceiver = {
  async extract(clauses, attempt, signal) {
    const res = await fetch('http://mock:3000/chat/extract', {
      method: 'POST',
      body: JSON.stringify({ clauses, attempt }),
      headers: { 'Content-Type': 'application/json' },
      signal,
      redirect: 'error'
    });
    if (!res.ok) throw new Error('extraction failed');
    return res.json();
  }
};
async function extraction(db: Database, job: Job, at: Date, receiver: MemoryReceiver) {
  const admitted = () => receiver.admit === undefined || receiver.admit(job.user_id) === true;
  if (!admitted()) return false;
  const clauses = await guardedJob(
    db,
    job,
    async tx =>
      (
        await tx.execute<Clause>(
          sql`select key as fact_key,value from memory_items where kind='fact' and turn_id=${job.reference} and state='pending' and valid_from+interval '24 hours'>=${at} order by key`
        )
      ).rows
  );
  if (!clauses) return false;
  if (clauses.length) {
    await receiver.beforeDispatch?.();
    if (!admitted()) return false;
    const attempt = await guardedJob(db, job, tx =>
      reserve(tx, job.user_id, `${job.reference}/memory`, 'memory', 'extract-1', 1, syntheticBudget, at)
    );
    if (!attempt) return false;
    if (typeof attempt === 'string') throw new Error('extraction paused');
    const signal = AbortSignal.timeout(2500);
    let result: unknown;
    try {
      // Recheck after durable reservation. Start I/O while locked, await the response after commit.
      const dispatch = await guardedJob(
        db,
        job,
        async () =>
          admitted() && {
            reply: receiver.extract(clauses, attempt.id, signal).then(
              data => ({ data }),
              () => null
            )
          }
      );
      if (!dispatch) {
        await finishAttempt(db, attempt, 'cancelled');
        return false;
      }
      const response = await dispatch.reply;
      if (!response) throw new Error('extraction unavailable');
      result = response.data;
    } catch {
      await finishAttempt(db, attempt, signal.aborted ? 'unknown' : 'failed');
      throw new Error('extraction failed');
    }
    await finishAttempt(db, attempt, 'success');
    // Models cannot invent keys, overwrite a value or turn rejected text into an instruction.
    if (
      !Array.isArray(result) ||
      result.length !== clauses.length ||
      clauses.some((c, i) => result[i]?.fact_key !== c.fact_key || result[i]?.value !== c.value)
    )
      throw new Error('invalid candidate');
  }
  return finishJob(db, job, tx => {
    if (!admitted()) throw new Error('extraction no longer admitted');
    return confirmFacts(tx, job, at);
  });
}
export async function processJob(
  db: Database,
  job: Job,
  at: Date,
  cleanup: (id: string) => Promise<string>,
  receiver = localExtractor
) {
  if (job.operation === 'backup') throw new Error('backup evidence required');
  // Deterministic, versioned rules with no external receiver. A proposal waits for the user's decision.
  if (job.operation === 'reflect')
    return finishJob(db, job, async tx => {
      if (receiver.admit && !receiver.admit(job.user_id)) throw new Error('reflection no longer admitted');
      await reflect(tx, job, at);
    });
  // The local model receives no durable copy. Confirm only the allow-listed clauses already
  // parsed from the user's input, inside the same consent/lease checks as other memory jobs.
  if (isLocalUser(job.user_id)) {
    if (job.operation === 'memory')
      return finishJob(db, job, tx => {
        if (receiver.admit && !receiver.admit(job.user_id)) throw new Error('memory no longer admitted');
        return confirmFacts(tx, job, at);
      });
    if (job.operation === 'external') return finishJob(db, job, async () => {}, `local-only/${job.reference}`);
  }
  if (job.operation === 'memory') return extraction(db, job, at, receiver);
  if (job.operation === 'external') {
    const id = await guardedJob(db, job, async () => job.reference);
    if (!id) return false;
    const receipt = await cleanup(id);
    if (receipt !== `synthetic/${id}`) throw new Error('invalid deletion receipt');
    return finishJob(db, job, async () => {}, receipt);
  }
  return finishJob(db, job, async tx => {
    if (job.operation === 'online') await verifyCleanup(tx, job);
    else if (job.operation === 'export') {
      if (receiver.admit && !receiver.admit(job.user_id)) throw new Error('export no longer admitted');
      await buildExport(tx, job.reference, at);
      if (receiver.admit && !receiver.admit(job.user_id)) throw new Error('export no longer admitted');
    } else throw new Error('unsupported operation');
  });
}
