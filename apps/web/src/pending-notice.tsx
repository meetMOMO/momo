import { reviewKinds, type PendingReview, type ReviewKind } from '@meetmomo/momo-contract';
import { useUiLanguage } from './i18n';

// MOMO-US-113: a quiet line in the chat page that says how many memory suggestions wait for the user, by category.
// It never shows what a suggestion says, never takes focus and has no timer: it is there while something waits and
// gone once nothing does. The memory panel is where the user reads the source and decides.
const copy = {
  'zh-CN': {
    label: '等你确认的记忆',
    summary: (n: number) => `有 ${n} 项记忆等你确认`,
    kinds: { event: '经历', habit: '交流习惯', person: '身边的人', trait: '生活习惯', told: '设备上听到的' },
    count: (kind: string, n: number) => `${kind} ${n} 项`
  },
  en: {
    label: 'Memories waiting for you',
    summary: (n: number) =>
      n === 1 ? '1 memory waits for your confirmation' : `${n} memories wait for your confirmation`,
    kinds: { event: 'Plans', habit: 'Conversation habits', person: 'People', trait: 'Habits', told: 'Heard by a device' },
    count: (kind: string, n: number) => `${kind} ${n}`
  }
} as const;
export { copy as pendingCopy };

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
  const text = copy[language];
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
