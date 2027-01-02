import { useEffect, useRef, useState, type FormEvent } from 'react';
import { signupNoticeVersion, type NoticeState, type RecoveryCode } from '@meetmomo/momo-contract';
import { accessCopy, signupCopy, watchNotice } from '@meetmomo/momo-wording';
import { accountCopy } from './account-copy';
import { changePassword, guessable, keepAsking, post, RequestError, unanswered } from './chat-api';
import { Modal } from './overlays';
import { protectionCopy } from './protection-copy';
import { serverBuild } from './server-build';
import type { UiLanguage } from './i18n';

// Nobody has pressed anything yet on a page that has just opened, and it leaves the focus alone. Not asked of the browser:
// Firefox before 120 does not say. A screen reader may press a button with a click alone.
let used = false;
for (const kind of ['pointerdown', 'keydown', 'click'])
  window.addEventListener(kind, () => (used = true), { capture: true, once: true });
export const pressed = () => used;
// A step of getting in replaces the one before it, and the button that was pressed goes with it. So the focus moves to the
// new heading, or somebody who hears the page is left with nothing, and the title of the page names the step. `about` is the
// id of what has to be heard with it.
export function StepHeading({
  id,
  children,
  name = children,
  about
}: {
  id?: string;
  children: string;
  name?: string;
  about?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (pressed()) heading.current?.focus();
  }, []);
  useEffect(() => {
    const before = document.title;
    document.title = `${name} · Momo`;
    return () => {
      document.title = before;
    };
  }, [name]);
  return (
    <h1 id={id} ref={heading} tabIndex={-1} aria-describedby={about}>
      {children}
    </h1>
  );
}

// Who can read along (MOMO-US-503), and the filing numbers of this server. Asked again now and then, because staff can be
// shut out or let in while a page is open. Until the server has answered, and on a developer's machine, the fixed line stands.
const askEvery = 5 * 60_000;
export function useNotice(language: UiLanguage) {
  const [staff, setStaff] = useState<boolean>();
  const [filing, setFiling] = useState<NoticeState['filing']>();
  useEffect(() => {
    if (!serverBuild) return;
    let asking: AbortController | undefined;
    // What was true a while ago may not be now.
    const unknown = () => setStaff(undefined);
    const ask = () => {
      asking?.abort();
      const { signal } = (asking = new AbortController());
      keepAsking<NoticeState>('/notice', signal, unknown)
        .then(state => {
          setStaff(state.staff);
          setFiling(state.filing);
        })
        .catch(() => signal.aborted || unknown());
    };
    ask();
    const timer = window.setInterval(ask, askEvery);
    window.addEventListener('focus', ask);
    return () => {
      asking?.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', ask);
    };
  }, []);
  return { notice: staff === undefined ? protectionCopy[language].notice : watchNotice(language, staff), filing };
}

