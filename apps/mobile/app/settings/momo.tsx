import { Stack, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { agentVoices, type AgentProfile, type Channels } from '@meetmomo/momo-contract';
import { client, current, reloadAccount, saveAgent, useApp } from '../../src/app.ts';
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
  // What is being typed, and what was saved when that began. Kept until it is saved, whatever goes wrong.
  const [draft, setDraft] = useState<{ before: AgentProfile; now: AgentProfile }>();
  const [saved, setSaved] = useState(false);
  const reading = useWork();
  const work = useWork();
  // Read each time the page comes to the front: somebody may have changed it on the web page, or the voice on the next page.
  const read = reading.run;
  const load = useCallback(
    () =>
      void read(async () => {
        const [next] = await Promise.all([client.call<Channels>('GET', '/channels'), reloadAccount()]);
        setChannels(next);
      }),
    [read]
  );
  useInFront(load);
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
  const shown = draft?.now ?? agent;
  const stale = !!draft && !same(agent, draft.before) && !same(agent, draft.now);
  const edit = (change: Partial<AgentProfile>) => {
    setSaved(false);
    setDraft({ before: draft?.before ?? agent, now: { ...shown, ...change } });
  };
  const save = () =>
    void work.run(async () => {
      const { name, description, style, voice } = shown;
      // A voice picked elsewhere since then stays. Nothing that is written here is in its way.
      const wanted = { name, description, style, voice: voice === draft?.before.voice ? agent.voice : voice };
      try {
        await saveAgent({ ...wanted, version: agent.version });
      } catch (error) {
        if (!(error instanceof Failure) || error.code !== 'changed') throw error;
        await reloadAccount();
        // The answer to the try before got lost, and this is what is saved already.
        const now = current().account?.agent;
        if (!now || !same(now, wanted) || now.voice !== wanted.voice) throw error;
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
          value={shown.name}
          onChangeText={name => edit({ name })}
          maxLength={24}
          editable={!work.busy}
        />
        <Field
          label={text.role}
          value={shown.description}
          onChangeText={description => edit({ description })}
          placeholder={text.rolePlaceholder}
          multiline
          maxLength={300}
          editable={!work.busy}
        />
        <Field
          label={text.style}
          value={shown.style}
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
              value={shown.voice === 'Vivian' ? 'Vivian' : 'Serena'}
              onChange={voice => edit({ voice })}
              disabled={work.busy}
            />
            <Words kind="note">{text.voiceHint}</Words>
          </>
        )}
        {stale ? (
          <>
            <Words kind="danger">{own.agent.changed}</Words>
            <Button kind="plain" label={own.agent.restart} onPress={() => setDraft(undefined)} />
          </>
        ) : work.error?.code === 'invalid_request' ? (
          <Words kind="danger">{text.invalidName}</Words>
        ) : (
          <Problem error={work.error} />
        )}
        <Button
          label={work.busy ? text.saving : text.save}
          busy={work.busy}
          disabled={!draft || stale || !shown.name.trim()}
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
