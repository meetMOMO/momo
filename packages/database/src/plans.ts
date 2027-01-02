import { sql } from 'drizzle-orm';
import {
  alsoCancels,
  amendAsked,
  amendReply,
  changeValue,
  feelingIn,
  inDistress,
  localDate,
  mayAmend,
  mayChangePlan,
  movedNote,
  noteRequest,
  offAnswer,
  offQuestion,
  overlaps,
  planChange,
  saysOffAgain,
  type ReplyLanguage,
  type Upcoming
} from '@meetmomo/momo-core';
import type { Transaction } from './index.js';
import { planAmend, type AmendPlan } from './amend.js';
import type { Source } from './memory.js';
import { notePlans, notesAbout, said } from './notes.js';

// MOMO-US-106: “周一那顿改周二了”, “烤肉不去了”. A plan that still waits for the user is changed or taken away with the reply.
// For one that is confirmed the reply asks first, or its new day waits as a proposal (`reflect`).
type Open = Upcoming & {
  turn_id: string;
  conversation_id: string;
  source_no: number;
  revision: number;
  state: 'proposed' | 'confirmed';
  replaces: string | null;
  // What the user asked to have remembered, when no plan was made of it: its words and when they were said.
  note?: { text: string; at: Date; zone: string };
};
const languages = ['zh-CN', 'en'] as const;
type At = Pick<Source, 'conversation_id' | 'source_no' | 'memory_version' | 'data_version'>;

// Every plan to come, confirmed or waiting. One that waits for its new day stands for both of its days.
export async function openPlans(tx: Transaction, t: At, at: Date, zone: string) {
  const all = (
    await tx.execute<Open>(sql`select m.id,m.turn_id,t.conversation_id,m.source_no,m.revision,m.state,
      m.proposal->>'title' as title,m.proposal->>'date' as date,m.proposal->>'replaces' as replaces
      from memory_items m join turns t on t.id=m.turn_id where m.kind='event' and m.proposal->>'date'>=${localDate(at, zone)}
        and (m.state='confirmed' or (m.state='proposed' and t.removed_at is null and m.consent_version=${t.memory_version} and m.data_version=${t.data_version}))
      order by m.proposal->>'date',m.source_no,m.id`)
  ).rows;
  const moving = new Map(
    all.flatMap(plan => (plan.replaces && plan.state === 'proposed' ? [[plan.replaces, plan]] : []))
  );
  const plans = all.filter(
    plan => !moving.has(plan.id) && (plan.state === 'confirmed' || !plan.replaces || moving.get(plan.replaces) === plan)
  );
  return { plans, before: (plan: Open) => all.find(({ id }) => id === plan.replaces) };
}
const asksToCancel = (reply: string, { title, date }: Pick<Open, 'title' | 'date'>) =>
  languages.some(
    one => reply.endsWith(offQuestion(one, { title, date })) || reply === amendReply(one, { kind: 'off', title, date })
  );
// Which of these plans the user was asked about with “要取消……吗” and gave no answer. They said that it is off, so nobody may go on
// speaking of it as if it stood, and it is not cancelled either.
export async function askedOff(tx: Transaction, plans: readonly Asked[], before?: number): Promise<Set<string>> {
  if (!plans.length) return new Set();
  const asked = (
    await tx.execute<{ reply: string; next: string | null }>(sql`select t.reply,(select n.input from turns n
        where n.conversation_id=t.conversation_id and n.state='committed' and n.source_no>t.source_no
          ${before ? sql`and n.source_no<${before}` : sql``} order by n.source_no limit 1) as next
      from turns t where t.state='committed' and t.removed_at is null and (t.reply like '%我就取消%' or t.reply like '%I will cancel it%')
        and t.source_no>${Math.min(...plans.map(({ source_no }) => source_no))} ${before ? sql`and t.source_no<${before}` : sql``}
      order by t.source_no desc limit 50`)
  ).rows;
  return new Set(
    plans.flatMap(plan => {
      // The last time it was asked about counts.
      const last = asked.find(({ reply }) => asksToCancel(reply, plan));
      return last && offAnswer(last.next ?? '') !== 'no' ? [plan.id] : [];
    })
  );
}
type Asked = Pick<Open, 'id' | 'title' | 'date' | 'source_no'>;

