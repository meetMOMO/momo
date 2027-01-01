import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import type { RecoveryCode } from '@meetmomo/momo-contract';
import { client } from '../../src/app.ts';
import type { Failure } from '../../src/client.ts';
import { CodeCard, useStay } from '../../src/recovery.tsx';
import { access } from '../../src/text.ts';
import { Button, Card, Field, Page, useWork, Words } from '../../src/ui.tsx';

const { again, errors } = access.code;
const explain = ({ code }: Failure) =>
  code === 'wrong_password' ? errors.wrong : code === 'too_many' ? errors.limited : errors.unavailable;

// Another recovery code for whoever knows the password. The one before it stops working.
export default function Recovery() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<string>();
  const { busy, error, run } = useWork();
  // The server uses up the old code before the new one arrives, and tells it only once.
  const options = { title: again.title, ...useStay(busy || !!code) };
  if (code)
    return (
      <>
        <Stack.Screen options={options} />
        <CodeCard code={code} done={router.back} />
      </>
    );
  return (
    <Page>
      <Stack.Screen options={options} />
      <Words>{again.intro}</Words>
      <Card>
        <Field
          label={again.password}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          textContentType="password"
          maxLength={128}
        />
        {error && <Words kind="danger">{explain(error)}</Words>}
        <Button
          label={busy ? again.sending : again.submit}
          busy={busy}
          disabled={!password}
          onPress={() =>
            void run(async () =>
              setCode((await client.call<RecoveryCode>('POST', '/recovery-code', { password })).code)
            )
          }
        />
      </Card>
    </Page>
  );
}
