import { text } from 'node:stream/consumers';
import { sql } from 'drizzle-orm';
import { externalServices } from '@meetmomo/momo-contract';
import { connect, type Database } from './index.js';
import { checkRegister, restoreChanges, type Anchor, type Entry } from './recovery.js';

// The register of deletions and revocations, away from its database and back into a restored one (MOMO-US-402).
// `sent` says which outside services hold content of which account. An old backup may not know that yet, and a deletion
// has to keep saying it.
export type Register = { head: Anchor; journal: Entry[]; sent: { user: string; service: string }[] };
// `marker` is the last head that was confirmed away from this server. It is kept apart from the copy it belongs to.
export type Registers = { live: unknown; copy: unknown; marker: unknown; lost: boolean };

const start: Anchor = { seq: 0, digest: 'genesis' };
const isAnchor = (value: unknown): value is Anchor => {
  const { seq, digest } = (value ?? {}) as Partial<Anchor>;
  return Number.isSafeInteger(seq) && seq! >= 0 && typeof digest === 'string';
};
// Whole and unbroken from the first entry to its own head, or nothing.
function sound(value: unknown): Register | undefined {
  const { head, journal, sent } = (value ?? {}) as Partial<Register>;
  if (!isAnchor(head) || !Array.isArray(journal) || !Array.isArray(sent)) return;
  try {
    checkRegister(start, head, journal);
    return { head, journal, sent };
  } catch {
    return;
  }
}
const knows = ({ journal }: Register, { seq, digest }: Anchor) =>
  seq === 0 ? digest === start.digest : journal[seq - 1]?.digest === digest;

// Which register counts. Unless the old database is gone, its own does, and only if nothing newer was seen elsewhere.
// Every doubt is an error: a deletion that is missing here would come back.
export function chooseRegister({ live, copy, marker, lost }: Registers): Register {
  const own = sound(live);
  if (marker !== null && !isAnchor(marker)) throw new Error('服务器外的核对记录读不懂');
  if (!lost) {
    if (!own) throw new Error('现在的数据库里读不出完整的删除登记。它确实坏了、找不回来，才在命令最后加 lost');
    if (marker && !knows(own, marker))
      throw new Error(
        '服务器外的删除登记比现在的数据库新，或者对不上。原来的数据库确实没有了、这是新装的服务器，才在命令最后加 lost'
      );
    return own;
  }
  const kept = sound(copy);
  if (!kept || !marker) throw new Error('服务器外没有完整的删除登记');
  if (!knows(kept, marker)) throw new Error('服务器外的删除登记和它的核对记录对不上，可能少了后面的');
  if (own && knows(own, kept.head)) return own;
  if (!own || knows(kept, own.head)) return kept;
  throw new Error('现在的数据库里有服务器外没有的删除或撤权，两份登记对不上');
}

// One statement, so that everything in it is from the same moment.
export async function readRegister(db: Database): Promise<Register> {
  const { rows } = await db.execute<Register>(sql`select
    (select json_build_object('seq',seq,'digest',digest) from recovery.head) as head,
    (select coalesce(json_agg(json_build_object('seq',seq,'record',record,'digest',digest) order by seq),'[]') from recovery.journal) as journal,
    (select coalesce(json_agg(json_build_object('user',user_id,'service',service) order by user_id,service),'[]') from (
      select distinct user_id,split_part(version,'/',1) as service from call_attempts
      where purpose in ('screen','generation','review','speech','transcription') and outcome<>'cancelled') used
      where service in (${sql.join(
        externalServices.map(service => sql`${service}`),
        sql`,`
      )})) as sent`);
  return rows[0]!;
}

// Operator only, on the isolated copy. `base` is what the backup itself had registered. Migrating it to the present may
// have registered something on top, which the register has too, in its own order.
export async function replayRegister(db: Database, base: Anchor, registers: Registers) {
  const register = chooseRegister(registers);
  await db.transaction(async tx => {
    const { rows } = await tx.execute(sql`select 1 where current_database() like 'momo_restore_%'`);
    if (!rows.length) throw new Error('restore must be isolated');
    await tx.execute(sql`delete from recovery.journal where seq>${base.seq}`);
    await tx.execute(sql`update recovery.head set seq=${base.seq},digest=${base.digest}`);
  });
  try {
    await restoreChanges(db, register.head, register.journal);
  } catch (error) {
    // Written for programmers. The operator needs to know which of the two does not fit.
    if (/register|snapshot|tail/.test((error as Error).message))
      throw new Error('这份备份和删除登记对不上，不是同一个数据库的', { cause: error });
    throw error;
  }
  // Long ago and at no cost, so that it changes no budget and no statistics.
  await db.execute(sql`insert into call_attempts(id,user_id,operation,purpose,version,reserved_at,timezone,day,estimate,amount,outcome)
    select gen_random_uuid(),s."user",'restored','generation',s.service||'/restored','epoch','UTC','1970-01-01',1,0,'success'
    from jsonb_to_recordset(${JSON.stringify(register.sent)}::jsonb) as s("user" text,service text)
    join accounts a on a.user_id=s."user"
    where not exists(select 1 from call_attempts c where c.user_id=s."user" and split_part(c.version,'/',1)=s.service
      and c.purpose in ('screen','generation','review','speech','transcription') and c.outcome<>'cancelled')`);
  return register.head.seq;
}

if (import.meta.main) {
  const [action, seq, digest] = process.argv.slice(2);
  const db = connect(process.env.DATABASE_URL, 1);
  try {
    // A real database takes longer than a request may.
    await db.execute(sql`set statement_timeout=0`);
    if (action === 'read') process.stdout.write(JSON.stringify(await readRegister(db)));
    else if (action === 'replay' && digest) {
      let registers: Registers;
      try {
        registers = JSON.parse(await text(process.stdin));
      } catch {
        // The parser would quote what it read.
        throw new Error('登记读不出来，或者不完整');
      }
      console.log(await replayRegister(db, { seq: Number(seq), digest }, registers));
    } else throw new Error('用法：replay.js read | replay.js replay <序号> <摘要>');
  } catch (error) {
    // A database error names the statement and its values, which belong in no log.
    const { message, cause } = error as Error;
    console.error(message.startsWith('Failed query') ? `数据库出错：${(cause as Error)?.message ?? ''}` : message);
    process.exitCode = 1;
  } finally {
    await db.$client.end();
  }
}
