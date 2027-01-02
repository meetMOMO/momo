import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { client } from '../../src/app.ts';
import { Failure } from '../../src/client.ts';
import { account } from '../../src/text.ts';
import { Button, Card, Field, Page, useWork, Words } from '../../src/ui.tsx';

const { password: text } = account;
const unanswered = ({ code }: Failure) => code === 'offline' || code === 'busy';
const explain = (failure: Failure) =>
  unanswered(failure)
    ? text.errors.unsure
    : failure.code === 'wrong_password'
      ? text.errors.wrong
      : failure.code === 'weak_password'
        ? text.errors.weak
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
  // The new ones of earlier tries without a clear answer. One of them may be the password by now, and then the current one
  // is wrong although nobody mistyped it (MOMO-US-509).
  const lost = useRef(new Set<string>()).current;
  const { busy, error, run } = useWork();
  async function change() {
    let refused: unknown;
    for (const now of [current, ...[...lost].filter(one => one !== next)])
      try {
        return await client.call('POST', '/password', { current: now, next });
      } catch (error) {
        if (!(error instanceof Failure)) throw error;
        if (unanswered(error)) lost.add(next);
        if (error.code !== 'wrong_password') throw error;
        refused = error;
      }
    throw refused;
  }
  async function save() {
    setMismatch(next !== again);
    if (next !== again) return;
    if (!(await run(change))) return;
    lost.clear();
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
            error && <Words kind="danger">{explain(error)}</Words>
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
