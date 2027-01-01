import { sql } from 'drizzle-orm';
import {
  agreedInTime,
  alreadyTold,
  knownZone,
  localDate,
  openingDay,
  openingRules,
  openingTemplate,
  openingText,
  type OpeningTemplate
} from '@meetmomo/momo-core';
import type { AccountRow, Database, Transaction } from './index.js';
import { iso } from './time.js';

// MOMO-US-308. Momo asks once how a plan went that the user had confirmed. A row names the sentence and the plan, never
// the words, and everything that shows a question puts it together from the plan as it is then.
const hour = 3_600_000;
const day = 24 * hour;
// A plan whose question may still be read. One that was withdrawn keeps its words for the memory page, and one on hold
// waits for the user, so neither is enough on its own.
const readable = sql`m.kind='event' and m.state in ('confirmed','ended','superseded') and m.proposal is not null`;

// Accounts with something to look at now. Only identifiers leave the database.
export async function openingUsers(db: Database, at: Date) {
  const { rows } = await db.execute<{ user_id: string }>(sql`select u as user_id from opening_users(${at}) as u`);
  return rows.map(row => row.user_id);
}

type Ended = 'answered' | 'dismissed' | 'ignored' | 'withdrawn';
export type Refusal =
  | 'late'
  | 'consent'
  | 'memory'
  | 'stopped'
  | 'paused'
  | 'quota'
  | 'unanswered'
  | 'told'
  | 'another'
  | 'budget'
  | 'review'
  | 'fault'
  | 'changed';

// Takes away what is waiting for an answer and what is about to be shown. Used when a switch goes off and when somebody
// needs help: none of it comes back.
export const withdrawOpenings = (tx: Transaction, user: string) =>
  tx.execute(sql`update greetings set hidden_at=clock_timestamp(),body=null,
    result=case when sent_at is null then 'changed' else 'withdrawn' end where user_id=${user} and hidden_at is null`);

// Two in a row without an answer, and Momo stops asking until the user turns it on again. What the user took back
// themselves says nothing about that.
async function quietWhenIgnored(tx: Transaction, a: AccountRow, at: Date) {
  const { rows } = await tx.execute<{ result: string }>(sql`select result from greetings
    where user_id=${a.user_id} and trigger='event' and sent_at>=${a.greeting_start} and result in ('answered','dismissed','ignored')
    order by sent_at desc limit ${openingRules.ignoredInARow}`);
  if (rows.length < openingRules.ignoredInARow || rows.some(({ result }) => result === 'answered')) return false;
  await tx.execute(sql`update accounts set greeting=false,greeting_version=greeting_version+1,greeting_quieted_at=${at}
    where user_id=${a.user_id} and greeting`);
  await withdrawOpenings(tx, a.user_id);
  return true;
}

// Puts away what nobody answered: what has been there for days, or everything when the next one takes its place.
// True when that turned the switch off.
export async function putAwayOpenings(tx: Transaction, a: AccountRow, at: Date, all = false) {
  const away = await tx.execute(sql`update greetings set hidden_at=${at},result=${'ignored' satisfies Ended}
    where user_id=${a.user_id} and trigger='event' and sent_at is not null and hidden_at is null and (${all} or expires_at<=${at})`);
  return !!away.rowCount && a.greeting && (await quietWhenIgnored(tx, a, at));
}

export type Plan = { id: string; title: string; date: string; revision: number; source_no: number };
// The plans of yesterday that nothing has been decided about, the one confirmed last first.
async function plansOf(tx: Transaction, date: string, zone: string) {
  const { rows } = await tx.execute<Plan & { decided_at: string | null }>(
    sql`select m.id,m.proposal->>'title' as title,m.proposal->>'date' as date,m.revision,m.source_no,m.decided_at from memory_items m
      where m.kind='event' and m.state='confirmed' and m.proposal->>'date'=${date}
        and not exists(select 1 from greetings g where g.item_id=m.id)
      order by m.decided_at desc nulls last,m.source_no desc`
  );
  return rows.map(({ decided_at, ...plan }) => ({
    ...plan,
    // Written down after it was over: the user has told the story already.
    past: !decided_at || localDate(new Date(decided_at), zone) > date
  }));
}

