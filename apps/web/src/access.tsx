import { useEffect, useRef, useState, type FormEvent } from 'react';
import { signupNoticeVersion, type NoticeState, type RecoveryCode } from '@meetmomo/momo-contract';
import { accessCopy, signupCopy, watchNotice } from '@meetmomo/momo-wording';
import { accountCopy } from './account-copy';
import { api, RequestError } from './chat-api';
import { protectionCopy } from './protection-copy';
import { serverBuild } from './server-build';
import type { UiLanguage } from './i18n';

// Who can read along (MOMO-US-503). Asked again now and then, because staff can be shut out or let in while a page is
// open. Until the server has answered, and on a developer's machine, the fixed line stands.
const askEvery = 5 * 60_000;
export function useNotice(language: UiLanguage) {
  const [staff, setStaff] = useState<boolean>();
  useEffect(() => {
    if (!serverBuild) return;
    const controller = new AbortController();
    const ask = () =>
      api<NoticeState>('/notice', 'GET', undefined, controller.signal)
        .then(state => setStaff(state.staff))
        // What was true a while ago may not be now.
        .catch(() => !controller.signal.aborted && setStaff(undefined));
    void ask();
    const timer = window.setInterval(ask, askEvery);
    window.addEventListener('focus', ask);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', ask);
    };
  }, []);
  return staff === undefined ? protectionCopy[language].notice : watchNotice(language, staff);
}

// Above the conversation until the person has agreed. Everything about their own data stays within reach.
export function AgreeNotice({
  language,
  agreed,
  expire
}: {
  language: UiLanguage;
  agreed: () => void;
  expire: () => void;
}) {
  const text = accessCopy[language].agree;
  const { notice, errors } = signupCopy[language];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api('/notice', 'POST', { version: signupNoticeVersion });
      agreed();
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 401) return expire();
      // A page from before the notice changed would have shown the old one.
      setError(failure instanceof RequestError && failure.status === 409 ? errors.notice_changed : text.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="signup-form access-panel" onSubmit={submit} aria-labelledby="agree-title">
      <h2 id="agree-title">{text.title}</h2>
      <p>{text.intro}</p>
      <section className="signup-notice">
        <ul>
          {notice.lines.map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      <label className="signup-agree">
        <input type="checkbox" required />
        <span>{notice.agree}</span>
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>
        {busy ? text.sending : text.submit}
      </button>
    </form>
  );
}

type PasswordError = 'invalid' | 'mismatch' | 'limited' | 'unavailable';
function passwords(form: HTMLFormElement) {
  const data = new FormData(form);
  return [String(data.get('next') ?? ''), String(data.get('again') ?? '')] as const;
}
function PasswordFields({ language }: { language: UiLanguage }) {
  const text = accountCopy[language].password;
  return (
    <>
      <label>
        {text.next}
        <input type="password" name="next" required minLength={8} maxLength={128} autoComplete="new-password" />
      </label>
      <label>
        {text.confirm}
        <input type="password" name="again" required minLength={8} maxLength={128} autoComplete="new-password" />
      </label>
    </>
  );
}

// After a login with a temporary password (MOMO-US-502). The server accepts nothing else before this.
export function NewPasswordForm({
  language,
  done,
  expire
}: {
  language: UiLanguage;
  done: () => void;
  expire: () => void;
}) {
  const text = accessCopy[language].fresh;
  const { submit: label, saving, errors } = accountCopy[language].password;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PasswordError>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const [next, again] = passwords(event.currentTarget);
    if (next !== again) return setError('mismatch');
    setBusy(true);
    setError(undefined);
    try {
      await api('/password', 'POST', { next });
      done();
    } catch (failure) {
      const status = failure instanceof RequestError ? failure.status : 0;
      if (status === 401) return expire();
      setError(status === 400 ? 'invalid' : status === 429 ? 'limited' : 'unavailable');
      setBusy(false);
    }
  }
  return (
    <form className="signup-form" onSubmit={submit} aria-labelledby="fresh-title">
      <div>
        <h1 id="fresh-title">{text.title}</h1>
        <p>{text.intro}</p>
      </div>
      <PasswordFields language={language} />
      {error && <p role="alert">{errors[error]}</p>}
      <button className="btn primary" disabled={busy}>
        {busy ? saving : label}
      </button>
    </form>
  );
}