// What becomes of which plan, by the words of the message and what this conversation was about just before.
export async function changedPlan(
  tx: Transaction,
  t: At,
  input: string,
  plans: readonly Open[],
  at: Date,
  zone: string
) {
  const earlier = (
    await tx.execute<{
      id: string;
      input: string;
    }>(sql`select id,input from turns where conversation_id=${t.conversation_id}
      and state='committed' and removed_at is null and source_no<${t.source_no} order by source_no desc limit 3`)
  ).rows;
  // “他说今晚不行了” and then “那改到周日”: the message that changed a plan was about it, without its name.
  const changed = (said: string) => {
    const then = planChange(said, plans, at, zone);
    return then && then !== 'unclear' ? then.id : undefined;
  };
  const about = earlier.map(turn => {
    const other = changed(turn.input);
    return plans.filter(p => p.turn_id === turn.id || p.id === other || overlaps(p.title, turn.input));
  });
  const [last] = about.find(list => list.length) ?? [];
  const recent = about.find(list => list.length)?.length === 1 ? last!.id : undefined;
  const change = planChange(input, plans, at, zone, recent);
  if ((!change || change === 'unclear' || change.recent) && saysOffAgain(input)) {
    const open = await askedOff(
      tx,
      plans.filter(({ state }) => state === 'confirmed'),
      t.source_no
    );
    const plan = open.size === 1 && plans.find(({ id }) => open.has(id));
    if (plan) return { id: plan.id, plan, to: undefined, slip: undefined, recent: undefined, again: true };
  }
  return change === 'unclear' ? change : change && { ...change, plan: plans.find(({ id }) => id === change.id)! };
}

