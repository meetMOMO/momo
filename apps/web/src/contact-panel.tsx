import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { EmergencyContact } from '@meetmomo/momo-contract/api';
import { contactCopy, day } from '@meetmomo/momo-wording';
import { api, limit, RequestError } from './chat-api';
import { Modal, notify } from './overlays';
import { fill } from './protection-notice';
import type { UiLanguage } from './i18n';

// Whom staff may call in a crisis, and the way to name somebody else (MOMO-US-404). Saving the same one again says that
// it still holds, which is what is asked for after a backup came back.
export function ContactPanel({
  language,
  expire,
  saved,
  close
}: {
  language: UiLanguage;
  expire: () => void;
  saved: () => void;
  close: () => void;
}) {
  const text = contactCopy[language];
  const [contact, setContact] = useState<EmergencyContact>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof text.errors>();
  useEffect(() => {
    const abort = new AbortController();
    api<EmergencyContact>('/contact', 'GET', undefined, abort.signal).then(setContact, (e: unknown) => {
      if (abort.signal.aborted) return;
      if (e instanceof RequestError && e.status === 401) expire();
      else setError('missed');
    });
    return () => abort.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '');
    setBusy(true);
    setError(undefined);
    const answer = limit(20_000);
    try {
      const named = { name: field('contactName'), phone: field('contactPhone') };
      await api('/contact', 'PUT', { contact: named, agreed: data.get('told') === 'on' }, answer.signal);
      saved();
      close();
      notify.done(text.saved);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire();
      setError(e instanceof RequestError && e.status === 400 ? 'invalid' : 'unavailable');
    } finally {
      answer.end();
      setBusy(false);
    }
  }
  return (
    <Modal
      className="agent-panel contact-panel"
      aria-labelledby="contact-title"
      aria-describedby="contact-hint"
      busy={busy}
      close={close}
    >
      <form onSubmit={submit}>
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="26" />
          <h2 id="contact-title">{text.title}</h2>
          <button type="button" aria-label={text.close} disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <fieldset className="agent-body" disabled={busy}>
          <p id="contact-hint">{text.hint}</p>
          {contact && (
            <>
              {contact.check && <p role="note">{text.check}</p>}
              <label className="agent-field">
                {text.name}
                <input name="contactName" required maxLength={40} autoComplete="off" defaultValue={contact.name} />
              </label>
              <label className="agent-field">
                {text.phone}
                <input
                  type="tel"
                  name="contactPhone"
                  required
                  pattern="\+?[0-9][0-9 \-]{3,22}[0-9]"
                  autoComplete="off"
                  defaultValue={contact.phone}
                />
                {contact.changed_at && <small>{fill(text.changed, { date: day(language, contact.changed_at) })}</small>}
              </label>
              <p>{text.rule}</p>
              <label className="signup-agree">
                <input type="checkbox" name="told" required />
                <span>{text.told}</span>
              </label>
            </>
          )}
        </fieldset>
        <fieldset className="agent-footer" disabled={busy}>
          {error && (
            <p className="agent-alert" role="alert">
              {text.errors[error]}
            </p>
          )}
          <div className="agent-actions">
            <button type="button" className="btn secondary" onClick={close}>
              {text.close}
            </button>
            <button className="btn primary" disabled={!contact}>
              {busy ? text.saving : text.save}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
