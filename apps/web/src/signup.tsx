import { useEffect, useState, type FormEvent } from 'react';
import { registerErrors, signupNoticeVersion, type SignupState } from '@meetmomo/momo-contract';
import { signupCopy } from '@meetmomo/momo-wording';
import { loginInstead, lost, StepHeading, type LoggedIn } from './access';
import { guessable, keepAsking, post, RequestError, unanswered } from './chat-api';
import { serverBuild } from './server-build';
import type { UiLanguage } from './i18n';

export type Signup = 'invited' | 'anyone';
// Whether the server takes signups, with an invitation (MOMO-US-404) or from anyone (D-41). A page left open from before
// the notice changed cannot offer it: it would show the old one.
export function useSignup() {
  const [signup, setSignup] = useState<Signup>();
  useEffect(() => {
    if (!serverBuild) return;
    const controller = new AbortController();
    keepAsking<SignupState>('/register', controller.signal)
      .then(state => {
        if (state.open && state.notice === signupNoticeVersion) setSignup(state.anyone ? 'anyone' : 'invited');
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return signup;
}

type Copy = (typeof signupCopy)[UiLanguage];
function reason(error: unknown): keyof Copy['errors'] {
  if (!(error instanceof RequestError)) return 'unavailable';
  const known = registerErrors.find(code => code === error.code);
  if (known) return known;
  if (guessable(error)) return 'weak';
  return error.status === 409
    ? 'taken'
    : error.status === 400
      ? 'invalid'
      : error.status === 429
        ? 'limited'
        : 'unavailable';
}

export function SignupForm({
  signup,
  watching,
  language,
  done,
  back
}: {
  signup: Signup;
  // Who can read along now (MOMO-US-503). The chat page says it too, but that opens only after they have agreed.
  watching: string;
  language: UiLanguage;
  // `made`: the password of the account this has just made. Without it, it was a login to one that was there already.
  done: (user: string, answer: LoggedIn, made?: string) => void;
  back: () => void;
}) {
  const invited = signup === 'invited';
  const base = signupCopy[language];
  const copy = invited ? base : { ...base, ...base.anyone, errors: { ...base.errors, ...base.anyone.errors } };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof Copy['errors']>();
  async function register(user: string, password: string, form: object) {
    try {
      await post('/register', { user, password, ...form });
      done(user, {}, password);
    } catch (refused) {
      // An invitation is looked at before the name, and the signup that worked has used it up.
      const why = reason(refused);
      if (lost.signup !== user || (why !== 'taken' && why !== 'invitation')) throw refused;
      done(user, await loginInstead(user, password, refused));
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '');
    const user = field('user');
    setBusy(true);
    setError(undefined);
    try {
      await register(user, field('password'), {
        ...(invited
          ? {
              invitation: field('invitation'),
              birthDate: field('birthDate'),
              contact: { name: field('contactName'), phone: field('contactPhone') }
            }
          : {}),
        notice: signupNoticeVersion,
        agreed: data.get('agreed') === 'on',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
      });
      if (lost.signup === user) lost.signup = undefined;
    } catch (failure) {
      if (unanswered(failure)) lost.signup = user;
      setError(reason(failure));
      setBusy(false);
    }
  }
  return (
    <form className="signup-form" onSubmit={submit} aria-labelledby="signup-title">
      <div>
        <StepHeading id="signup-title">{copy.title}</StepHeading>
        <p>{copy.intro}</p>
      </div>
      {invited && (
        <label>
          {copy.invitation}
          <input name="invitation" required maxLength={64} autoComplete="off" autoCapitalize="characters" />
        </label>
      )}
      <label>
        {copy.account}
        <input name="user" required autoComplete="username" pattern={'[a-zA-Z0-9_\\-]{1,32}'} maxLength={32} />
        <small>{copy.accountHint}</small>
      </label>
      <label>
        {copy.password}
        <input type="password" name="password" required minLength={8} maxLength={128} autoComplete="new-password" />
        <small>{copy.passwordHint}</small>
      </label>
      {invited && (
        <>
          <label>
            {copy.birthDate}
            <input type="date" name="birthDate" required min="1900-01-01" autoComplete="bday" />
            <small>{copy.birthDateHint}</small>
          </label>
          <fieldset>
            <legend>{copy.contact}</legend>
            <label>
              {copy.contactName}
              <input name="contactName" required maxLength={40} autoComplete="off" />
            </label>
            <label>
              {copy.contactPhone}
              <input type="tel" name="contactPhone" required pattern="\+?[0-9][0-9 \-]{3,22}[0-9]" autoComplete="off" />
            </label>
            <small>{copy.contactHint}</small>
          </fieldset>
        </>
      )}
      <section className="signup-notice" aria-labelledby="signup-notice">
        <h2 id="signup-notice">{copy.notice.title}</h2>
        <p>{watching}</p>
        <ul>
          {copy.notice.lines.map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      <label className="signup-agree">
        <input type="checkbox" name="agreed" required />
        <span>{copy.notice.agree}</span>
      </label>
      {error && <p role="alert">{copy.errors[error]}</p>}
      <button className="btn primary" disabled={busy}>
        {busy ? copy.sending : copy.submit}
      </button>
      <button type="button" className="login-toggle" disabled={busy} onClick={back}>
        {copy.back}
      </button>
    </form>
  );
}
