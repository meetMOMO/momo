import { sql } from 'drizzle-orm';
import {
  chosenThing,
  inDistress,
  matchingNotes,
  noteLimit,
  noteProblem,
  noteRequest,
  proposals,
  sameNote,
  thingsSaid,
  type NoteOutcome,
  type StoredNote
} from '@meetmomo/momo-core';
import type { MemoryNote, NoteSaved } from '@meetmomo/momo-contract';
import type { Transaction } from './index.js';
import { memoryList, type Source } from './memory.js';
import { iso } from './time.js';
import { dropWaiting } from './understanding.js';

// MOMO-US-115: what the user asked to have remembered. One row of memory_items per thing, with the message it was said
// in as its source, so forgetting, exporting and restoring go the way of every other kind. One whose message was deleted
// while a version ran that does not know notes is left out until the sweep takes it (`memory_left_over`). `stored`: also
// while long-term memory is off. Only the export asks for that.
export async function noteList(tx: Transaction, stored = false): Promise<MemoryNote[]> {
  return (
    await tx.execute<
      MemoryNote & { held: boolean; corrected: number[] | null }
    >(sql`select m.id,m.value as text,m.revision,m.source_no,t.conversation_id,m.created_at,m.decided_at as edited_at,m.state='held' as held,
      (select array_agg(c.source_no order by c.source_no) from memory_items c where c.subject_id=m.id and c.kind='correction' and c.state='confirmed') as corrected
      from memory_items m join turns t on t.id=m.turn_id join accounts a on a.user_id=m.user_id
      where m.kind='note' and (a.memory or ${stored}) and a.deleted_at is null and m.id not in (select id from memory_left_over)
      order by m.created_at desc,m.source_no desc,m.key`)
  ).rows.map(({ held, corrected, ...note }) => ({
    ...note,
    created_at: iso(note.created_at),
    edited_at: iso(note.edited_at),
    ...(corrected ? { sources: [note.source_no, ...corrected] } : {}),
    ...(held ? { held } : {})
  }));
}
// What a reply may use. One that is out of use waits for the user on the memory page (MOMO-US-119).
export const storedNotes = (notes: readonly MemoryNote[]): StoredNote[] =>
  notes
    .filter(({ held }) => !held)
    .map(({ id, text, source_no, created_at }) => ({ id, text, source: source_no, at: new Date(created_at) }));
// The notes this message is about, best match first.
export async function notesFor(tx: Transaction, input: string, limit: number) {
  return matchingNotes(input, storedNotes(await noteList(tx))).slice(0, limit);
}

// A thing to keep and the message it was said in. `asked`: the one whose reply asked which of several to keep.
export type NewNote = { text: string; turn: string; source: number; asked?: string };
export type NotePlan = {
  outcome: NoteOutcome;
  keep: NewNote[];
  // Notes the reply repeats although it keeps nothing new. It goes when they are forgotten, and its words leave the
  // history when they are reworded.
  rests?: { keys: string[]; sources: number[] };
  // Everything asked for has a place of its own already, such as a name. These words are read by those rules.
  facts?: string;
};

// The user's last message in this conversation, under the same consent and data versions.
export async function said(tx: Transaction, t: Source, before: number) {
  return (
    await tx.execute<{ id: string; input: string; source_no: number; received_at: string; message_at: string | null }>(
      sql`select id,input,source_no,received_at,message_at from turns where user_id=${t.user_id} and conversation_id=${t.conversation_id} and state='committed' and kind='normal'
        and removed_at is null and memory_version=${t.memory_version} and data_version=${t.data_version} and source_no<${before} order by source_no desc limit 1`
    )
  ).rows[0];
}