// `title`: what it is called, when it is from this conversation.
export type WaitingChange = { id: string; revision: number; to?: string; title?: string };
export type PlanTalk = {
  amend?: AmendPlan;
  // A confirmed plan is called off. The reply answers that first, and then asks whether to cancel it.
  off?: AmendPlan & { question: string };
  waiting?: WaitingChange;
  // What they asked to have remembered about the plan that waits, which changes with it.
  notes?: string[];
  // What the model is told, and the message that goes with it.
  line?: string;
  sources?: number[];
  // It is about something that is there as a note only, or its “记一下” is about this change. No new note is made of it.
  note?: true;
  // It changes a plan, and nobody can tell which.
  unclear?: true;
};
const offPlan = ({ id, title, date, source_no, note }: Open, kind: 'off' | 'dropped'): AmendPlan => ({
  outcome: { kind, title, date },
  keys: [`${note ? 'note' : 'event'}:${id}`],
  sources: [source_no]
});
export async function planTalk(
  tx: Transaction,
  t: Source,
  a: Parameters<typeof planAmend>[2],
  at: Date,
  language: ReplyLanguage
): Promise<PlanTalk | undefined> {
  const zone = a.timezone;
  if (!zone) return;
  const read = async (input: string, from: At, saidAt: Date) => {
    if (!mayChangePlan(input, saidAt, zone)) return;
    const none = { plans: [] as Open[], before: () => undefined };
    const { plans, before } = a.events ? await openPlans(tx, from, at, zone) : none;
    const change = await changedPlan(tx, from, input, plans, saidAt, zone);
    if (!change || change === 'unclear') {
      const notes = (await notePlans(tx, at)).map(({ text, at, zone, ...plan }): Open => ({
        ...plan,
        state: 'confirmed',
        replaces: null,
        note: { text, at, zone }
      }));
      // Only one that is named, or that was just spoken of, and no plan could be meant as well.
      const other = notes.length ? await changedPlan(tx, from, input, [...plans, ...notes], saidAt, zone) : undefined;
      // “不是周三，是周四” puts the words themselves right (MOMO-US-119).
      if (other && other !== 'unclear' && other.plan.note && !(other.to && mayAmend(input))) return other;
    }
    if (!a.events) return;
    if (!change || change === 'unclear') return change;
    const first = before(change.plan);
    // Called off while its new day waits, the plan itself is meant. Moved back, only the new day goes.
    if (!change.to) return { ...change, plan: first ?? change.plan };
    return { ...change, ...(change.to === first?.date ? { back: true } : {}) };
  };
  const bare = offAnswer(t.input);
  const answer = bare ?? (alsoCancels(t.input) ? 'yes' : undefined);
  const asked = answer && (await said(tx, t, t.source_no));
  const [asking] = asked
    ? (await tx.execute<{ reply: string | null }>(sql`select reply from turns where id=${asked.id}`)).rows
    : [];
  const open = amendAsked(asking?.reply ?? '') === 'off';
  if (bare && !open) return;
  if (asked && open) {
    if (answer === 'no') return { amend: { outcome: { kind: 'kept' }, keys: [], sources: [] } };
    // Looked up again, and it has to be word for word what was asked about.
    const now = await read(
      asked.input,
      { ...t, source_no: asked.source_no },
      new Date(asked.message_at ?? asked.received_at)
    );
    const plan = now && now !== 'unclear' && !now.to && now.plan.state === 'confirmed' ? now.plan : undefined;
    if (!plan || !asksToCancel(asking!.reply!, plan))
      return { amend: { outcome: { kind: 'gone' }, keys: [], sources: [] } };
    const { id, revision, note } = plan;
    const { outcome, keys, sources } = offPlan(plan, 'dropped');
    // What they asked to have remembered about it is over as well, and they hear that.
    const about = note ? [] : (await notesAbout(tx, id)).filter(({ only }) => only);
    const notes = [...(note ? [note.text] : []), ...about.map(({ text }) => text)];
    return {
      amend: {
        outcome: notes.length ? ({ ...outcome, notes } as AmendPlan['outcome']) : outcome,
        keys: [...keys, ...about.map(({ id }) => `note:${id}`)],
        sources: [...sources, ...about.map(({ source_no }) => source_no)],
        ...(note ? { hold: [{ id, revision }] } : { drop: { id, revision } })
      }
    };
  }
  const change = await read(t.input, t, new Date(t.message_at ?? t.received_at ?? at));
  if (!change) return;
  if (change === 'unclear') return { unclear: true };
  const { plan, to, slip } = change;
  // Said once more, it is asked once more.
  const recent = change.recent && !('again' in change);
  const back = 'back' in change;
  const en = language === 'en';
  const day = (date: string) => changeValue('date', date, language);
  // What was said in another conversation and never confirmed is not told here.
  const here = plan.conversation_id === t.conversation_id;
  if (plan.state === 'proposed')
    return {
      waiting: {
        ...{ id: plan.id, revision: plan.revision },
        ...(to && !back ? { to } : {}),
        ...(here ? { title: plan.title } : {})
      },
      notes: (await notesAbout(tx, plan.id)).map(({ id }) => id),
      sources: here ? [plan.source_no] : [],
      line: !here
        ? en
          ? 'The user speaks about a plan that waits for confirmation on the memory page, and it was changed the way they say. You do not know what it said before. Do not guess.'
          : '用户说的这件安排在记忆页上等确认，已经照这句话改好。不知道它原来写着什么，不要猜。'
        : back
          ? en
            ? `The plan “${plan.title}” stays on ${day(to!)}. The other day that waited for confirmation was taken away.`
            : `「${plan.title}」还是 ${day(to!)}，原来等确认的另一个日子已经拿掉。`
          : to
            ? en
              ? `The plan “${plan.title}” waits for the user's confirmation. It is now on ${day(to)} and still waits. Do not say that it is confirmed.`
              : `「${plan.title}」这件安排还在等用户确认，日子已经改成 ${day(to)}。不要说它已经确认。`
            : en
              ? `The plan “${plan.title}” on ${day(plan.date)} waited for the user's confirmation. It is off, and it was taken away.`
              : `「${plan.title}」（${day(plan.date)}）原来在等用户确认，现在不去了，已经拿掉。`
    };
  const { note } = plan;
  const kept = note
    ? en
      ? `What the user asked you to remember, “${note.text}”, is still kept.`
      : `用户让你记住的「${note.text}」还记着，没有停用。`
    : en
      ? `The confirmed plan “${plan.title}” on ${day(plan.date)} is still kept.`
      : `确认过的「${plan.title}」（${day(plan.date)}）还记着，没有取消。`;
  // Who is low is answered, not asked about a plan. It stays, and can still be called off on the page. Being tired is only
  // a reason not to go. Nor is anybody asked who did not say which plan they mean.
  if (!to && (recent || inDistress(t.input) || feelingIn(t.input.replace(/(?<!心)累/g, '')) === 'low'))
    return {
      unclear: true,
      sources: [plan.source_no],
      line: en
        ? `${kept} Answer how they feel first, and do not say that it was cancelled.`
        : `${kept}先回应用户的心情，不要说已经取消。`
    };
  // “家长会取消了 记一下” asks for the plan to be changed, and no note may say so next to a plan that stands.
  const request = noteRequest(t.input);
  const noted =
    request?.kind === 'note' && mayChangePlan(request.text, new Date(t.message_at ?? t.received_at ?? at), zone);
  if (!to)
    return {
      off: { ...offPlan(plan, 'off'), question: offQuestion(language, plan) },
      ...(note || noted ? { note: true } : {}),
      line: kept
    };
  // The note gets its new day once the user agrees, like everything else that is saved (MOMO-US-119).
  if (note) {
    const after = movedNote(note.text, note.at, to, note.zone);
    if (!after) return;
    const change = { target: { kind: 'note' as const, id: plan.id }, field: 'text' as const, before: note.text, after };
    const label = note.text;
    return {
      note: true,
      amend: {
        outcome: { kind: 'ask', change: { ...change, label } },
        keys: [`note:${plan.id}`],
        sources: [plan.source_no],
        write: [{ change, label, revision: plan.revision, turn: t.id, source: t.source_no, confirmed: false }]
      }
    };
  }
  if (!slip)
    return {
      sources: [plan.source_no],
      line: en
        ? `The user moves the confirmed plan “${plan.title}” to ${day(to)}. The new day waits for their confirmation on the memory page. Until then it stays on ${day(plan.date)}.`
        : `用户把确认过的「${plan.title}」改到 ${day(to)}。新的日子在记忆页上等用户确认，确认前记着的还是 ${day(plan.date)}。`
    };
  // Told wrongly: the same question as for everything else that is saved (MOMO-US-119).
  return {
    amend: (await planAmend(tx, t, a, at)) ?? {
      outcome: {
        kind: 'ask',
        change: {
          target: { kind: 'event', id: plan.id },
          field: 'date',
          label: plan.title,
          before: plan.date,
          after: to
        }
      },
      keys: [`event:${plan.id}`],
      sources: [plan.source_no],
      write: [
        {
          change: { target: { kind: 'event', id: plan.id }, field: 'date', before: plan.date, after: to },
          label: plan.title,
          revision: plan.revision,
          turn: t.id,
          source: t.source_no,
          confirmed: false
        }
      ]
    }
  };
}

// The plan that waits gets its new day, or goes. Somebody may have decided about it on the page meanwhile, and then that stands.
// Says whether it was changed.
export async function changeWaiting(tx: Transaction, t: Source, { id, revision, to }: WaitingChange, at: Date) {
  const changed = await tx.execute(
    to
      ? sql`update memory_items set proposal=proposal||jsonb_build_object('date',${to}::text),revision=revision+1
          where id=${id} and revision=${revision} and kind='event' and state='proposed'`
      : sql`update memory_items set state='rejected',proposal=null,decided_at=${at},revision=revision+1
          where id=${id} and revision=${revision} and kind='event' and state='proposed'`
  );
  if (!changed.rowCount) return false;
  if (!to) return true;
  // The plan rests on this message as well now, so it goes with either of them (MOMO-US-119).
  const key = `correction/${id}`;
  await tx.execute(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,state,subject_id,consent_version,data_version,created_at)
    values (${t.user_id},${t.id},${t.source_no},'correction',${key},'collecting',${id},${t.memory_version},${t.data_version},${at})`);
  await tx.execute(
    sql`update memory_items set state='confirmed',decided_at=${at},revision=revision+1 where kind='correction' and turn_id=${t.id} and key=${key}`
  );
  return true;
}
