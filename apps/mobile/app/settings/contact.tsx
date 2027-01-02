import { Stack } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import type { EmergencyContact } from '@meetmomo/momo-contract/api';
import { hasPassword, saveContact, server, useApp } from '../../src/app.ts';
import { contact as text, day, fill, own } from '../../src/text.ts';
import { Button, Card, Field, Page, Toggle, useLoaded, useWork, Waiting, Words } from '../../src/ui.tsx';

// Who is called in an emergency (MOMO-US-404): seen, replaced, and looked at again after a backup came back. It is somebody
// else's name and number, so they are on this page only and nothing of them stays on the phone.
export default function Contact() {
  const app = useApp();
  const { data, error: missed, reload } = useLoaded<EmergencyContact>('/contact');
  const { busy, error, run } = useWork();
  const [typed, setTyped] = useState<{ name?: string; phone?: string }>({});
  const [told, setTold] = useState(false);
  const [saved, setSaved] = useState(false);
  const { name, phone } = { name: '', phone: '', ...data, ...typed };
  const write = (change: typeof typed) => {
    setTyped({ ...typed, ...change });
    setSaved(false);
  };
  async function save() {
    setSaved(false);
    if (!(await run(() => saveContact({ name: name.trim(), phone: phone.trim() })))) return;
    setTold(false);
    setSaved(true);
    // For the day it was replaced.
    await reload();
  }
  // Nothing at this address: the server does not offer it to phones yet.
  const absent = missed?.code === 'not_found' || error?.code === 'not_found';
  const invalid = error?.code === 'invalid_request' || error?.code === 'too_long';
  return (
    <Page>
      <Stack.Screen options={{ title: text.title }} />
      <Words>{text.hint}</Words>
      {absent ? (
        <Card>
          <Words>{own.contact.absent}</Words>
          <Words>{hasPassword(app) ? own.contact.page : own.contact.noPage}</Words>
          {hasPassword(app) && (
            <>
              <Words selectable>{server}</Words>
              <Button kind="plain" label={own.openPage} onPress={() => void Linking.openURL(server).catch(() => {})} />
            </>
          )}
        </Card>
      ) : data ? (
        <Card>
          {data.check && !saved && <Words>{text.check}</Words>}
          <Field
            label={text.name}
            value={name}
            onChangeText={name => write({ name })}
            maxLength={40}
            autoComplete="off"
            editable={!busy}
          />
          <Field
            label={text.phone}
            value={phone}
            onChangeText={phone => write({ phone })}
            keyboardType="phone-pad"
            maxLength={24}
            autoComplete="off"
            editable={!busy}
          />
          {data.changed_at && <Words kind="note">{fill(text.changed, { date: day(data.changed_at) })}</Words>}
          <Words kind="note">{text.rule}</Words>
          <Toggle label={text.told} value={told} disabled={busy} onChange={setTold} />
          {error && <Words kind="danger">{invalid ? text.errors.invalid : text.errors.unavailable}</Words>}
          <Button
            label={busy ? text.saving : text.save}
            busy={busy}
            disabled={!told || !name.trim() || !phone.trim()}
            onPress={() => void save()}
          />
          {saved && <Words accessibilityLiveRegion="polite">{text.saved}</Words>}
        </Card>
      ) : missed ? (
        <Card>
          <Words kind="danger">{text.errors.missed}</Words>
          <Button kind="plain" label={own.retry} onPress={() => void reload()} />
        </Card>
      ) : (
        <Waiting />
      )}
    </Page>
  );
}