// What to do about “帮我记住…”, or nothing when the message is not that. Read only: `keepNotes` writes on commit.
export async function planNote(tx: Transaction, t: Source, enabled: boolean, at: Date): Promise<NotePlan | undefined> {
  const request = noteRequest(t.input);
  const none = (kind: 'off' | 'sensitive' | 'rules' | 'manner' | 'remind' | 'long' | 'full' | 'nothing'): NotePlan => ({
    outcome: { kind },
    keep: []
  });
  // The answer to “which one”, right after it was asked. “第一件” means nothing anywhere else.
  const chosen = async (): Promise<NewNote[] | undefined> => {
    if (!enabled || !chosenThing(t.input, 5)) return;
    const asked = await said(tx, t, t.source_no);
    if (!asked || noteRequest(asked.input)?.kind !== 'previous') return;
    const before = await said(tx, t, asked.source_no);
    const list = before ? thingsSaid(before.input) : [];
    return list.length > 1
      ? chosenThing(t.input, list.length)?.map(i => ({
          text: list[i]!,
          turn: before!.id,
          source: before!.source_no,
          asked: asked.id
        }))
      : undefined;
  };
  // Those of these words that are kept already.
  const known = (notes: readonly MemoryNote[], texts: readonly string[]) => {
    const same = storedNotes(notes).filter(note => texts.some(text => sameNote(note.text, text)));
    return same.length
      ? { rests: { keys: same.map(({ id }) => `note:${id}`), sources: same.map(({ source }) => source) } }
      : {};
  };
  let things = await chosen();
  if (!things && request?.kind === 'note') things = [{ text: request.text, turn: t.id, source: t.source_no }];
  else if (!things && request?.kind === 'previous') {
    if (!enabled) return none('off');
    const before = await said(tx, t, t.source_no);
    const list = before ? thingsSaid(before.input) : [];
    // “帮我记住这个” after a goodbye: how to phrase a request is no answer to that, so the reply model reads it.
    if (before && inDistress(before.input)) return;
    if (!before || !list.length) return none('nothing');
    if (list.length > 1)
      return { outcome: { kind: 'which', texts: list }, keep: [], ...known(await noteList(tx), list) };
    things = [{ text: list[0]!, turn: before.id, source: before.source_no }];
  }
  if (!things)
    return request && request.kind !== 'note' && request.kind !== 'previous' ? none(request.kind) : undefined;
  for (const { text } of things) {
    const problem = noteProblem(text);
    if (problem) return none(problem);
  }
  if (!enabled) return none('off');
  // “帮我记住我叫小林” is a name, and a second copy as a note would still say the old one after a change. “我的全名是王雷” is a
  // note when the name on record is another one.
  const words = things.map(({ text }) => text);
  if (things.length === 1) {
    const parts = words[0]!.split(/[,，。.;；]/).filter(part => part.trim());
    const name = (await memoryList(tx, at)).find(f => f.fact_key === 'name' && f.active)?.value;
    const isFact = (part: string) =>
      proposals(part, at, undefined, undefined, undefined, undefined, name).some(fact => fact.value !== null);
    if (parts.every(isFact))
      return { outcome: { kind: 'kept', texts: words, first: false }, keep: [], facts: words[0]! };
  }
  const notes = await noteList(tx);
  const fresh = things.filter(({ text }) => !notes.some(note => !note.held && sameNote(note.text, text)));
  if (!fresh.length) return { outcome: { kind: 'known', texts: words }, keep: [], ...known(notes, words) };
  if (notes.length + fresh.length > noteLimit) return none('full');
  return { outcome: { kind: 'kept', texts: fresh.map(({ text }) => text), first: !notes.length }, keep: fresh };
}
// The ids of what was kept. `undefined` when something else took the last places meanwhile.
export async function keepNotes(tx: Transaction, t: Source, keep: readonly NewNote[], at: Date) {
  const ids: string[] = [];
  for (const { text, turn, source, asked } of keep) {
    // One message can hold several things, asked for one at a time.
    const [row] = (
      await tx.execute<{
        id: string;
      }>(sql`insert into memory_items(user_id,turn_id,source_no,kind,key,value,state,consent_version,data_version,created_at)
        select ${t.user_id},${turn},${source},'note','note/'||(select count(*) from memory_items where user_id=${t.user_id} and kind='note' and turn_id=${turn}),
          ${text},'kept',${t.memory_version},${t.data_version},${at}
        where (select count(*) from memory_items where user_id=${t.user_id} and kind='note')<${noteLimit}
        on conflict do nothing returning id`)
    ).rows;
    if (!row) return;
    ids.push(row.id);
    // The question before it named the thing too.
    if (asked)
      await tx.execute(
        sql`update turns set used_keys=array_append(used_keys,${`note:${row.id}`}) where id=${asked} and user_id=${t.user_id} and state='committed'`
      );
  }
  return ids;
}

// A rewording from the memory page. The same limits apply as when it is said. `undefined`: the page showed an old state.
export async function rewordNote(
  tx: Transaction,
  a: { memory: boolean },
  id: string,
  revision: number,
  text: string,
  at: Date
): Promise<NoteSaved | undefined> {
  if (!a.memory) return;
  const notes = await noteList(tx);
  const note = notes.find(n => n.id === id);
  if (!note || note.revision !== revision) return;
  const refused = noteProblem(text) ?? (notes.some(n => n.id !== id && sameNote(n.text, text)) ? 'known' : undefined);
  if (refused) return { id, text: note.text, revision, refused };
  const [row] = (
    await tx.execute<{ revision: number }>(
      sql`update memory_items set value=${text},state='kept',decided_at=${at},revision=revision+1 where id=${id} and kind='note' and revision=${revision} returning revision`
    )
  ).rows;
  if (!row) return;
  await dropWaiting(tx, [id]);
  return { id, text, revision: row.revision };
}
// Messages that still carry the words from before a rewording: where it was said, and replies that used it until then,
// also one that was being written at that moment. They stay in the conversation for the user to read and out of what the
// model is given.
export async function staleNotes(tx: Transaction, conversation: string) {
  return new Set(
    (
      await tx.execute<{
        source_no: number;
      }>(sql`select t.source_no from turns t join memory_items m on m.user_id=t.user_id and m.kind='note' and m.revision>0
        where t.conversation_id=${conversation} and (t.id=m.turn_id or (('note:'||m.id)=any(t.used_keys) and t.received_at<=m.decided_at))`)
    ).rows.map(row => row.source_no)
  );
}
