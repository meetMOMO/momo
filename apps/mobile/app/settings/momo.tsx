import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { agentVoices, type AgentProfile, type Channels } from '@meetmomo/momo-contract';
import { client, current, profileDraft, reloadAccount, saveAgent, useApp, type ProfileDraft } from '../../src/app.ts';
import { Choices } from '../../src/choices.tsx';
import { Failure } from '../../src/client.ts';
import { serviceName } from '../../src/receivers.tsx';
import { agent as text, own, ui } from '../../src/text.ts';
import { Button, Card, Field, Page, Problem, useInFront, useWork, Waiting, Words } from '../../src/ui.tsx';

type Written = Pick<AgentProfile, 'name' | 'description' | 'style'>;
const same = (a: Written, b: Written) =>
  (['name', 'description', 'style'] as const).every(field => a[field].trim() === b[field].trim());

// What Momo is called, how it introduces itself and talks, and its voice, as on the web page (MOMO-US-017, 411, 611).
export default function Momo() {
  const router = useRouter();
  const agent = useApp().account?.agent;
  const [channels, setChannels] = useState<Channels>();
  // What is being typed. Kept until it is saved, whatever goes wrong, also when the login ends meanwhile.
  const [draft, setDraft] = useState(profileDraft.read);
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => () => profileDraft.leave(latest.current), []);
  const [saved, setSaved] = useState(false);
  const reading = useWork();
  const work = useWork();
  // Read each time the page or the app comes to the front: somebody may have changed it on the web page, or the voice on
  // the next page.
  const read = reading.run;
  const load = useCallback(
    () =>
      void read(async () => {
        const [next] = await Promise.all([client.call<Channels>('GET', '/channels'), reloadAccount()]);
        setChannels(next);
      }),
    [read]
  );
  useInFront(
    useCallback(() => {
      load();
      const listener = AppState.addEventListener('change', state => state === 'active' && load());
      return () => listener.remove();
    }, [load])
  );
  const title = <Stack.Screen options={{ title: ui('agentSettings') }} />;
  if (!channels || !agent)
    return (
      <Page>
        {title}
        <Problem error={reading.error} retry={load} />
        {!reading.error && !channels && <Waiting />}
        {/* An older server keeps the one Momo there is. */}
        {channels && <Words>{own.failures.refused}</Words>}
      </Page>
    );
  const { known, now }: ProfileDraft = draft ?? {
    known: [agent],
    now: { name: agent.name, description: agent.description, style: agent.style }
  };
  // Somebody else has written what is saved now.
  const foreign = (saved: Written) => ![...known, now].some(mine => same(saved, mine));
  const stale = !!draft && foreign(agent);
  const edit = (change: Partial<ProfileDraft['now']>) => {
    setSaved(false);
    setDraft({ known, now: { ...now, ...change } });
  };
  const save = () =>
    void work.run(async () => {
      // Should the answer get lost, this may be what the server has from then on.
      setDraft({ known: [...known, now], now });
      for (let again = false; ; again = true) {
        const there = current().account?.agent;
        if (!there || foreign(there)) throw new Failure('changed', false);
        // A voice picked elsewhere stays, unless another one was picked here.
        const voice = now.voice ?? there.voice;
        // The answer to the try before got lost, and all of this is saved already.
        if (again && same(there, now) && there.voice === voice) break;
        try {
          await saveAgent({ ...now, voice, version: there.version });
          break;
        } catch (error) {
          if (!(error instanceof Failure) || error.code !== 'changed') throw error;
          await reloadAccount();
          // Once more on top of what is saved now, unless that is somebody else's.
          if (again) throw error;
        }
      }
      setDraft(undefined);
      setSaved(true);
    });
  const { available } = channels;
  return (
    <Page>
      {title}
      <Words>{text.description}</Words>
      <Problem error={reading.error} retry={load} />
      <Card>
        <Field
          label={text.name}
          value={now.name}
          onChangeText={name => edit({ name })}
          maxLength={24}
          editable={!work.busy}
        />
        <Field
          label={text.role}
          value={now.description}
          onChangeText={description => edit({ description })}
          placeholder={text.rolePlaceholder}
          multiline
          maxLength={300}
          editable={!work.busy}
        />
        <Field
          label={text.style}
          value={now.style}
          onChangeText={style => edit({ style })}
          placeholder={text.stylePlaceholder}
          multiline
          maxLength={120}
          editable={!work.busy}
        />
        {/* One of Momo's own two is saved with the rest. */}
        {available.speech && !available.speechReceiver && (
          <>
            <Choices
              label={text.voice}
              options={agentVoices.map(voice => [voice, voice] as const)}
              value={(now.voice ?? agent.voice) === 'Vivian' ? 'Vivian' : 'Serena'}
              onChange={voice => edit({ voice })}
              disabled={work.busy}
            />
            <Words kind="note">{text.voiceHint}</Words>
          </>
        )}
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
        ) : work.error?.code === 'invalid_request' ? (
          <Words kind="danger">{text.invalidName}</Words>
        ) : (
          <Problem error={work.error} />
        )}
        <Button
          label={work.busy ? text.saving : text.save}
          busy={work.busy}
          disabled={!draft || stale || !now.name.trim()}
          onPress={save}
        />
        {saved && <Words accessibilityLiveRegion="polite">{text.saved}</Words>}
      </Card>
      {/* One of an outside service has a page of its own and holds as soon as it is picked. */}
      {available.speech && available.speechReceiver && (
        <Card>
          <Words>{text.voice}</Words>
          {available.speechService && <Words kind="note">{serviceName(available.speechService)}</Words>}
          <Button
            kind="plain"
            label={text.changeVoice}
            disabled={work.busy}
            onPress={() => router.push('/settings/voice')}
          />
        </Card>
      )}
    </Page>
  );
}
