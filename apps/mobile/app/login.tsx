import * as Apple from 'expo-apple-authentication';
import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, useColorScheme, useWindowDimensions, View } from 'react-native';
import {
  askSignup,
  platform,
  server,
  signIn,
  signInWithApple,
  signupOffered,
  useApp,
  version,
  withApple
} from '../src/app.ts';
import { askApple } from '../src/apple.ts';
import type { Failure } from '../src/client.ts';
import { access, account, noticeFor, own, signup, ui } from '../src/text.ts';
import { Button, Card, Field, Page, Problem, useInFront, useWork, Words, type Typed } from '../src/ui.tsx';

// Apple's own button, which is the only one it allows. It follows neither the dark look, the size of the letters nor
// `disabled` by itself, and must not be smaller than the button next to it.
function AppleButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  const dark = useColorScheme() === 'dark';
  const { fontScale } = useWindowDimensions();
  const { WHITE, BLACK } = Apple.AppleAuthenticationButtonStyle;
  return (
    <View pointerEvents={busy ? 'none' : 'auto'} style={{ opacity: busy ? 0.5 : 1 }}>
      <Apple.AppleAuthenticationButton
        buttonType={Apple.AppleAuthenticationButtonType.SIGN_IN}
        buttonStyle={dark ? WHITE : BLACK}
        cornerRadius={12}
        style={{ width: '100%', height: Math.max(48, 24 + 22 * fontScale) }}
        onPress={onPress}
      />
    </View>
  );
}

export default function Login() {
  const router = useRouter();
  const app = useApp();
  const { expired, untold, staff } = app;
  const offered = signupOffered(app);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [forgot, setForgot] = useState(false);
  const second = useRef<Typed>(null);
  const { busy, error, run } = useWork();
  // Looked at again whenever the page comes back: signup may have opened, or the network may be there now.
  const [missed, setMissed] = useState<Failure>();
  const ask = useCallback(() => void askSignup().then(setMissed), []);
  useInFront(
    useCallback(() => {
      ask();
      const listener = AppState.addEventListener('change', state => state === 'active' && ask());
      return () => listener.remove();
    }, [ask])
  );
  const enter = () => void run(() => signIn(user.trim(), password, own.clientName[platform]));
  const enterWithApple = () =>
    void run(async () => {
      const vouched = await askApple();
      if (vouched && !(await signInWithApple(vouched, own.clientName[platform]))) router.push('/signup');
    });
  return (
    <Page bare>
      <Words kind="title">{ui('loginTitle')}</Words>
      <Words kind="note">{noticeFor(staff)}</Words>
      {expired && <Words kind="danger">{account.expired}</Words>}
      {untold && <Words kind="danger">{own.untold}</Words>}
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
        {error?.code === 'new_password_needed' && (
          // Only the web page takes a temporary password (MOMO-US-502). The address is the one this app was built with, and
          // nothing that was typed here goes along.
          <>
            <Words selectable>{server}</Words>
            <Button kind="plain" label={own.openPage} onPress={() => void Linking.openURL(server).catch(() => {})} />
          </>
        )}
        <Button label={ui('login')} busy={busy} disabled={!user.trim() || !password} onPress={enter} />
        {withApple && app.signup?.apple && <AppleButton busy={busy} onPress={enterWithApple} />}
      </Card>
      {offered === 'open' && (
        <Button
          kind="plain"
          label={app.signup!.anyone ? signup.anyone.open : signup.open}
          disabled={busy}
          onPress={() => router.push('/signup')}
        />
      )}
      {!app.signup && !error && <Problem error={missed} retry={ask} />}
      {offered === 'outdated' && <Words kind="note">{own.signup.outdated}</Words>}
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