// Everything that has to hold for a question to appear. `busy` is the one that only asks for patience: the user is
// talking right now. Every other reason drops the question for good.
export async function openingRefused(
  tx: Transaction,
  a: AccountRow,
  plan: Plan,
  at: Date
): Promise<Refusal | 'busy' | undefined> {
  const now = openingDay(at, a.timezone);
  if (now?.phase !== 'open' || now.date !== plan.date) return 'late';
  if (!a.greeting || !agreedInTime(a.greeting_start ? new Date(a.greeting_start) : undefined, at, a.timezone!))
    return 'consent';
  if (!a.memory || !a.events) return 'memory';
  // `greeting` is not available either while the replies or the whole service are stopped.
  const open = await tx.execute(sql`select 1 where channel_available('greeting')`);
  if (!open.rowCount || a.suspended_at || a.minor_at) return 'stopped';
  if (a.paused_at) return 'paused';
  const [asked] = (
    await tx.execute<{ quota: number; unanswered: boolean }>(
      sql`select count(*) filter(where sent_at>${new Date(+at - 7 * day)})::int as quota,
        coalesce(bool_or(source_no>=${a.source_no}),false) as unanswered from greetings where sent_at is not null`
    )
  ).rows;
  if (asked!.unanswered) return 'unanswered';
  if (asked!.quota >= openingRules.perWeek) return 'quota';
  // Since the day of the plan, in any conversation. The message that first named it is no news about it.
  const { rows: said } = await tx.execute<{ input: string; at: string }>(
    sql`select input,coalesce(message_at,received_at) as at from turns where input is not null and removed_at is null
      and coalesce(message_at,received_at)>${new Date(+at - 3 * day)} and source_no<>${plan.source_no}`
  );
  const since = said.filter(turn => localDate(new Date(turn.at), a.timezone!) >= plan.date).map(turn => turn.input);
  if (alreadyTold(plan.title, since)) return 'told';
  if (a.last_input && +at - Date.parse(a.last_input) < openingRules.quietHours * hour) return 'busy';
}

// Decides about the plans of yesterday, under the account lock. What cannot be asked is written down with its reason, so
// that turning something on later in the day does not bring it back. One question for the whole day.
export async function claimOpening(tx: Transaction, a: AccountRow, policy: string, at: Date) {
  if (await putAwayOpenings(tx, a, at)) return;
  const today = a.greeting ? openingDay(at, a.timezone) : undefined;
  if (!today || today.phase === 'early') return;
  const plans = await plansOf(tx, today.date, a.timezone!);
  const drop = (plan: Plan, why: Refusal) =>
    tx.execute(sql`insert into greetings(user_id,source_no,trigger,item_id,item_revision,consent_version,data_version,policy,created_at,hidden_at,result)
      values(${a.user_id},${a.source_no},'event',${plan.id},${plan.revision},${a.greeting_version},${a.data_version},${policy},${at},${at},${why}) on conflict do nothing`);
  const [plan, ...others] = plans.filter(({ past }) => !past);
  for (const other of plans.filter(({ past }) => past)) await drop(other, 'late');
  if (!plan) return;
  const why = await openingRefused(tx, a, plan, at);
  if (why === 'busy') return;
  for (const other of others) await drop(other, why ?? 'another');
  if (why) return void (await drop(plan, why));
  const [row] = (
    await tx.execute<{ id: string }>(
      sql`insert into greetings(user_id,source_no,trigger,item_id,item_revision,template,consent_version,data_version,policy,created_at)
        values(${a.user_id},${a.source_no},'event',${plan.id},${plan.revision},${openingTemplate(plan.title)},${a.greeting_version},${a.data_version},${policy},${at})
        on conflict do nothing returning id`
    )
  ).rows;
  return row && { id: row.id, plan, at, text: openingText({ ...plan, template: openingTemplate(plan.title) }) };
}
export type OpeningClaim = NonNullable<Awaited<ReturnType<typeof claimOpening>>>;

// Whether nothing has changed since it was claimed: nobody spoke, no switch moved, and the plan is the same one.
export async function openingHolds(tx: Transaction, a: AccountRow, claim: OpeningClaim, at: Date) {
  const same = await tx.execute(sql`select 1 from greetings g join memory_items m on m.id=g.item_id
    where g.id=${claim.id} and g.hidden_at is null and g.sent_at is null and g.consent_version=${a.greeting_version}
      and g.source_no=${a.source_no} and g.data_version=${a.data_version} and m.state='confirmed' and m.revision=g.item_revision`);
  return !!same.rowCount && !(await openingRefused(tx, a, claim.plan, at));
}
export const dropOpening = (tx: Transaction, id: string, why: Refusal, at: Date) =>
  tx.execute(
    sql`update greetings set hidden_at=${at},result=${why} where id=${id} and sent_at is null and hidden_at is null`
  );
// It appears, and the one before it goes. If nobody answered that one either, this is the moment to stop instead.
export async function showOpening(tx: Transaction, a: AccountRow, claim: OpeningClaim, at: Date) {
  if (await putAwayOpenings(tx, a, at, true)) return false;
  const shown =
    await tx.execute(sql`update greetings set sent_at=${at},expires_at=${new Date(+at + openingRules.openDays * day)}
    where id=${claim.id} and sent_at is null and hidden_at is null`);
  return !!shown.rowCount;
}