// What a site in mainland China has to show below its first page (MOMO-US-404). The addresses are written here, so that
// a setting names a number and never where the link goes.
export function Filing({ filing }: { filing: NoticeState['filing'] }) {
  if (!filing) return null;
  const { icp, police } = filing;
  return (
    <div className="filing" lang="zh-CN">
      {icp && (
        <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
          {icp}
        </a>
      )}
      {police && (
        <a
          href={`https://beian.mps.gov.cn/#/query/webSearch?code=${police.replace(/\D/g, '')}`}
          target="_blank"
          rel="noreferrer"
        >
          {police}
        </a>
      )}
    </div>
  );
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
  const heading = useRef<HTMLHeadingElement>(null);
  // It may also come while somebody writes, and then it leaves them where they are.
  useEffect(() => {
    if (pressed() && document.activeElement === document.body) heading.current?.focus();
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await post('/notice', { version: signupNoticeVersion });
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
      <h2 id="agree-title" ref={heading} tabIndex={-1}>
        {text.title}
      </h2>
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

// A temporary password opens nothing but the form for a new one (MOMO-US-502).
export type LoggedIn = { newPassword?: true };
// The names whose last signup or recovery got no clear answer. It may have worked all the same. Only the names are kept,
// and until the page is left, as on the phone: somebody who went back to the login and came again is still the same.
export const lost: { signup?: string; recovery?: string } = {};
// For a second try that is refused after one whose answer got lost. That one may have worked, and then the password is
// good by now. If it is not, the refusal was right.
export async function loginInstead(user: string, password: string, refused: unknown) {
  const { timeZone: timezone } = Intl.DateTimeFormat().resolvedOptions();
  try {
    return await post<LoggedIn>('/login', { user, password, timezone });
  } catch (failure) {
    throw failure instanceof RequestError && failure.status === 401 ? refused : failure;
  }
}

type PasswordError = 'weak' | 'invalid' | 'mismatch' | 'limited' | 'unavailable';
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
  const lost = useRef(new Set<string>()).current;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const [next, again] = passwords(event.currentTarget);
    if (next !== again) return setError('mismatch');
    setBusy(true);
    setError(undefined);
    try {
      await changePassword(lost, next);
      done();
    } catch (failure) {
      const status = failure instanceof RequestError ? failure.status : 0;
      if (status === 401) return expire();
      setError(guessable(failure) ? 'weak' : status === 400 ? 'invalid' : status === 429 ? 'limited' : 'unavailable');
      setBusy(false);
    }
  }
  return (
    <form className="signup-form" onSubmit={submit} aria-labelledby="fresh-title">
      <div>
        <StepHeading id="fresh-title">{text.title}</StepHeading>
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
  entered,
  back
}: {
  language: UiLanguage;
  done: (code: string) => void;
  // Logged in with the new password instead. The code that came with it got lost on the way.
  entered: (user: string, answer: LoggedIn, password: string) => void;
  back: () => void;
}) {
  const text = accessCopy[language].recover;
  const { mismatch, weak } = accountCopy[language].password.errors;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function recover(user: string, code: string, next: string) {
    try {
      const fresh = await post<RecoveryCode>('/recover', { user, code, next });
      if (lost.recovery === user) lost.recovery = undefined;
      done(fresh.code);
    } catch (refused) {
      // The try that worked has used the code up.
      if (lost.recovery !== user || !(refused instanceof RequestError && refused.status === 401)) throw refused;
      entered(user, await loginInstead(user, next, refused), next);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const user = String(data.get('user') ?? '');
    const [next, again] = passwords(event.currentTarget);
    if (next !== again) return setError(mismatch);
    setBusy(true);
    setError(undefined);
    try {
      await recover(user, String(data.get('code') ?? ''), next);
    } catch (failure) {
      if (unanswered(failure)) lost.recovery = user;
      setBusy(false);
      if (guessable(failure)) return setError(weak);
      const status = failure instanceof RequestError ? failure.status : 0;
      setError(
        text.errors[status === 401 ? 'wrong' : status === 400 ? 'invalid' : status === 429 ? 'limited' : 'unavailable']
      );
    }
  }
  return (
    <form className="signup-form" onSubmit={submit} aria-labelledby="recover-title">
      <div>
        <StepHeading id="recover-title">{text.title}</StepHeading>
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
      {/* Nothing says an <output> that is already filled when it appears, and the next stop is the box below it. */}
      <StepHeading id="code-title" about="code-itself">
        {text.title}
      </StepHeading>
      <output className="recovery-code" aria-label={text.label}>
        {/* Not the <output>, whose label would be read in place of the code. */}
        <span id="code-itself">{code}</span>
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
// Right after a login, asked for in one way after the other while no answer comes. Without the password the server gives a
// code only to whoever has none yet, and everybody else gets on with it. `missed`: there may be one by now that nobody
// has seen, which is no reason to keep anybody out.
export type CodeRequest = { password?: string };
export async function newRecoveryCode(ways: CodeRequest[]): Promise<{ code?: string; missed?: boolean }> {
  for (const way of ways)
    try {
      return { code: (await post<RecoveryCode>('/recovery-code', way)).code };
    } catch (failure) {
      if (!way.password && !unanswered(failure)) return {};
    }
  return { missed: ways.length > 0 };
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof text.errors>();
  const [code, setCode] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('current') ?? '');
    setBusy(true);
    setError(undefined);
    try {
      setCode((await post<RecoveryCode>('/recovery-code', { password })).code);
    } catch (failure) {
      const status = failure instanceof RequestError ? failure.status : 0;
      if (status === 401) return expire();
      setError(status === 403 ? 'wrong' : status === 429 ? 'limited' : 'unavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      className="agent-panel password-panel"
      aria-label={text.again.title}
      // Once shown, the code is gone when this closes. That takes a press on the button.
      busy={busy || !!code}
      close={close}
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
    </Modal>
  );
}
