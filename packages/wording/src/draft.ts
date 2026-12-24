import type { History } from '@meetmomo/momo-contract';

export type Draft = {
  text: string;
  dataVersion?: number;
  retry?: { client_message_id: string; input: string };
  replaced?: string;
};

export function messageForDraft({ text, retry }: Draft) {
  return retry?.input === text ? retry : { client_message_id: crypto.randomUUID(), input: text };
}

// A request can reach the server even if the response was lost while switching conversations.
export function reconcileDraft(draft: Draft, history: History): Draft | undefined {
  if (draft.dataVersion !== undefined && draft.dataVersion !== history.dataVersion) return;
  const { retry } = draft;
  if (retry) {
    const matches = (turn: { client_message_id: string }) => turn.client_message_id === retry.client_message_id;
    if (history.pending.some(matches) || history.replies.some(matches)) {
      if (draft.text === retry.input) return;
      return {
        text: draft.text,
        dataVersion: history.dataVersion,
        replaced: draft.replaced === retry.input ? undefined : draft.replaced
      };
    }
  }
  return draft.dataVersion === undefined ? { ...draft, dataVersion: history.dataVersion } : draft;
}