type Shown = {
  id: string;
  template: OpeningTemplate;
  title: string;
  date: string;
  sent_at: string;
  read_at: string | null;
};
// The one question waiting for an answer. Every condition is looked at again each time it is read, so it is gone at once
// when the plan changes or a switch goes off.
export async function waitingOpening(tx: Transaction, a: AccountRow, at: Date) {
  if (!a.greeting || !a.memory || !a.events || a.paused_at || a.suspended_at || a.minor_at) return;
  const [row] = (
    await tx.execute<Shown>(sql`select g.id,g.template,m.proposal->>'title' as title,m.proposal->>'date' as date,g.sent_at,g.read_at
      from greetings g join memory_items m on m.id=g.item_id and m.state='confirmed' and m.revision=g.item_revision
      where g.user_id=${a.user_id} and channel_available('greeting') and g.trigger='event' and g.sent_at is not null and g.hidden_at is null
        and g.expires_at>${at} order by g.sent_at desc limit 1`)
  ).rows;
  if (!row) return;
  const today = knownZone(a.timezone) ? localDate(at, a.timezone) : undefined;
  return { id: row.id, body: openingText(row, today), sent_at: iso(row.sent_at), read_at: iso(row.read_at) };
}

// This message answers it. An id that is somebody else's, or whose question is gone, answers nothing and is not said so.
export async function answerOpening(tx: Transaction, a: AccountRow, id: string, at: Date) {
  if ((await waitingOpening(tx, a, at))?.id !== id) return false;
  await tx.execute(
    sql`update greetings set hidden_at=${at},read_at=coalesce(read_at,${at}),result=${'answered' satisfies Ended} where id=${id}`
  );
  return true;
}
// Not about this one any more.
export async function dismissOpening(tx: Transaction, a: AccountRow, id: string, at: Date) {
  const gone =
    await tx.execute(sql`update greetings set hidden_at=${at},read_at=coalesce(read_at,${at}),result=${'dismissed' satisfies Ended}
    where id=${id} and user_id=${a.user_id} and trigger='event' and sent_at is not null and hidden_at is null`);
  if (gone.rowCount) await quietWhenIgnored(tx, a, at);
  return !!gone.rowCount;
}

// What Momo had asked before each of these messages, by the id of the question. In the words of that day.
export async function openingsAsked(tx: Transaction, memory: boolean, ids: readonly (string | null)[]) {
  const wanted = ids.filter(id => id !== null);
  const asked = new Map<string, string>();
  if (!memory || !wanted.length) return asked;
  const { rows } = await tx.execute<Shown>(
    sql`select g.id,g.template,m.proposal->>'title' as title,m.proposal->>'date' as date from greetings g
      join memory_items m on m.id=g.item_id where ${readable} and g.template is not null and g.id=any(${sql`${`{${wanted.join(',')}}`}::uuid[]`})`
  );
  for (const row of rows) asked.set(row.id, openingText(row));
  return asked;
}

// The user's plans whose day is over, for what was said about them before it.
export async function plansOver(tx: Transaction, from: string, today: string) {
  return (
    await tx.execute<{ title: string; date: string; source_no: number }>(
      sql`select proposal->>'title' as title,proposal->>'date' as date,source_no from memory_items
        where kind='event' and state in ('confirmed','ended') and proposal->>'date'>=${from} and proposal->>'date'<${today}`
    )
  ).rows;
}

// The question the two are talking about, for the message that answers it and the few after it. Null once the plan is
// forgotten or withdrawn, and in a room where others may listen.
export async function openingTopic(tx: Transaction, turn: { conversation_id: string; source_no: number }) {
  const [row] = (
    await tx.execute<{
      item: string;
      template: OpeningTemplate;
      title: string;
      date: string;
      source_no: number;
      answer: number;
      first: boolean;
    }>(
      sql`select m.id as item,g.template,m.proposal->>'title' as title,m.proposal->>'date' as date,m.source_no,t.source_no as answer,t.source_no=${turn.source_no} as first
        from turns t join greetings g on g.id=t.greeting_id join memory_items m on m.id=g.item_id
        where t.conversation_id=${turn.conversation_id} and t.source_no<=${turn.source_no} and t.removed_at is null and ${readable}
          and (select count(*) from turns later where later.conversation_id=t.conversation_id
            and later.source_no>t.source_no and later.source_no<=${turn.source_no})<=${openingRules.carryTurns}
        order by t.source_no desc limit 1`
    )
  ).rows;
  return row;
}

// For the export: every question that was shown, in the words of that day.
export async function exportOpenings(tx: Transaction, memory: boolean) {
  if (!memory) return [];
  const { rows } = await tx.execute<Shown & { result: string | null }>(
    sql`select g.template,m.proposal->>'title' as title,m.proposal->>'date' as date,g.sent_at,g.result from greetings g
      join memory_items m on m.id=g.item_id where ${readable} and g.trigger='event' and g.sent_at is not null and g.template is not null
        and (m.state='confirmed' or g.result='answered') order by g.sent_at`
  );
  return rows.map(row => ({
    question: openingText(row),
    asked_at: iso(row.sent_at),
    answered: row.result === 'answered'
  }));
}
