import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api, RequestError } from './chat-api';
import { accountCopy } from './account-copy';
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof text.errors>();
  const [done, setDone] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const [current, next, again] = ['current', 'next', 'again'].map(name => String(data.get(name) ?? ''));
    setDone(false);
    if (next !== again) return setError('mismatch');
    setBusy(true);
    setError(undefined);
    try {
      await api('/password', 'POST', { current, next });
      form.reset();
      setDone(true);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire();
      if (e instanceof RequestError && e.status === 403) setError('wrong');
      else if (e instanceof RequestError && e.status === 400) setError('invalid');
      else if (e instanceof RequestError && e.status === 429) setError('limited');
      else setError('unavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="agent-panel password-panel"
      lang={language}
      ref={dialog}
      aria-labelledby="password-title"
      aria-describedby="password-intro"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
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
          {done && <p role="status">{text.done}</p>}
          <div className="agent-actions">
            <button type="button" className="btn secondary" onClick={close}>
              {text.cancel}
            </button>
            <button className="btn primary">{busy ? text.saving : text.submit}</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
