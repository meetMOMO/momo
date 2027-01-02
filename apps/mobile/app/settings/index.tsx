import { Stack, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import type { Channels } from '@meetmomo/momo-contract';
import { client, hasPassword, knowAccount, signOut, useApp, usesApple, version } from '../../src/app.ts';
import { Receivers, serviceName } from '../../src/receivers.tsx';
import { microphone } from '../../src/sound.ts';
import { access, account as wording, contact, devices, memory, own, protection, ui } from '../../src/text.ts';
import { Button, Card, Page, Problem, Toggle, useInFront, useLoaded, useWork, Waiting, Words } from '../../src/ui.tsx';
import { useWatch } from '../../src/watch.ts';

export default function Settings() {
  const router = useRouter();
  const app = useApp();
  const name = app.account?.user.replace(/^local:/, '') ?? '';
  const { data, error, reload } = useLoaded<Channels>('/channels');
  const work = useWork();
  const leaving = useWork();
  const watch = useWatch();
  // Without an answer the page shows what holds for every account.
  const know = useCallback(() => void knowAccount().catch(() => {}), []);
  const [permission, setPermission] = useState<Awaited<ReturnType<typeof microphone.state>>>();
  // Looked at again on the way back from the system's own settings.
  const seen = useRef(false);
  useInFront(
    useCallback(() => {
      // Another voice may send the text of replies somewhere else (MOMO-US-411).
      if (seen.current) void reload();
      seen.current = true;
      const look = () => {
        void microphone.state().then(setPermission);
        know();
      };
      look();
      const listener = AppState.addEventListener('change', state => state === 'active' && look());
      return () => listener.remove();
    }, [know, reload])
  );
  const available = data?.available;
  return (
    <Page>
      <Stack.Screen options={{ title: own.settings }} />
      <Card>
        {app.account?.agent && (
          <Button kind="plain" label={ui('agentSettings')} onPress={() => router.push('/settings/momo')} />
        )}
        <Button kind="plain" label={memory.title} onPress={() => router.push('/settings/memory')} />
        <Button kind="plain" label={devices.title} onPress={() => router.push('/settings/devices')} />
        {watch?.paired && (
          <Button kind="plain" label={own.watch.title} onPress={() => router.push('/settings/watch')} />
        )}
        {hasPassword(app) && (
          <>
            <Button kind="plain" label={wording.password.title} onPress={() => router.push('/settings/password')} />
            <Button kind="plain" label={access.code.open} onPress={() => router.push('/settings/recovery')} />
          </>
        )}
        {app.account?.contact && (
          <Button kind="plain" label={contact.title} onPress={() => router.push('/settings/contact')} />
        )}
        <Button kind="plain" label={protection.entry} onPress={() => router.push('/settings/help')} />
      </Card>
      <Card>
        <Problem
          error={error ?? work.error}
          retry={
            error &&
            (() => {
              void reload();
              know();
            })
          }
        />
        {!data && !error && <Waiting />}
        {available?.speech && (
          <Toggle
            label={own.speech.label}
            hint={own.speech.hint(
              available.speechService && `${serviceName(available.speechService)} (${available.speechReceiver})`
            )}
            value={data!.speech}
            disabled={work.busy}
            // The address goes along, so that nobody agrees to one receiver and gets another.
            onChange={enabled =>
              void work
                .run(() =>
                  client.call('PUT', '/speech', {
                    enabled,
                    ...(available.speechReceiver && { receiver: available.speechReceiver })
                  })
                )
                .then(reload)
            }
          />
        )}
        <Words>{own.microphone.label}</Words>
        <Words kind="note">
          {permission === 'granted'
            ? own.microphone.on
            : permission === 'denied'
              ? own.microphone.off
              : own.microphone.ask}
        </Words>
        <Button kind="plain" label={own.systemSettings} onPress={() => void Linking.openSettings()} />
      </Card>
      {available && <Receivers {...available} />}
      {usesApple(app) && <Words kind="note">{own.apple.account(name)}</Words>}
      <Problem error={leaving.error} />
      <Button
        kind="danger"
        label={ui('logout', { user: name })}
        busy={leaving.busy}
        onPress={() => void leaving.run(signOut)}
      />
      <Words kind="note">{own.version(version)}</Words>
    </Page>
  );
}
