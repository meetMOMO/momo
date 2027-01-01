import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Channels } from '@meetmomo/momo-contract';
import { openingCopy } from '@meetmomo/momo-wording';
import { useUiLanguage } from './i18n';

// MOMO-US-308: what Momo asked first, as one line at the top of the chat. It never takes focus, never makes a sound and
// never touches the draft.
export type Opening = Pick<Channels['inbox'][number], 'id' | 'body'>;
// Somebody who stopped typing for this long is not in the middle of a sentence.
const quietMs = 5000;

// It waits for a quiet moment before it appears. From then on it stays where it is, also while the user types again.
export function useQuietMoment(id: string | undefined, busy: boolean, draft: string) {
  const [shown, setShown] = useState<string>();
  useEffect(() => {
    if (!id || busy || shown === id) return;
    const timer = setTimeout(() => setShown(id), draft ? quietMs : 0);
    return () => clearTimeout(timer);
  }, [id, busy, draft, shown]);
  return !!id && shown === id;
}

export function OpeningCard({
  opening,
  answer,
  dismiss,
  stop
}: {
  opening: Opening;
  answer: () => void;
  dismiss: () => void;
  stop: () => void;
}) {
  const language = useUiLanguage();
  const text = openingCopy[language];
  return (
    <section className="opening-card" aria-label={text.label} lang={language}>
      <p role="status">{opening.body}</p>
      <div>
        <button type="button" className="primary" onClick={answer}>
          {text.answer}
        </button>
        <button type="button" onClick={dismiss}>
          {text.dismiss}
        </button>
        <button type="button" onClick={stop}>
          {text.stop}
        </button>
      </div>
    </section>
  );
}

// Above the message box: the next message is the answer to this.
export function Answering({ opening, cancel }: { opening: Opening; cancel: () => void }) {
  const text = openingCopy[useUiLanguage()];
  return (
    <div className="answering">
      <span>
        {text.answering}：{opening.body}
      </span>
      <button type="button" aria-label={text.cancel} title={text.cancel} onClick={cancel}>
        <X size={15} />
      </button>
    </div>
  );
}
