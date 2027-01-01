import { useCallback, useEffect, useRef, useState } from 'react';
import type { History, Reply } from '@meetmomo/momo-contract';
import { silentSeconds, type PetState, type PetTone } from './moods';

// A tone this page does not know yet counts as none. A notice or a call for help has none either and gets soft eyes.
const toneOf = ({ kind, tone }: Reply): PetTone | undefined =>
  kind !== 'normal' ? 'gentle' : tone === 'warm' || tone === 'bright' || tone === 'gentle' ? tone : undefined;

// What the pet does, from what the conversation does (MOMO-US-608).
export function usePetState(
  history: History | undefined,
  now: {
    waiting: boolean;
    listening: boolean;
    // A reply is being read aloud.
    reading: boolean;
    // New replies are read aloud, so the mouth waits for the sound.
    aloud: boolean;
    calling: boolean;
  }
): PetState & { ready: boolean; notice?: string; said?: string } {
  const [fresh, setFresh] = useState<Reply>();
  // The page has to show whatever is not an ordinary reply, also when the conversation is closed.
  const [notice, setNotice] = useState<string>();
  // Its last words in a call, for the bubble that stands in for the conversation.
  const [said, setSaid] = useState<string>();
  const [mouthing, setMouthing] = useState(false);
  const loaded = !!history;
  const last = history?.replies.at(-1);
  const latest = useRef({ replies: history?.replies, ...now });
  latest.current = { replies: history?.replies, ...now };
  // Undefined until the conversation was read once: nothing in it is new then. After something was deleted it is read
  // from the start again, and what is left is not new either.
  const seen = useRef<Set<string>>(undefined);
  useEffect(() => {
    if (now.calling) setSaid(undefined);
  }, [now.calling]);
  useEffect(() => {
    if (!said || now.calling || now.reading) return;
    // Its goodbye ends the call and still has to be read.
    const timer = setTimeout(() => setSaid(undefined), 8000);
    return () => clearTimeout(timer);
  }, [said, now.calling, now.reading]);
  useEffect(() => {
    const { replies, aloud, calling } = latest.current;
    if (!loaded || !replies) return;
    const before = seen.current;
    // What stands after the last one seen. Older messages can be put in above it at any time.
    const news = replies.slice(replies.findLastIndex(({ reply_id }) => before?.has(reply_id)) + 1);
    seen.current = new Set([...(before ?? []), ...news.map(({ reply_id }) => reply_id)]);
    const reply = news.at(-1);
    if (!before || !reply) return;
    setFresh(reply);
    const unusual = news.findLast(({ kind }) => kind !== 'normal');
    if (unusual) setNotice(unusual.reply_id);
    // Anything but an ordinary reply opens the conversation and is read there in full.
    if (calling) setSaid(reply.kind === 'normal' ? reply.reply_id : undefined);
    if (reply.kind !== 'normal' || aloud) return;
    setMouthing(true);
    const timer = setTimeout(() => setMouthing(false), silentSeconds(reply.reply) * 1000);
    return () => {
      clearTimeout(timer);
      setMouthing(false);
    };
  }, [loaded, last?.reply_id]);
  // Of an old conversation only a call for help still shows on its face.
  const tone = last && (last.reply_id === fresh?.reply_id || last.kind !== 'normal') ? toneOf(last) : undefined;
  // Looked up each time: words that were deleted meanwhile leave the bubble too.
  const about = { ready: loaded, notice, said: history?.replies.find(({ reply_id }) => reply_id === said)?.reply };
  if (now.reading) return { doing: 'speak', tone, ...about };
  if (now.waiting) return { doing: 'think', ...about };
  if (now.listening) return { doing: 'listen', ...about };
  return { doing: mouthing ? 'speak' : 'idle', tone, ...about };
}

// What this browser remembers about the pet. Where nothing can be kept, every start is like the first.
export function recall(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Then it is forgotten.
  }
}

const openKey = 'momo.pet.open';
// Whether the conversation is open above the pet in its window. It is remembered, so that the cat can sit alone on a
// desktop after a restart too. A press on the cat opens it again.
export function usePetOpen() {
  const [open, setOpen] = useState(() => recall(openKey) !== 'no');
  // For something that has to be seen, or a call. What the person chose for the next start stays as it is.
  const show = useCallback((open = true) => setOpen(open), []);
  return [
    open,
    (next: boolean) => {
      setOpen(next);
      keep(openKey, next ? 'yes' : 'no');
    },
    show
  ] as const;
}

const shownKey = 'momo.pet.shown';
// Whether the cat sits on the chat page. Only for those who asked for it: the 3D part is large.
export function usePetShown() {
  const [shown, setShown] = useState(() => recall(shownKey) === 'yes');
  return [
    shown,
    (next: boolean) => {
      setShown(next);
      keep(shownKey, next ? 'yes' : 'no');
    }
  ] as const;
}
