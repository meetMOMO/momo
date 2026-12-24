import { reviewKinds, type PendingReview, type ReviewKind } from '@meetmomo/momo-contract';
import { pendingCopy } from '@meetmomo/momo-wording';
import { useUiLanguage } from './i18n';

// MOMO-US-113: a quiet line in the chat page that says how many memory suggestions wait for the user, by category.
// It never shows what a suggestion says, never takes focus and has no timer: it is there while something waits and
// gone once nothing does. The memory panel is where the user reads the source and decides.
export { pendingCopy };

export const candidateElementId = (id: string) => `pending-${id}`;

// Moves to the suggestion and focuses it. On narrow screens the panel slides in first and a hidden element cannot take
// focus, so keep trying for a few frames. Returns a function that stops trying.
export function revealCandidate(id: string, frames = 30) {
  let frame = 0;
  let left = frames;
  const step = () => {
    const target = document.getElementById(candidateElementId(id));
    if (target) {
      target.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
      if (document.activeElement === target) return;
    }
    if (--left > 0) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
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
