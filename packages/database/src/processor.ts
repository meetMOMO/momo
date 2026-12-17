import { sql } from 'drizzle-orm';
import type { Database } from './index.js';
import { buildExport, isLocalUser } from './privacy.js';
import { guardedJob, finishJob, verifyCleanup, confirmFacts, renew, type Job } from './outbox.js';
import { reserve, finishAttempt, syntheticBudget } from './budget.js';
import { reflect } from './candidates.js';
import { extractionPlan, recordExtraction } from './understanding.js';
import type { KnownPerson } from '@meetmomo/momo-core';

type Clause = { fact_key: string; value: string };
// The local extraction model for people and traits (MOMO-US-110, 111). It only suggests; the validator decides.
export interface Understander {
  version: string;
  extract: (input: string, known: readonly KnownPerson[], signal: AbortSignal) => Promise<unknown>;
  timeoutMs?: number;
}
export interface MemoryReceiver {
  extract: (clauses: Clause[], attempt: string, signal: AbortSignal) => Promise<unknown>;
  beforeDispatch?: () => Promise<void>;
  admit?: (user: string) => boolean;
  understand?: Understander;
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
// Rule-based proposals (events, habits) need no model. People and traits ask the local extraction model outside
// any transaction, then write under the same guard as every memory job: a result that arrives after the switch,
// consent, source or data version changed writes nothing. A model that keeps failing costs only its own part.
async function reflection(db: Database, job: Job, at: Date, receiver: MemoryReceiver) {
  const admitted = () => !receiver.admit || receiver.admit(job.user_id);
  let raw: unknown;
  const understand = receiver.understand;
  if (understand) {
    const plan = await guardedJob(db, job, tx => extractionPlan(tx, job));
    if (plan === undefined) return false;
    if (plan) {
      if (!admitted()) throw new Error('reflection no longer admitted');
      // A local model may take longer than the default lease (D-08): hold the job for the whole call.
      const timeout = understand.timeoutMs ?? 15000;
      if (!(await renew(db, job, timeout + 5000))) return false;
      try {
        raw = await understand.extract(plan.input, plan.known, AbortSignal.timeout(timeout));
      } catch {
        if ((job.attempts ?? 0) < 3) throw new Error('extraction unavailable');
      }
    }
  }
  return finishJob(db, job, async tx => {
    if (!admitted()) throw new Error('reflection no longer admitted');
    await reflect(tx, job, at);
    if (raw !== undefined) await recordExtraction(tx, job, raw, at);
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
  if (job.operation === 'reflect') return reflection(db, job, at, receiver);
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
