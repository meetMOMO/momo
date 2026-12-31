import { sql } from 'drizzle-orm';
import { redactNote } from '@meetmomo/momo-core';
import type { FeedbackCategory, ReplyFeedback, ReplyFeedbackRequest } from '@meetmomo/momo-contract';
import type { Database, Transaction } from './index.js';

// Feedback on one delivered reply (MOMO-US-012). A row points at the reply and copies nothing from it. The user's
// note is theirs: it is returned to them and in their export, and it feeds nothing. A second, redacted copy exists
// only while they consent to improvement use, and only that copy can leave through `feedbackSamples`.
type Account = { user_id: string };
type Row = {
  id: string;
  category: FeedbackCategory;
  appeal: boolean;
  note: string | null;
  improve: boolean;
};
const state = (r: Row): ReplyFeedback => ({
  id: r.id,
  category: r.category,
  appeal: r.appeal,
  note: r.note,
  improve: r.improve
});

// 'missing': no such delivered reply for this account (never delivered, removed, or someone else's).
// 'invalid': the request does not fit the reply. A safety notice takes the appeal and nothing else.
export async function putFeedback(
  tx: Transaction,
  a: Account,
  reply: string,
  request: Required<Pick<ReplyFeedbackRequest, 'category'>> & Pick<ReplyFeedbackRequest, 'note' | 'improve'>,
  now: Date
): Promise<ReplyFeedback | 'missing' | 'invalid'> {
  const [turn] = (
    await tx.execute<{
      id: string;
      kind: string;
      build: string | null;
      model: string | null;
      persona: string | null;
      policy: string | null;
    }>(
      // Locked until this transaction ends: a removal (retention sweep, deletion) that reaches the turn meanwhile waits
      // and then sweeps this feedback with it. One that got there first leaves no row here, so the answer is 'missing'.
      sql`select id,kind,build,model,persona,policy from turns
        where user_id=${a.user_id} and reply_id=${reply} and state='committed' and removed_at is null for share`
    )
  ).rows;
  if (!turn) return 'missing';
  // That appeal is a complaint of its own, because its answer decides whether the replies start again (MOMO-US-013 AC6).
  if (turn.kind === 'minor') return 'invalid';
  const appeal = turn.kind !== 'normal';
  if (appeal && (request.category !== 'inappropriate' || request.note !== undefined || request.improve))
    return 'invalid';
  const note = request.note ?? null;
  const improve = request.improve === true && note !== null;
  const redacted = improve ? redactNote(note) : undefined;
  const [before] = (
    await tx.execute<Row>(
      sql`select id,category,appeal,note,improvement is not null as improve from reply_feedback where user_id=${a.user_id} and turn_id=${turn.id}`
    )
  ).rows;
  const [row] = (
    await tx.execute<Row>(
      sql`insert into reply_feedback(user_id,turn_id,category,appeal,note,improvement,redaction,consent_at,build,model,persona,policy,created_at,updated_at)
        values (${a.user_id},${turn.id},${request.category},${appeal},${note},${redacted?.text ?? null},${redacted?.version ?? null},${redacted ? now : null},
          ${turn.build},${turn.model},${turn.persona},${turn.policy},${now},${now})
        on conflict (user_id,turn_id) do update set category=excluded.category,appeal=excluded.appeal,note=excluded.note,
          improvement=excluded.improvement,redaction=excluded.redaction,consent_at=excluded.consent_at,updated_at=excluded.updated_at
        returning id,category,appeal,note,improvement is not null as improve`
    )
  ).rows;
  // What a built export holds is the category, the note and the consent. Changing any of them leaves the old value in a
  // file built earlier, so those files are withdrawn, as they are when memory is forgotten or consent is revoked.
  if (before && (before.category !== row!.category || before.note !== row!.note || before.improve !== row!.improve))
    await revokeExports(tx, a);
  return state(row!);
}

const revokeExports = (tx: Transaction, a: Account) =>
  tx.execute(
    sql`update exports set revoked_at=clock_timestamp(),body=null where user_id=${a.user_id} and revoked_at is null`
  );

// False when the reply is not one this account can still see. True whether or not feedback existed, so withdrawing
// twice is harmless. Exports built before are revoked only when a row was actually removed.
export async function withdrawFeedback(tx: Transaction, a: Account, reply: string) {
  const [turn] = (
    await tx.execute<{ id: string }>(
      sql`select id from turns where user_id=${a.user_id} and reply_id=${reply} and state='committed' and removed_at is null`
    )
  ).rows;
  if (!turn) return false;
  const removed = await tx.execute(sql`delete from reply_feedback where user_id=${a.user_id} and turn_id=${turn.id}`);
  // A withdrawn note must not stay downloadable from a file built before. Nothing to withdraw, nothing to revoke.
  if (removed.rowCount) await revokeExports(tx, a);
  return true;
}

// The caller's own feedback for the replies a history page returns, keyed by reply id.
export async function conversationFeedback(tx: Transaction, conversation: string, first: number, last: number) {
  const rows = (
    await tx.execute<Row & { reply_id: string }>(
      sql`select t.reply_id,f.id,f.category,f.appeal,f.note,f.improvement is not null as improve
        from reply_feedback f join turns t on t.id=f.turn_id
        where t.conversation_id=${conversation} and t.state='committed' and t.removed_at is null
          and t.cursor between ${first} and ${last}`
    )
  ).rows;
  return new Map(rows.map(row => [row.reply_id, state(row)]));
}

// The user's feedback for their export: what they said and whether they consented, never the reply it is about.
export async function exportFeedback(tx: Transaction) {
  return (
    await tx.execute<{
      reply_id: string;
      id: string;
      category: FeedbackCategory;
      appeal: boolean;
      note: string | null;
      improve: boolean;
      created_at: string;
      updated_at: string;
      answer: string | null;
      answered_at: string | null;
    }>(
      sql`select t.reply_id,f.id,f.category,f.appeal,f.note,f.improvement is not null as improve,f.created_at,f.updated_at,
          f.answer,f.answered_at
        from reply_feedback f join turns t on t.id=f.turn_id
        where t.state='committed' and t.removed_at is null order by f.created_at,f.id`
    )
  ).rows;
}

type Counts = Record<FeedbackCategory, number>;
export type FeedbackWeek = {
  from: string;
  to: string;
  // Normal replies delivered in the period, and the safety notices delivered in it.
  delivered: number;
  notices: number;
  categories: Counts;
  appeals: number;
  versions: {
    build: string;
    model: string;
    persona: string;
    policy: string;
    delivered: number;
    notices: number;
    categories: Counts;
    appeals: number;
  }[];
};
export type FeedbackSample = {
  id: string;
  category: FeedbackCategory;
  build: string;
  model: string;
  persona: string;
  policy: string;
  redaction: string;
  note: string;
};

// A period is half-open: from <= committed < to. Counts and redacted notes only, see the SQL for what is excluded.
export async function feedbackWeek(db: Database, from: Date, to: Date) {
  const [row] = (await db.execute<{ week: FeedbackWeek }>(sql`select feedback_weekly(${from},${to}) as week`)).rows;
  return row!.week;
}
export async function feedbackSamples(db: Database, from: Date, to: Date) {
  const [row] = (
    await db.execute<{ samples: FeedbackSample[] }>(sql`select feedback_samples(${from},${to}) as samples`)
  ).rows;
  return row!.samples;
}
