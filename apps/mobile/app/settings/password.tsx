import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { client } from '../../src/app.ts';
import { Failure } from '../../src/client.ts';
import { account } from '../../src/text.ts';
import { Button, Card, Field, Page, useWork, Words } from '../../src/ui.tsx';

const { password: text } = account;
const unanswered = ({ code }: Failure) => code === 'offline' || code === 'busy';
const explain = (failure: Failure, unsure: boolean) =>
  unanswered(failure) || (unsure && failure.code === 'wrong_password')
    ? text.errors.unsure
    : failure.code === 'wrong_password'
      ? text.errors.wrong
      : failure.code === 'too_many'
        ? text.errors.limited
        : failure.code === 'invalid_request'
          ? text.errors.invalid
          : text.errors.unavailable;

export default function Password() {
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [done, setDone] = useState(false);
  // An earlier try got no clear answer. When it did go through, the password it replaced is wrong now (MOMO-US-509).
  const [unsure, setUnsure] = useState(false);
  const { busy, error, run } = useWork();
  async function save() {
    setMismatch(next !== again);
    if (next !== again) return;
    const sent = () =>
      client.call('POST', '/password', { current, next }).catch(error => {
        if (error instanceof Failure && unanswered(error)) setUnsure(true);
        throw error;
      });
    if (!(await run(sent))) return;
    for (const clear of [setCurrent, setNext, setAgain]) clear('');
    setDone(true);
  }
  const hidden = { secureTextEntry: true, autoCapitalize: 'none', maxLength: 128 } as const;
  return (
    <Page>
      <Stack.Screen options={{ title: text.title }} />
      <Words>{text.intro}</Words>
      {done ? (
        <Card>
          <Words accessibilityLiveRegion="polite">{text.done}</Words>
          <Button label={account.forgot.close} onPress={router.back} />
        </Card>
      ) : (
        <Card>
          <Field
            label={text.current}
            value={current}
            onChangeText={setCurrent}
            textContentType="password"
            {...hidden}
          />
          <Field label={text.next} value={next} onChangeText={setNext} textContentType="newPassword" {...hidden} />
          <Field label={text.confirm} value={again} onChangeText={setAgain} textContentType="newPassword" {...hidden} />
          {mismatch ? (
            <Words kind="danger">{text.errors.mismatch}</Words>
          ) : (
            error && <Words kind="danger">{explain(error, unsure)}</Words>
          )}
          <Button
            label={busy ? text.saving : text.submit}
            busy={busy}
            disabled={!current || next.trim().length < 8 || !again}
            onPress={() => void save()}
          />
        </Card>
      )}
    </Page>
  );
}
