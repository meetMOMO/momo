import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { platform, signIn, useApp, version } from '../src/app.ts';
import { access, account, noticeFor, own, ui } from '../src/text.ts';
import { Button, Card, Field, Page, Problem, useWork, Words, type Typed } from '../src/ui.tsx';

export default function Login() {
  const router = useRouter();
  const { expired, staff } = useApp();
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [forgot, setForgot] = useState(false);
  const second = useRef<Typed>(null);
  const { busy, error, run } = useWork();
  const enter = () => void run(() => signIn(user.trim(), password, own.clientName[platform]));
  return (
    <Page bare>
      <Words kind="title">{ui('loginTitle')}</Words>
      <Words kind="note">{noticeFor(staff)}</Words>
      {expired && <Words kind="danger">{account.expired}</Words>}
      <Words>{own.loginIntro}</Words>
      <Card>
        <Field
          label={ui('localAccount')}
          value={user}
          onChangeText={setUser}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => second.current?.focus()}
          maxLength={64}
        />
        <Field
          ref={second}
          label={ui('localPassword')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => user && password && enter()}
          maxLength={128}
        />
        <Problem error={error} />
        <Button label={ui('login')} busy={busy} disabled={!user.trim() || !password} onPress={enter} />
      </Card>
      {forgot ? (
        <Card>
          <Words kind="heading">{account.forgot.title}</Words>
          {account.forgot.lines.map(line => (
            <Words key={line}>{line}</Words>
          ))}
          <Button kind="plain" label={access.recover.open} onPress={() => router.push('/recover')} />
          <Button kind="plain" label={account.forgot.close} onPress={() => setForgot(false)} />
        </Card>
      ) : (
        <Button kind="plain" label={account.forgot.open} onPress={() => setForgot(true)} />
      )}
      <Words kind="note">{own.version(version)}</Words>
    </Page>
  );
}
