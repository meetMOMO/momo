import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import type { EmergencyContact } from '@meetmomo/momo-contract/api';
import { client, contactDraft, hasPassword, saveContact, server, useApp, type ContactDraft } from '../../src/app.ts';
import { Failure } from '../../src/client.ts';
import { useStay } from '../../src/recovery.tsx';
import { contact as text, day, failed, fill, own } from '../../src/text.ts';
import { Button, Card, Field, Page, Toggle, useInFront, useWork, Waiting, Words } from '../../src/ui.tsx';

type Named = ContactDraft['now'];
const same = (a: Named, b: Named) => a.name.trim() === b.name.trim() && a.phone.trim() === b.phone.trim();

// Who is called in an emergency (MOMO-US-404): seen, replaced, and looked at again after a backup came back. It is somebody
// else's name and number, so they are on this page only and nothing of them is written to the phone.
export default function Contact() {
  const app = useApp();
  const [data, setData] = useState<EmergencyContact>();
  // What is being typed. Kept until it is saved, whatever goes wrong, also when the login ends meanwhile.
  const [draft, setDraft] = useState(contactDraft.read);
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => () => contactDraft.leave(latest.current), []);
  // Who was named here when they said that this person knows, and who was saved.
  const [told, setTold] = useState<Named>();
  const [saved, setSaved] = useState<Named>();
  const reading = useWork();
  const work = useWork();
  const { busy, error } = work;
  // Gone before the answer, nobody would tell them that it was not saved.
  const way = useStay(busy);
  const round = useRef(0);
  const read = useCallback(async () => {
    const mine = ++round.current;
    const next = await client.call<EmergencyContact>('GET', '/contact');
    // An older answer may come after a newer one.
    if (mine === round.current) setData(next);
    return next;
  }, []);
  // Read each time the app comes to the front: it may have been replaced on the web page.
  const { run } = reading;
  const load = useCallback(() => void run(read), [run, read]);
  useInFront(
    useCallback(() => {
      load();
      const listener = AppState.addEventListener('change', state => state === 'active' && load());
      return () => listener.remove();
    }, [load])
  );
  const { known, now }: ContactDraft = draft ?? { known: data ? [data] : [], now: data ?? { name: '', phone: '' } };
  // Somebody else is named there now.
  const foreign = (there: Named) => ![...known, now].some(mine => same(there, mine));
  const stale = !!draft && !!data && foreign(data);
  const agreed = !!told && known.some(before => same(before, told));
  const edit = (change: Partial<Named>) => setDraft({ known, now: { ...now, ...change } });
  const save = () =>
    void work.run(async () => {
      setSaved(undefined);
      if (foreign(await read())) throw new Failure('changed', false);
      // Should the answer get lost, this may be what the server has from then on.
      if (draft) setDraft({ known: [...known, now], now });
      const next = { name: now.name.trim(), phone: now.phone.trim() };
      await saveContact(next);
      setDraft(undefined);
      setTold(undefined);
      setSaved(next);
      // The day it was replaced is known once it was read again.
      setData({ ...next, changed_at: null, check: false });
      load();
    });
  // Nothing at this address: the server does not offer it to phones yet.
  const absent = reading.error?.code === 'not_found' || error?.code === 'not_found';
  const invalid = error?.code === 'invalid_request' || error?.code === 'too_long';
  return (
    <Page>
      <Stack.Screen options={{ title: text.title, ...way }} />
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
          {data.check && <Words>{text.check}</Words>}
          <Field
            label={text.name}
            value={now.name}
            onChangeText={name => edit({ name })}
            maxLength={40}
            autoComplete="off"
            editable={!busy}
          />
          <Field
            label={text.phone}
            value={now.phone}
            onChangeText={phone => edit({ phone })}
            keyboardType="phone-pad"
            maxLength={24}
            autoComplete="off"
            editable={!busy}
          />
          {data.changed_at && <Words kind="note">{fill(text.changed, { date: day(data.changed_at) })}</Words>}
          <Words kind="note">{text.rule}</Words>
          <Toggle
            label={text.told}
            value={agreed}
            disabled={busy}
            onChange={yes => setTold(yes ? known[0] : undefined)}
          />
          {stale ? (
            <>
              <Words kind="danger">{own.agent.changed}</Words>
              {/* Takes the reason why it was not saved along. */}
              <Button
                kind="plain"
                label={own.agent.restart}
                onPress={() => void work.run(async () => setDraft(undefined))}
              />
            </>
          ) : (
            error && (
              <Words kind="danger">
                {error.code === 'changed' ? failed(error) : invalid ? text.errors.invalid : text.errors.unavailable}
              </Words>
            )
          )}
          <Button
            label={busy ? text.saving : text.save}
            busy={busy}
            disabled={!agreed || stale || !now.name.trim() || !now.phone.trim()}
            onPress={save}
          />
          {saved && !draft && same(saved, data) && <Words accessibilityLiveRegion="polite">{text.saved}</Words>}
        </Card>
      ) : reading.error ? (
        <Card>
          <Words kind="danger">{text.errors.missed}</Words>
          <Button kind="plain" label={own.retry} onPress={load} />
        </Card>
      ) : (
        <Waiting />
      )}
    </Page>
  );
}
