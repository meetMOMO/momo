import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import type { RecoveryCode } from '@meetmomo/momo-contract';
import { client } from '../src/app.ts';
import type { Failure } from '../src/client.ts';
import { CodeCard, useStay } from '../src/recovery.tsx';
import { access, account } from '../src/text.ts';
import { Button, Card, Field, Page, useWork, Words } from '../src/ui.tsx';

const { recover: text } = access;
const { next: nextLabel, confirm, errors } = account.password;
const explain = ({ code }: Failure) =>
  code === 'wrong_password'
    ? text.errors.wrong
    : code === 'invalid_request'
      ? text.errors.invalid
      : code === 'too_many'
        ? text.errors.limited
        : text.errors.unavailable;

// A new password with the recovery code (MOMO-US-509). An unknown name and a wrong code read the same.
export default function Recover() {
  const router = useRouter();
  const [user, setUser] = useState('');
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const { busy, error, run } = useWork();
  // The server uses up the old code before the new one arrives, and tells it only once.
  const way = useStay(busy || !!fresh);
  const save = () => {
    setMismatch(next !== again);
    if (next !== again) return;
    void run(async () =>
      setFresh((await client.open<RecoveryCode>('POST', '/recover', { user: user.trim(), code, next })).code)
    );
  };
  if (fresh)
    return (
      <>
        <Stack.Screen options={way} />
        <CodeCard code={fresh} done={router.back} />
      </>
    );
  const hidden = { secureTextEntry: true, autoCapitalize: 'none', maxLength: 128 } as const;
  return (
    <Page>
      <Stack.Screen options={way} />
      <Words>{text.intro}</Words>
      <Card>
        <Field
          label={text.account}
          value={user}
          onChangeText={setUser}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="username"
          maxLength={64}
        />
        <Field
          label={text.code}
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={64}
        />
        <Field label={nextLabel} value={next} onChangeText={setNext} textContentType="newPassword" {...hidden} />
        <Field label={confirm} value={again} onChangeText={setAgain} textContentType="newPassword" {...hidden} />
        {mismatch ? (
          <Words kind="danger">{errors.mismatch}</Words>
        ) : (
          error && <Words kind="danger">{explain(error)}</Words>
        )}
        <Button
          label={busy ? text.sending : text.submit}
          busy={busy}
          disabled={!user.trim() || !code.trim() || next.trim().length < 8 || !again}
          onPress={save}
        />
      </Card>
    </Page>
  );
}