// With the recovery code (MOMO-US-509). An unknown name and a wrong code read the same.
export function RecoverForm({
  language,
  done,
  back
}: {
  language: UiLanguage;
  done: (code: string) => void;
  back: () => void;
}) {
  const text = accessCopy[language].recover;
  const { mismatch } = accountCopy[language].password.errors;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const [next, again] = passwords(event.currentTarget);
    if (next !== again) return setError(mismatch);
    setBusy(true);
    setError(undefined);
    try {
      done(
        (await api<RecoveryCode>('/recover', 'POST', { user: data.get('user'), code: data.get('code'), next })).code
      );
    } catch (failure) {
      const status = failure instanceof RequestError ? failure.status : 0;
      setError(
        text.errors[status === 401 ? 'wrong' : status === 400 ? 'invalid' : status === 429 ? 'limited' : 'unavailable']
      );
      setBusy(false);
    }
  }
  return (
    <form className="signup-form" onSubmit={submit} aria-labelledby="recover-title">
      <div>
        <h1 id="recover-title">{text.title}</h1>
        <p>{text.intro}</p>
      </div>
      <label>
        {text.account}
        <input name="user" required autoComplete="username" pattern={'[a-zA-Z0-9_\\-]{1,32}'} maxLength={32} />
      </label>
      <label>
        {text.code}
        <input name="code" required maxLength={64} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
      </label>
      <PasswordFields language={language} />
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>
        {busy ? text.sending : text.submit}
      </button>
      <button type="button" className="login-toggle" disabled={busy} onClick={back}>
        {text.back}
      </button>
    </form>
  );
}

// The one time the code is on a screen. It lives in this component and nowhere else in the browser.
export function RecoveryCodeCard({ language, code, done }: { language: UiLanguage; code: string; done: () => void }) {
  const text = accessCopy[language].code;
  return (
    <form
      className="signup-form"
      aria-labelledby="code-title"
      onSubmit={event => {
        event.preventDefault();
        done();
      }}
    >
      <h1 id="code-title">{text.title}</h1>
      <output className="recovery-code" aria-label={text.label}>
        {code}
      </output>
      <ul className="recovery-lines">
        {text.lines.map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <label className="signup-agree">
        <input type="checkbox" required />
        <span>{text.kept}</span>
      </label>
      <button className="btn primary">{text.done}</button>
    </form>
  );
}
// Right after a login: a code for whoever has none yet. Everybody else gets on with it.
export async function firstRecoveryCode() {
  try {
    return (await api<RecoveryCode>('/recovery-code', 'POST', {})).code;
  } catch {
    // Not having one is no reason to keep anybody out. The next login asks again.
  }
}

export function RecoveryCodePanel({
  language,
  expire,
  close
}: {
  language: UiLanguage;
  expire: () => void;
  close: () => void;
}) {
  const text = accessCopy[language].code;
  const { cancel } = accountCopy[language].password;
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof text.errors>();
  const [code, setCode] = useState<string>();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('current') ?? '');
    setBusy(true);
    setError(undefined);
    try {
      setCode((await api<RecoveryCode>('/recovery-code', 'POST', { password })).code);
    } catch (failure) {
      const status = failure instanceof RequestError ? failure.status : 0;
      if (status === 401) return expire();
      setError(status === 403 ? 'wrong' : status === 429 ? 'limited' : 'unavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="agent-panel password-panel"
      lang={language}
      ref={dialog}
      aria-label={text.again.title}
      onCancel={event => {
        event.preventDefault();
        // Once shown, the code is gone when this closes. That takes a press on the button.
        if (!busy && !code) close();
      }}
    >
      {code ? (
        <div className="agent-body">
          <RecoveryCodeCard language={language} code={code} done={close} />
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="agent-heading">
            <img src="/momo.svg" alt="" width="26" />
            <h2>{text.again.title}</h2>
          </div>
          <fieldset className="agent-body" disabled={busy}>
            <p>{text.again.intro}</p>
            <label className="agent-field">
              {text.again.password}
              <input type="password" name="current" required maxLength={128} autoComplete="current-password" />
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
                {cancel}
              </button>
              <button className="btn primary">{busy ? text.again.sending : text.again.submit}</button>
            </div>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}
