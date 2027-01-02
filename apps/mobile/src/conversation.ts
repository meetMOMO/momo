import type { History, Reply, ReplyFeedback } from '@meetmomo/momo-contract';
import { messageForDraft, reconcileDraft, type Draft } from '@meetmomo/momo-wording';
import { Failure, told, type Client } from './client.ts';
import { follow, type Marks } from './events.ts';

// One conversation as it is shown (MOMO-US-611). What was said lives in memory only and is read again from the server.
// Of all that a user types, only what was not sent yet is kept, in the system's safe storage.
export type DraftBox = {
  read(id: string): Promise<Draft | undefined>;
  write(id: string, draft?: Draft): Promise<void>;
};
export type View = {
  replies: Reply[];
  // The ones that just came, after all from before were read. Each page that is read says it anew.
  arrived: Reply[];
  pending: History['pending'];
  // Undefined until the first answer.
  dataVersion?: number;
  draft: Draft;
  sending: boolean;
  online: boolean;
  // `removed`: it was deleted, here or somewhere else.
  removed: boolean;
  problem?: Failure;
};
const empty: Draft = { text: '' };

export type Conversation = ReturnType<typeof openConversation>;
export function openConversation(client: Client, id: string, box: DraftBox, account?: (marks: Marks) => void) {
  const path = `/conversations/${id}`;
  let view: View = {
    replies: [],
    arrived: [],
    pending: [],
    draft: empty,
    sending: false,
    online: true,
    removed: false
  };
  let cursor = 0;
  // Where the page began that each reply came with, to read it once more.
  const pages = new Map<string, number>();
  // Whether everything from before is here.
  let whole = false;
  let reading: Promise<void> | undefined;
  let again = false;
  let leave: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const show = (change: Partial<View>) => {
    view = { ...view, ...change };
    for (const listener of listeners) listener();
  };
  const keepDraft = (draft: Draft) => {
    show({ draft });
    void box.write(id, draft.text ? draft : undefined).catch(() => {});
  };
  const restored = box.read(id).then(
    draft => {
      // Typed meanwhile: that is newer.
      if (draft && !view.draft.text) show({ draft });
    },
    () => {}
  );

  function read(): Promise<void> {
    if (reading) {
      again = true;
      return reading;
    }
    reading = (async () => {
      await restored;
      do {
        again = false;
        const page = await client.call<History>('GET', `${path}/turns?after=${cursor}`);
        if (view.dataVersion !== undefined && view.dataVersion !== page.dataVersion) {
          // Something was deleted, so nothing of what is shown may stay.
          cursor = 0;
          whole = false;
          show({ replies: [], arrived: [], pending: [], dataVersion: page.dataVersion });
          again = true;
          continue;
        }
        const began = cursor;
        cursor = page.cursor;
        const known = new Set(view.replies.map(({ reply_id }) => reply_id));
        const fresh = page.replies.filter(({ reply_id }) => !known.has(reply_id));
        for (const { reply_id } of fresh) pages.set(reply_id, began);
        const draft = view.draft.text ? reconcileDraft(view.draft, page) : view.draft;
        const arrived = whole ? fresh : [];
        whole = !page.more;
        show({
          replies: [...view.replies, ...fresh],
          arrived,
          pending: page.pending,
          dataVersion: page.dataVersion,
          online: true,
          problem: undefined
        });
        // Found on the server, so it was sent after all.
        if (draft !== view.draft) keepDraft(draft ?? empty);
        if (page.more) again = true;
      } while (again);
    })()
      .catch(failed)
      .finally(() => (reading = undefined));
    return reading;
  }
  function failed(error: unknown) {
    if (!(error instanceof Failure)) {
      show({ problem: told(error) });
      throw error;
    }
    if (error.code === 'not_found') {
      void box.write(id).catch(() => {});
      show({ removed: true, replies: [], arrived: [], pending: [], draft: empty });
    } else if (error.code === 'offline') show({ online: false });
    else show({ problem: error });
  }

  // What somebody said about a reply, or took back (MOMO-US-012).
  const said = (id: string) => view.replies.find(({ reply_id }) => reply_id === id)?.feedback;
  const rate = (id: string, feedback?: ReplyFeedback) =>
    show({ replies: view.replies.map(reply => (reply.reply_id === id ? { ...reply, feedback } : reply)) });

  return {
    id,
    get: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read,
    // While the app is in front. A phone in a pocket does not listen.
    enter() {
      leave?.();
      void read();
      leave = follow(client, `${path}/events`, {
        news: news => (news.type === 'change' ? void read() : account?.(news.marks)),
        online: online => {
          if (online !== view.online) show({ online });
        },
        failed
      });
    },
    leave() {
      leave?.();
      leave = undefined;
    },
    type(text: string) {
      if (!view.sending) keepDraft({ ...view.draft, text, dataVersion: view.dataVersion });
    },
    rate,
    // The same as the server has it now. No event tells that it was changed or taken back on the web page.
    async rated(id: string) {
      const before = said(id);
      const { replies } = await client.call<History>('GET', `${path}/turns?after=${pages.get(id) ?? 0}`);
      const there = replies.find(({ reply_id }) => reply_id === id);
      if (!there) throw new Failure('not_found', false);
      // Unless it was changed here meanwhile, which is newer.
      if (said(id) === before) rate(id, there.feedback);
      return there.feedback;
    },
    async send(): Promise<string | undefined> {
      if (view.sending || !view.draft.text.trim() || view.dataVersion === undefined) return;
      // The same text goes out again under the same number, so it is never kept twice.
      const message = messageForDraft(view.draft);
      keepDraft({ ...view.draft, retry: message });
      show({ sending: true, problem: undefined });
      try {
        await client.call('POST', `${path}/turns`, message);
        keepDraft(empty);
        await read();
        return message.client_message_id;
      } catch (error) {
        failed(error);
        // Nobody knows whether it arrived. The history does.
        if (error instanceof Failure && error.retry && !view.removed) {
          show({ problem: error });
          await read();
          if (view.draft.text) show({ problem: error });
        }
        return;
      } finally {
        show({ sending: false });
      }
    },
    cancel: (message: string) => client.call('DELETE', `${path}/turns/${message}`).then(read, failed),
    resume: (message: string) => client.call('POST', `${path}/turns/${message}/resume`).then(read, failed)
  };
}
