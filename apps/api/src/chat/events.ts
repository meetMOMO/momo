import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { sql, type Transaction } from '@meetmomo/momo-database';
import { seats } from '@meetmomo/momo-probe/limit';
import { requireAdmission, type Engine } from './engine.js';
import { authorized, conversation, Denied, type Account, type Session } from './store.js';

// What tells an open client that something changed, never what (MOMO-US-001, 604). It then reads again with its own
// login. `change` is about the conversation it shows, `account` about what another phone or page did to the account.
const turnMs = 400;
const accountMs = 2000;
// Nothing else is sent while nothing changes. This keeps the connection open on the way, and shows that it is.
const beatMs = 15_000;
// Every open stream asks the database again and again. One account has a page or two and a phone. So that no account, and
// not all of them together, can take the database from everybody else, there are no more than this (MOMO-US-001).
const enter = seats(
  () => {
    throw new Denied(503);
  },
  20,
  200
);

// Two marks that differ after a change: the switches, the companion and whether Momo asked something (MOMO-US-308), and the
// list of conversations. Chatting alone changes neither.
async function marks(tx: Transaction, a: Account) {
  const [row] = (
    await tx.execute<{ settings: string; conversations: string }>(sql`select
      md5(concat_ws('|',a.memory,a.reflection,a.events,a.people,a.traits,a.memory_version,a.speech,a.speech_version,a.speech_target,
        a.greeting,a.greeting_version,a.greeting_quieted_at,
        (select string_agg(g.id::text,',') from greetings g
          join memory_items m on m.id=g.item_id and m.state='confirmed' and m.revision=g.item_revision
          where g.user_id=a.user_id and g.sent_at is not null and g.hidden_at is null),
        a.paused_at,a.minor_at,a.suspended_at,channel_available('replies'),a.timezone,a.onboarding,(select agent_version from relations where user_id=a.user_id))) as settings,
      (select md5(concat_ws('|',count(*),max(created_at))) from conversations where user_id=a.user_id and revoked_at is null) as conversations
      from accounts a where a.user_id=${a.user_id}`)
  ).rows;
  return { ...row!, data: a.data_version };
}

export async function follow(engine: Engine, c: Context, s: Session, id?: string) {
  // For HEAD the body is thrown away unread, and nothing would ever tell the loop below to stop.
  if (c.req.method !== 'GET') throw new Denied(404);
  const { db, commitListeners: listeners } = engine;
  // Read-only and repeated: a shared lock keeps it from queueing behind the account's other work.
  const status = (full: boolean) =>
    authorized(
      db,
      s,
      async (tx, a) => ({
        shown: id === undefined ? undefined : await conversation(tx, id),
        account: full ? JSON.stringify(await marks(tx, a)) : undefined
      }),
      'share'
    );
  const leave = enter(s.user);
  const { shown } = await status(false).catch((error: unknown) => {
    leave();
    throw error;
  });
  const response = streamSSE(c, async stream => {
    let revision = -1;
    let account = '';
    let checked = -Infinity;
    let wrote = 0;
    // Subscribe before reading so a commit during status() or writeSSE() also interrupts the wait.
    // Under the id as it is stored: the one in the address may be in capitals.
    const key = `${s.user}/${shown?.id}`;
    let change = Promise.withResolvers<void>();
    const signal = () => change.resolve();
    const unsubscribe = () => {
      const group = listeners.get(key);
      if (group?.delete(signal) && !group.size) listeners.delete(key);
      signal();
      leave();
    };
    if (id !== undefined) {
      const group = listeners.get(key) ?? new Set<() => void>();
      group.add(signal);
      listeners.set(key, group);
    }
    stream.onAbort(unsubscribe);
    try {
      while (!stream.aborted && !stream.closed) {
        const full = performance.now() - checked >= accountMs;
        if (full) checked = performance.now();
        const current = await status(full);
        requireAdmission(engine, s.user);
        // Both in one piece, so that a client which connects knows at once where it stands.
        let news = '';
        if (current.shown && current.shown.revision !== revision) {
          revision = current.shown.revision;
          news += `event: change\ndata: ${JSON.stringify({ revision })}\n\n`;
        }
        if (current.account !== undefined && current.account !== account) {
          account = current.account;
          news += `event: account\ndata: ${account}\n\n`;
        }
        if (news || performance.now() - wrote >= beatMs) {
          await stream.write(news || ': \n\n');
          wrote = performance.now();
        }
        const timer = setTimeout(signal, id === undefined ? accountMs : turnMs);
        await change.promise;
        clearTimeout(timer);
        change = Promise.withResolvers<void>();
      }
    } catch {
      if (!stream.aborted) await stream.writeSSE({ event: 'unavailable', data: '{}' });
    } finally {
      unsubscribe();
    }
  });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
