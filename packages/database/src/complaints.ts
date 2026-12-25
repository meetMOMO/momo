import { sql } from 'drizzle-orm';
import { protection, type ComplaintCategory, type ComplaintKind, type ComplaintRecord } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';

// Complaints, appeals and exit requests (MOMO-US-013 AC5). The text is the user's own and is only ever returned to
// them, in their export, or to whoever answers it in the console. It is not an input to anything else.
type Account = { user_id: string };
type Row = {
  id: string;
  kind: ComplaintKind;
  category: ComplaintCategory;
  state: ComplaintRecord['state'];
  body: string | null;
  created_at: Date | string;
  due_at: Date | string;
  source: ComplaintRecord['source'];
  answer: string | null;
  answered_at: Date | string | null;
};
const iso = (value: Date | string) => new Date(value).toISOString();
export const complaintRecord = (r: Row): ComplaintRecord => ({
  id: r.id,
  kind: r.kind,
  category: r.category,
  state: r.state,
  text: r.body,
  created_at: iso(r.created_at),
  due_at: iso(r.due_at),
  source: r.source,
  answer: r.answer,
  answered_at: r.answered_at === null ? null : iso(r.answered_at)
});

// The caller holds the account lock, so two windows cannot both pass the daily limit. Undefined means the limit.
export async function fileComplaint(
  tx: Transaction,
  a: Account,
  filing: { kind: ComplaintKind; category: ComplaintCategory; text: string },
  now: Date
) {
  const day = new Date(now.getTime() - 86400000);
  const [recent] = (
    await tx.execute<{ n: number }>(
      sql`select count(*)::int as n from complaints where user_id=${a.user_id} and created_at>${day}`
    )
  ).rows;
  if (recent!.n >= protection.complaintDailyLimit) return;
  const days = filing.category === 'age' ? protection.ageAppealDays : protection.complaintResponseDays;
  const due = new Date(now.getTime() + days * 86400000);
  const [row] = (
    await tx.execute<{ id: string }>(
      sql`insert into complaints(user_id,kind,category,body,created_at,due_at)
        values (${a.user_id},${filing.kind},${filing.category},${filing.text},${now},${due}) returning id`
    )
  ).rows;
  return { id: row!.id, due_at: due.toISOString(), days };
}

// With the appeals made on a safety notice, which live with the reply they are about and are answered the same way
// (MOMO-US-505). Newest first.
export async function listComplaints(tx: Transaction, user: string): Promise<ComplaintRecord[]> {
  const days = protection.complaintResponseDays;
  const rows = (
    await tx.execute<Row>(
      sql`select 'form' as source,id,kind,category,state,body,created_at,due_at,answer,answered_at
            from complaints where user_id=${user}
          union all
          select 'notice',f.id,'appeal','content',case when f.answered_at is null then 'received' else 'resolved' end,null,
            f.created_at,f.created_at+${days}*interval '1 day',f.answer,f.answered_at
            from reply_feedback f join turns t on t.id=f.turn_id
            where f.user_id=${user} and f.appeal and t.state='committed' and t.removed_at is null
          order by created_at desc,id`
    )
  ).rows;
  return rows.map(complaintRecord);
}

// A full deletion removes what the user wrote and what they were answered, and keeps the receipt: number, kind, category, state and dates.
export async function clearComplaintText(tx: Transaction, user: string) {
  await tx.execute(
    sql`update complaints set body=null,answer=null where user_id=${user} and (body is not null or answer is not null)`
  );
}
