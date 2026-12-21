import { useId, useState } from 'react';
import { MessageSquareWarning, X } from 'lucide-react';
import {
  feedbackCategories,
  feedbackNoteLimit,
  type FeedbackCategory,
  type Kind,
  type ReplyFeedback
} from '@meetmomo/momo-contract';
import { api, RequestError } from './chat-api';
import { feedbackCopy } from './feedback-copy';
import { fill } from './protection-notice';
import type { UiLanguage } from './i18n';

// One-tap feedback on a delivered reply (MOMO-US-012). Choosing a category sends it at once: no dialog, no page
// change, nothing in the composer is touched. It sends only the category and the note the user typed here, never
// the message or the reply. On a safety notice the one option files an appeal.
export function FeedbackControl({
  replyId,
  kind,
  initial,
  language,
  expire
}: {
  replyId: string;
  kind: Kind;
  initial?: ReplyFeedback;
  language: UiLanguage;
  expire?: () => void;
}) {
  const text = feedbackCopy[language];
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'withdrawn' | keyof typeof text.errors>();
  const [note, setNote] = useState(initial?.note ?? '');
  const [improve, setImprove] = useState(initial?.improve ?? false);
  const notice = kind !== 'normal';
  const path = `/replies/${replyId}/feedback`;

  async function send(body: { category: FeedbackCategory; note?: string; improve?: boolean }) {
    if (busy) return;
    setBusy(true);
    setStatus(undefined);
    try {
      const next = await api<ReplyFeedback>(path, 'PUT', body);
      setSaved(next);
      setNote(next.note ?? '');
      setImprove(next.improve);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) expire?.();
      else setStatus(e instanceof RequestError && e.status === 404 ? 'missing' : 'failed');
    } finally {
      setBusy(false);
    }
  }
  async function withdraw() {
    if (busy) return;
    setBusy(true);
    setStatus(undefined);
    try {
      await api<void>(path, 'DELETE');
      setSaved(undefined);
      setNote('');
      setImprove(false);
      setStatus('withdrawn');
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) expire?.();
      else setStatus(e instanceof RequestError && e.status === 404 ? 'missing' : 'failed');
    } finally {
      setBusy(false);
    }
  }
  // A category pick keeps the note and the consent already saved with it.
  const pick = (category: FeedbackCategory) =>
    send(saved?.note ? { category, note: saved.note, improve: saved.improve } : { category });
  const trimmed = note.trim();
  const dirty = saved !== undefined && trimmed !== (saved.note ?? '');
  // Changing only the consent on a saved note takes effect at once, so withdrawing it needs no second step.
  function toggleImprove(checked: boolean) {
    setImprove(checked);
    if (saved && !dirty && saved.note) void send({ category: saved.category, note: saved.note, improve: checked });
  }

  const label = saved ? text.categories[saved.category] : undefined;
  return (
    <div className="reply-feedback" data-open={open} data-saved={saved ? saved.category : undefined}>
      <button
        type="button"
        className="feedback-toggle"
        aria-expanded={open}
        aria-controls={panel}
        title={open ? text.close : text.open}
        onClick={() => setOpen(value => !value)}
      >
        <MessageSquareWarning size={15} aria-hidden="true" />
        <span>{label ?? (open ? text.close : text.open)}</span>
      </button>
      <div id={panel} hidden={!open} role="group" aria-label={notice ? text.appeal.group : text.group}>
        <p className="feedback-question">{notice ? text.appeal.group : text.group}</p>
        <div className="feedback-choices">
          {(notice ? (['inappropriate'] as const) : feedbackCategories).map(category => (
            <button
              key={category}
              type="button"
              disabled={busy}
              aria-pressed={saved?.category === category}
              data-category={category}
              onClick={() => void pick(category)}
            >
              {notice ? text.appeal.option : text.categories[category]}
            </button>
          ))}
          {saved && (
            <button type="button" className="feedback-withdraw" disabled={busy} onClick={() => void withdraw()}>
              <X size={14} aria-hidden="true" />
              {notice ? text.appeal.withdraw : text.withdraw}
            </button>
          )}
        </div>
        {notice && !saved && <p className="feedback-hint">{text.appeal.hint}</p>}
        <p className="feedback-status" role="status">
          {status === 'withdrawn'
            ? text.withdrawn
            : status
              ? text.errors[status]
              : saved
                ? notice
                  ? fill(text.appeal.saved, { id: saved.id.slice(0, 8).toUpperCase() })
                  : fill(text.saved, { category: label ?? '' })
                : ''}
        </p>
        {saved && !notice && (
          <div className="feedback-note">
            <label>
              {text.note}
              <textarea
                name="feedback-note"
                rows={2}
                maxLength={feedbackNoteLimit}
                value={note}
                disabled={busy}
                onChange={event => setNote(event.target.value)}
              />
            </label>
            <p className="feedback-hint">{fill(text.noteHint, { limit: feedbackNoteLimit })}</p>
            <label className="feedback-improve">
              <input
                type="checkbox"
                name="feedback-improve"
                checked={improve}
                disabled={busy || !trimmed}
                onChange={event => toggleImprove(event.target.checked)}
              />
              {text.improve}
            </label>
            <p className="feedback-hint">{text.improveHint}</p>
            <button
              type="button"
              className="feedback-save"
              disabled={busy || !trimmed || (!dirty && improve === saved.improve)}
              onClick={() => void send({ category: saved.category, note: trimmed, improve })}
            >
              {text.saveNote}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
