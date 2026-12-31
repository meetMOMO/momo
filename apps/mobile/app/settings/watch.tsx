import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import type { LoginRecord } from '@meetmomo/momo-contract';
import { client } from '../../src/app.ts';
import { devices, own } from '../../src/text.ts';
import { Button, Card, Page, Problem, useLoaded, useWork, Waiting, Words } from '../../src/ui.tsx';
import { signInWatch, signOutWatch, standing, useWatch } from '../../src/watch.ts';

const text = own.watch;

// Whether Momo is on the watch and who is logged in there (MOMO-US-609).
export default function WatchPage() {
  const watch = useWatch();
  const logins = useLoaded<LoginRecord[]>('/sessions');
  const [user, setUser] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const { busy, error, run } = useWork();
  const { reload } = logins;
  const { login, version, user: holder } = watch?.reported ?? {};
  useEffect(() => void client.user().then(setUser), []);
  // It logged in or out, perhaps by itself, so the list from before is no longer right.
  useEffect(() => void reload(), [reload, login]);
  const act = async (work: () => Promise<unknown>) => {
    await run(work);
    setLeaving(false);
    await reload();
  };
  const stands = watch && user && logins.data && standing(watch, user, logins.data);
  const signIn = (label: string) => (
    <>
      {!watch?.reachable && <Words kind="note">{text.away}</Words>}
      <Button label={label} busy={busy} disabled={!watch?.reachable} onPress={() => void act(signInWatch)} />
    </>
  );
  return (
    <Page>
      <Stack.Screen options={{ title: text.title }} />
      <Problem error={logins.error} retry={() => void reload()} />
      {!stands && !logins.error && <Waiting />}
      {stands && (
        <Card>
          <Words kind="heading" accessibilityLiveRegion="polite">
            {stands === 'missing'
              ? text.missing.title
              : stands === 'other'
                ? text.other.title(holder!.replace(/^local:/, ''))
                : stands === 'signed_in'
                  ? text.signedIn.title
                  : text.signedOut.title}
          </Words>
          <Words>
            {text[stands === 'signed_in' ? 'signedIn' : stands === 'signed_out' ? 'signedOut' : stands].text}
          </Words>
          <Problem error={error} />
          {stands === 'signed_out' && signIn(text.signIn)}
          {stands === 'other' && signIn(text.replace)}
          {(stands === 'signed_in' || stands === 'other') &&
            (leaving ? (
              <>
                <Button
                  kind="danger"
                  label={text.confirm}
                  busy={busy}
                  onPress={() => void act(() => signOutWatch(watch))}
                />
                <Button kind="plain" label={devices.cancel} onPress={() => setLeaving(false)} />
              </>
            ) : (
              <Button kind="danger" label={text.signOut} disabled={busy} onPress={() => setLeaving(true)} />
            ))}
          {version && <Words kind="note">{own.version(version)}</Words>}
        </Card>
      )}
    </Page>
  );
}
