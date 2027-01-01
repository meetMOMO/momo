import { reviewKinds, type PendingReview, type ReviewKind } from '@meetmomo/momo-contract';
import { pendingCopy } from '@meetmomo/momo-wording';
import { useUiLanguage } from './i18n';

// MOMO-US-113: a quiet line in the chat page that says how many memory suggestions wait for the user, by category.
// It never shows what a suggestion says, never takes focus and has no timer: it is there while something waits and
// gone once nothing does. The memory panel is where the user reads the source and decides.
export { pendingCopy };

export const candidateElementId = (id: string) => `pending-${id}`;

// Moves into the memory panel: to its top, or on to one part of it as soon as that is there. The memory may still have to be
// read, and until then the focus must not stay on what the panel covers on a phone. There the panel also slides in first,
// and a hidden element cannot take focus. So it keeps trying, and returns a function that stops it.
export function revealElement(id?: string) {
  let timer = 0;
  let inside = false;
  const step = () => {
    const panel = document.getElementById('memory-inspector');
    // Whoever went on to something else meanwhile is not called back.
    if (inside && document.activeElement !== panel) return;
    panel?.focus({ preventScroll: true });
    inside = !!panel && document.activeElement === panel;
    if (inside && !id) return panel!.scrollTo(0, 0);
    const target = inside && document.getElementById(id!);
    if (target) {
      // Not while the panel is busy, which disables what is in it.
      target.focus({ preventScroll: true });
      if (document.activeElement === target) return target.scrollIntoView({ block: 'center' });
    }
    timer = window.setTimeout(step, 50);
  };
  timer = window.setTimeout(step);
  return () => window.clearTimeout(timer);
}

export function PendingNotice({ pending, open }: { pending: PendingReview; open: (id: string) => void }) {
  const language = useUiLanguage();
  const text = pendingCopy[language];
  if (pending.total === 0) return null;
  return (
    <nav className="pending-notice" aria-label={text.label} lang={language} data-total={pending.total}>
      <span>{text.summary(pending.total)}</span>
      <span className="pending-kinds">
        {reviewKinds.map((kind: ReviewKind) => {
          const { count, first } = pending.kinds[kind];
          return count > 0 && first ? (
            <button type="button" key={kind} data-kind={kind} onClick={() => open(first)}>
              {text.count(text.kinds[kind], count)}
            </button>
          ) : null;
        })}
      </span>
    </nav>
  );
}
