import { sql } from 'drizzle-orm';
import { overlaps, scopeMarks, simplified } from '@meetmomo/momo-core';
import type { Transaction } from './index.js';
import type { Source } from './memory.js';

// MOMO-US-115: “刚才那个你别记啊”. What the message before it gave to wait for a confirmation goes, and so does the job that
// would still look for something in it. Nothing that is in use already is deleted from a chat (MOMO-US-114), so `kept` says
// whether there is any, and the reply then tells where that is done.
export type LetGo = { turn: string; kept: boolean };
export async function messageBefore(tx: Transaction, t: Source): Promise<LetGo | undefined> {
  const [row] = (
    await tx.execute<{ id: string; kept: boolean }>(
      sql`select t.id,exists(select 1 from memory_items m where m.turn_id=t.id
          and (m.state in ('confirmed','kept','held') or (m.kind='fact' and m.state='pending'))) as kept
        from turns t where t.user_id=${t.user_id} and t.conversation_id=${t.conversation_id} and t.state='committed'
          and t.removed_at is null and t.source_no<${t.source_no} order by t.source_no desc limit 1`
    )
  ).rows;
  return row && { turn: row.id, kept: row.kept };
}
export async function letGo(tx: Transaction, t: Source, turn: string) {
  await tx.execute(
    sql`update outbox set state='cancelled',lease_until=null where user_id=${t.user_id} and operation='reflect' and reference=${turn} and state in ('queued','processing','failed')`
  );
  await tx.execute(
    sql`delete from memory_items where user_id=${t.user_id} and turn_id=${turn} and kind<>'fact' and state in ('proposed','collecting')`
  );
  // A habit that other messages gave as well keeps those, and waits for another one again.
  await tx.execute(
    sql`update memory_items m set state='collecting',proposal=null where m.user_id=${t.user_id} and m.kind='trait' and m.state='proposed'
      and exists(select 1 from memory_sources s where s.item_id=m.id and s.turn_id=${turn})`
  );
  await tx.execute(
    sql`delete from memory_sources s using memory_items m where s.user_id=${t.user_id} and s.turn_id=${turn} and m.id=s.item_id and m.state='collecting'`
  );
}

// Whether anything that is kept or waits could be meant by these words (MOMO-US-119). A name may be one sign of two:
// “是木字旁的桦”.
const pointing =
  /[这那哪][个件条些位次种天里边]|一[个件条下些]|[我你他她它咱]们|什么|怎么|没有|不是|还是|就是|可以|知道/g;
export async function anythingAbout(tx: Transaction, user: string, texts: readonly string[]) {
  // What was said a moment ago may still be read, and then nobody knows yet: `'perhaps'`.
  const reading = await tx.execute(
    sql`select 1 from outbox where user_id=${user} and operation='reflect' and state in ('queued','processing','failed') limit 1`
  );
  if (reading.rowCount) return 'perhaps' as const;
  const rows = (
    await tx.execute<{ kind: string; said: string }>(
      sql`select kind,coalesce(value,'')||' '||coalesce(proposal->>'title','')||' '||coalesce(proposal->>'name','')||' '||coalesce(proposal->>'aliases','')||' '||coalesce(proposal->>'value','') as said
        from memory_items where user_id=${user} and kind<>'correction' and (state in ('pending','confirmed','kept','held','proposed') or (kind='told' and state='collecting'))
        union all select 'person',name||' '||array_to_string(aliases,' ') from manual_people where user_id=${user} and state='confirmed'`
    )
  ).rows;
  const signs = (text: string) => new Set(simplified(text).match(/\p{Script=Han}/gu) ?? []);
  return rows.some(({ kind, said }) =>
    texts.some(text => {
      // “不是阿珍 那个字不对” is not about a note that has 那个 in it.
      if (overlaps(simplified(said).replace(pointing, ' '), simplified(text).replace(pointing, ' '))) return true;
      if (kind !== 'person' && [...said.trim()].length > 4) return false;
      const own = signs(text);
      return [...signs(said)].some(sign => !/[小老阿大]/.test(sign) && own.has(sign));
    })
  );
}

// Whether this account was told once what can be kept (MOMO-US-114). The replies themselves are the only record of it.
export async function scopeExplained(tx: Transaction, user: string) {
  return !!(
    await tx.execute(
      sql`select 1 from turns where user_id=${user} and state='committed' and (${sql.join(
        scopeMarks.map(mark => sql`strpos(reply,${mark})>0`),
        sql` or `
      )}) limit 1`
    )
  ).rowCount;
}
