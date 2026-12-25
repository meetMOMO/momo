import { sql } from 'drizzle-orm';
import type { Transaction } from './index.js';

// The user said they are under 18 (MOMO-US-013 AC6). The caller holds the account lock. No draft that is being written
// is delivered any more: those messages go back in line for the notice, and whoever was writing loses the claim. What
// was still to be worked out about the user is dropped. Help for a crisis or for somebody else goes out as before.
export async function stopReplies(tx: Transaction, user: string, at: Date) {
  await tx.execute(sql`update accounts set minor_at=${at} where user_id=${user} and minor_at is null`);
  await tx.execute(
    sql`update turns set kind='minor',state='queued',lease_until=null where user_id=${user}
      and state in ('queued','processing','paused') and kind in ('normal','safe','fault')`
  );
  await tx.execute(
    sql`update outbox set state='cancelled',lease_until=null where user_id=${user} and operation='reflect' and state in ('queued','processing','failed')`
  );
}
