import { useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { post, RequestError, unanswered } from './chat-api';
import { accountCopy } from './account-copy';
import { Modal, notify } from './overlays';
import type { UiLanguage } from './i18n';

// Password change for local accounts (MOMO-US-014). A 401 is the shared "login ended" signal and is handed to the
// page. A wrong current password is a 403 and stays here, so it never signs the user out.
export function PasswordPanel({
  language,
  expire,
  close
}: {
  language: UiLanguage;
  expire: () => void;
  close: () => void;
}) {
  const text = accountCopy[language].password;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof text.errors>();
  // An earlier try got no clear answer. When it did go through, the password it replaced is wrong now (MOMO-US-509).
  const unsure = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const [current, next, again] = ['current', 'next', 'again'].map(name => String(data.get(name) ?? ''));
    if (next !== again) return setError('mismatch');
    setBusy(true);
    setError(undefined);
    try {
      await post('/password', { current, next });
      close();
      notify.done(text.done);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire();
      if (unanswered(e)) unsure.current = true;
      if (unanswered(e) || (unsure.current && e instanceof RequestError && e.status === 403)) setError('unsure');
      else if (e instanceof RequestError && e.status === 403) setError('wrong');
      else if (e instanceof RequestError && e.status === 400) setError('invalid');
      else if (e instanceof RequestError && e.status === 429) setError('limited');
      else setError('unavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      className="agent-panel password-panel"
      aria-labelledby="password-title"
      aria-describedby="password-intro"
      busy={busy}
      close={close}
    >
      <form onSubmit={submit}>
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="26" />
          <h2 id="password-title">{text.title}</h2>
          <button type="button" aria-label={text.cancel} disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <fieldset className="agent-body" disabled={busy}>
          <p id="password-intro">{text.intro}</p>
          <label className="agent-field">
            {text.current}
            <input type="password" name="current" required maxLength={128} autoComplete="current-password" />
          </label>
          <label className="agent-field">
            {text.next}
            <input type="password" name="next" required minLength={8} maxLength={128} autoComplete="new-password" />
          </label>
          <label className="agent-field">
            {text.confirm}
            <input type="password" name="again" required minLength={8} maxLength={128} autoComplete="new-password" />
          </label>
        </fieldset>
        <fieldset className="agent-footer" disabled={busy}>
          {error && (
            <p className="agent-alert" role="alert">
              {text.errors[error]}
            </p>
          )}
          <div className="agent-actions">
            <button type="button" className="btn secondary" onClick={close}>
              {text.cancel}
            </button>
            <button className="btn primary">{busy ? text.saving : text.submit}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
