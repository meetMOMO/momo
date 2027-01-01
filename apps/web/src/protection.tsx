import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  complaintCategories,
  complaintKinds,
  protection,
  stopAppeals,
  type ComplaintCategory,
  type ComplaintKind,
  type ComplaintReceipt,
  type ComplaintRecord,
  type StopReason
} from '@meetmomo/momo-contract';
import { contactCopy, day } from '@meetmomo/momo-wording';
import { api, limit, localChat, post, RequestError, unanswered } from './chat-api';
import { Modal } from './overlays';
import { fill } from './protection-notice';
import { protectionCopy } from './protection-copy';
import { check, touch, type RestRecord } from './rest-reminder';
import type { UiLanguage } from './i18n';

// User protection (MOMO-US-013): the complaint and exit panel, and the clock behind the rest reminder. The notice and
// the reminder text are in protection-notice.tsx. None of them blocks the chat, and none reads what was said.

// What somebody wrote but has not sent. `about`: the stop it was written under.
export type ComplaintDraft = {
  kind: ComplaintKind;
  category: ComplaintCategory;
  text: string;
  about?: ComplaintCategory;
};

export function ProtectionPanel({
  language,
  stopped,
  saved,
  keep,
  expire,
  close,
  contact,
  logout,
  deleteData
}: {
  language: UiLanguage;
  // Why the replies are stopped. An appeal against that is what the panel starts with (AC6).
  stopped?: StopReason;
  // Escape closes the panel at once, so the page keeps what was written until it is sent (MOMO-US-505).
  saved?: ComplaintDraft;
  keep: (draft?: ComplaintDraft) => void;
  expire: () => void;
  close: () => void;
  // Opens the emergency contact, for whoever gave one at signup (MOMO-US-404).
  contact?: () => void;
  logout: () => void;
  deleteData: () => void;
}) {
  const text = protectionCopy[language].panel;
  const about = stopped && stopAppeals[stopped];
  const [form, setForm] = useState<ComplaintDraft>(() => ({
    kind: about ? 'appeal' : 'complaint',
    category: about ?? 'content',
    about,
    // Written before the replies stopped, or started again: the words stay, and what they are about is chosen anew.
    ...(saved?.about === about ? saved : undefined),
    text: saved?.text ?? ''
  }));
  const { kind, category, text: body } = form;
  function write(change: Partial<ComplaintDraft>) {
    const next = { ...form, ...change };
    setForm(next);
    keep(next.text.trim() ? next : undefined);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof text.errors>();
  const [receipt, setReceipt] = useState<ComplaintReceipt>();
  const [filed, setFiled] = useState<ComplaintRecord[] | 'missed'>();
  const reading = useRef<{ end: () => void }>(undefined);
  async function load() {
    reading.current?.end();
    const answer = (reading.current = limit(20_000));
    try {
      setFiled(await api<ComplaintRecord[]>('/complaints', 'GET', undefined, answer.signal));
    } catch (e) {
      if (reading.current !== answer) return;
      if (e instanceof RequestError && e.status === 401) expire();
      else setFiled('missed');
    } finally {
      answer.end();
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setReceipt(undefined);
    try {
      const done = await post<ComplaintReceipt>('/complaints', { kind, category, text: body });
      setReceipt(done);
      write({ text: '' });
      void load();
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire();
      if (unanswered(e)) {
        // It may have arrived, and has no number that a second try could repeat. Only the list can tell, and the one from
        // before would tell wrong.
        setFiled(undefined);
        void load();
        return setError('unsure');
      }
      setError(
        e instanceof RequestError && e.status === 429
          ? 'limited'
          : e instanceof RequestError && e.status === 400
            ? 'invalid'
            : 'unavailable'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      className="agent-panel protection-panel"
      aria-labelledby="protection-title"
      aria-describedby="protection-intro"
      busy={busy}
      close={close}
    >
      <form onSubmit={submit}>
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="26" />
          <h2 id="protection-title">{text.title}</h2>
          <button type="button" aria-label={text.close} disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <fieldset className="agent-body" disabled={busy}>
          <p id="protection-intro">{text.intro}</p>
          {localChat && <p className="protection-local">{text.localNote}</p>}
          <label className="agent-field">
            {text.kind}
            <select
              className="ui-select"
              name="kind"
              value={kind}
              onChange={e => write({ kind: e.target.value as ComplaintKind })}
            >
              {complaintKinds.map(value => (
                <option key={value} value={value}>
                  {text.kinds[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="agent-field">
            {text.category}
            <select
              className="ui-select"
              name="category"
              value={category}
              onChange={e => write({ category: e.target.value as ComplaintCategory })}
            >
              {complaintCategories
                .filter(value => value !== 'age' || about === 'age')
                .map(value => (
                  <option key={value} value={value}>
                    {text.categories[value]}
                  </option>
                ))}
            </select>
          </label>
          <label className="agent-field">
            {text.text}
            <textarea
              name="text"
              rows={5}
              maxLength={2000}
              required
              value={body}
              onChange={e => write({ text: e.target.value })}
            />
            <small>{text.textHint}</small>
          </label>
          {receipt && (
            <div className="protection-receipt" role="status">
              <b>{fill(text.received, { id: receipt.id })}</b>
              <span>{fill(text.due, { days: receipt.days, date: day(language, receipt.due_at) })}</span>
              <span>{text.keep}</span>
            </div>
          )}
          <section aria-label={text.history} className="protection-history">
            <h3>{text.history}</h3>
            {filed === 'missed' ? (
              <p>{text.historyMissed}</p>
            ) : filed?.length ? (
              <ul>
                {filed.map(item => (
                  <li key={item.id}>
                    <code>{item.id}</code>
                    <span>
                      {item.source === 'notice' ? text.fromNotice : text.kindNames[item.kind]} ·{' '}
                      {text.categories[item.category]} · {text.states[item.state]} · {day(language, item.created_at)}
                    </span>
                    {item.source === 'form' && item.text === null && <small>{text.cleared}</small>}
                    {item.answer && item.answered_at && (
                      <p className="protection-answer">
                        {fill(text.answer, { date: day(language, item.answered_at), text: item.answer })}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              filed && <p>{text.historyEmpty}</p>
            )}
          </section>
          {contact && (
            <section aria-label={contactCopy[language].title} className="protection-exit">
              <h3>{contactCopy[language].title}</h3>
              <div>
                <button type="button" className="btn secondary" onClick={contact}>
                  {contactCopy[language].open}
                </button>
              </div>
            </section>
          )}
          <section aria-label={text.exit} className="protection-exit">
            <h3>{text.exit}</h3>
            <div>
              <button type="button" className="btn secondary" onClick={logout}>
                {text.logout}
              </button>
              <button type="button" className="btn secondary" onClick={deleteData}>
                {text.deleteData}
              </button>
            </div>
          </section>
        </fieldset>
        <fieldset className="agent-footer" disabled={busy}>
          {error && (
            <p className="agent-alert" role="alert">
              {fill(text.errors[error], { limit: protection.complaintDailyLimit })}
            </p>
          )}
          <div className="agent-actions">
            <button type="button" className="btn secondary" onClick={close}>
              {text.close}
            </button>
            <button className="btn primary" disabled={!body.trim()}>
              {busy ? text.sending : text.submit}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

// Continuous use is judged from what the user does in this browser, shared by its tabs through one small record
// (account name and three timestamps). Reading, typing, clicking and touching all count. Nothing is read from the
// conversation, and the reminder never changes the page it appears on: the draft, focus and scroll stay as they are.
const storageKey = 'momo.rest';
const checkEvery = 15_000;
const writeEvery = 10_000;
function load(): RestRecord | undefined {
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null');
    if (value && typeof value.user === 'string' && [value.start, value.last, value.next].every(Number.isFinite))
      return value;
  } catch {
    /* private browsing, or a record from another version */
  }
}
function save(record: RestRecord | undefined) {
  try {
    if (record) window.localStorage.setItem(storageKey, JSON.stringify(record));
    else window.localStorage.removeItem(storageKey);
  } catch {
    /* the reminder still works for this page without it */
  }
}
// Deleting all data removes it with the rest of what this browser kept about the account.
export function clearRest() {
  save(undefined);
}
// Hours of continuous use to announce, or undefined. `user` is the logged-in account, undefined before login.
export function useRestReminder(user: string | undefined) {
  const [hours, setHours] = useState<number>();
  const memory = useRef<RestRecord | undefined>(undefined);
  useEffect(() => {
    if (!user) return;
    const read = () => load() ?? (memory.current?.user === user ? memory.current : undefined);
    const write = (record: RestRecord | undefined) => {
      memory.current = record;
      save(record);
    };
    const active = () => {
      const now = Date.now();
      const before = read();
      // Typing is frequent. Keep the record fresh without rewriting it on every key.
      if (before && before.user === user && now >= before.last && now - before.last < writeEvery) return;
      write(touch(before, user, now));
    };
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      const before = read();
      const { record, hours: due } = check(before, user, Date.now());
      if (record && before && record.next !== before.next) write(record);
      if (due !== undefined) setHours(due);
    };
    active();
    const events = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, active, { passive: true, capture: true });
    document.addEventListener('visibilitychange', look);
    const timer = window.setInterval(look, checkEvery);
    return () => {
      for (const name of events) window.removeEventListener(name, active, { capture: true });
      document.removeEventListener('visibilitychange', look);
      window.clearInterval(timer);
    };
  }, [user]);
  return { hours, dismiss: () => setHours(undefined) };
}
