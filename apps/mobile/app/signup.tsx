import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { forgetVouched, platform, signUp, signUpWithApple, useApp } from '../src/app.ts';
import { askApple } from '../src/apple.ts';
import type { Failure } from '../src/client.ts';
import { agreement, failed, noticeFor, own, signup } from '../src/text.ts';
import { Button, Card, Field, Page, Toggle, useWork, Words } from '../src/ui.tsx';

// Apple's word is good for ten minutes with the server. Asked again before that, so that reading slowly costs nothing.
const freshMs = 5 * 60_000;
// Digits are all the keyboard has, so the lines between them come by themselves.
const dated = (text: string) => {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)].filter(Boolean).join('-');
};

// A new account (MOMO-US-615): with a name and a password, or with Apple. What an invitation asks for on top is asked
// for either way (MOMO-US-404).
export default function Signup() {
  const router = useRouter();
  const { signup: state, staff, vouched } = useApp();
  // Whoever came with Apple stays with Apple, also while the login is being opened and the statement is let go.
  const [apple] = useState(!!vouched);
  const [invited] = useState(!state?.anyone);
  const given = useRef(vouched);
  // Whichever way they leave, nobody comes in later with what Apple said now.
  useEffect(() => forgetVouched, []);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [invitation, setInvitation] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [agreed, setAgreed] = useState(false);
  const { busy, error, run } = useWork();
  const copy = invited
    ? signup
    : { ...signup, ...signup.anyone, errors: { ...signup.errors, ...signup.anyone.errors } };
  const { title, intro } = apple ? own.signup.apple : copy;
  const explain = (failure: Failure) => {
    const { errors } = copy;
    const known: Record<string, string> = {
      registration_closed: errors.closed,
      invitation_refused: errors.invitation,
      adults_only: errors.adults_only,
      name_taken: errors.taken,
      weak_password: errors.weak,
      invalid_request: apple ? own.signup.apple.invalid : errors.invalid,
      apple_refused: own.signup.apple.refused,
      too_many: errors.limited
    };
    return known[failure.code] ?? failed(failure);
  };
  const submit = () =>
    void run(async () => {
      const extras = invited
        ? { invitation: invitation.trim(), birthDate, contact: { name: name.trim(), phone: phone.trim() } }
        : undefined;
      const device = own.clientName[platform];
      if (!apple) return signUp(user.trim(), password, extras, device);
      const current = given.current;
      const statement = current && Date.now() - current.at < freshMs ? current : await askApple();
      if (!statement) return;
      // One that was refused is refused again, so the next try asks Apple.
      given.current = undefined;
      try {
        await signUpWithApple(statement, extras, device);
      } catch (error) {
        const { code } = error as { code?: string };
        if (code !== 'apple_refused' && code !== 'offline') given.current = statement;
        throw error;
      }
    });
  const ready =
    agreed &&
    (apple || (user.trim() && password.trim().length >= 8)) &&
    (!invited || (invitation.trim() && birthDate.length === 10 && name.trim() && phone.trim()));
  return (
    <Page>
      <Stack.Screen options={{ title }} />
      <Words>{intro}</Words>
      {(invited || !apple) && (
        <Card>
          {invited && (
            <Field
              label={copy.invitation}
              value={invitation}
              onChangeText={setInvitation}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={64}
            />
          )}
          {!apple && (
            <>
              <Field
                label={copy.account}
                value={user}
                onChangeText={setUser}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username-new"
                textContentType="username"
                maxLength={32}
              />
              <Words kind="note">{copy.accountHint}</Words>
              <Field
                label={copy.password}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                maxLength={128}
              />
              <Words kind="note">{copy.passwordHint}</Words>
            </>
          )}
          {invited && (
            <>
              <Field
                label={copy.birthDate}
                value={birthDate}
                onChangeText={text => setBirthDate(dated(text))}
                keyboardType="number-pad"
                maxLength={10}
              />
              <Words kind="note">{own.signup.birthDate + copy.birthDateHint}</Words>
              <Words kind="heading">{copy.contact}</Words>
              <Field label={copy.contactName} value={name} onChangeText={setName} maxLength={40} />
              <Field
                label={copy.contactPhone}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                maxLength={24}
              />
              <Words kind="note">{copy.contactHint}</Words>
            </>
          )}
        </Card>
      )}
      <Card>
        <Words kind="heading">{agreement.title}</Words>
        {/* How things stand now. The chat says it too, but that opens only after they have agreed (MOMO-US-503). */}
        <Words>{noticeFor(staff)}</Words>
        {agreement.lines.map(line => (
          <Words key={line}>{line}</Words>
        ))}
        <Toggle label={agreement.agree} value={agreed} disabled={busy} onChange={setAgreed} />
      </Card>
      {error && <Words kind="danger">{explain(error)}</Words>}
      <Button label={busy ? copy.sending : copy.submit} busy={busy} disabled={!ready} onPress={submit} />
      <Button kind="plain" label={copy.back} disabled={busy} onPress={() => router.back()} />
    </Page>
  );
}
