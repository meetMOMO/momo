import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { Channels } from '@meetmomo/momo-contract';
import { onboardingFacets, onboardingItems, type OnboardingItem } from '@meetmomo/momo-wording';
import { client, reloadAccount, useApp } from '../src/app.ts';
import { Failure } from '../src/client.ts';
import { Receivers } from '../src/receivers.tsx';
import { noticeFor, onboarding } from '../src/text.ts';
import { Button, Card, Page, Problem, Toggle, useLoaded, useWork, Words } from '../src/ui.tsx';

type Selected = Record<OnboardingItem, boolean>;
const none: Selected = { memory: false, events: false, reflection: false, people: false, traits: false };

// Before the first message (MOMO-US-112, 613): who receives what is written, and what may be remembered. Nothing is on
// until the user says so.
export default function Welcome() {
  const router = useRouter();
  const { staff } = useApp();
  const channels = useLoaded<Channels>('/channels');
  const [selected, setSelected] = useState(none);
  const [elsewhere, setElsewhere] = useState(false);
  const { busy, error, run } = useWork();
  const finish = (body: object) =>
    void run(async () => {
      try {
        await client.call('POST', '/onboarding', body);
      } catch (error) {
        // Decided on another phone or page meanwhile. What holds is on the memory page.
        if (!(error instanceof Failure) || error.code !== 'changed') throw error;
        await reloadAccount();
        return setElsewhere(true);
      }
      await reloadAccount();
      router.replace('/');
    });
  if (elsewhere)
    return (
      <Page bare>
        <Words>{onboarding.resolved}</Words>
        <Button label={onboarding.hint.dismiss} onPress={() => router.replace('/')} />
      </Page>
    );
  return (
    <Page bare>
      <Words kind="title">{onboarding.title}</Words>
      <Words kind="note">{noticeFor(staff)}</Words>
      <Problem error={channels.error} retry={channels.reload} />
      {channels.data && <Receivers {...channels.data.available} />}
      <Words>{onboarding.intro}</Words>
      <Words>{onboarding.scope}</Words>
      <Words>{onboarding.dependency}</Words>
      {onboardingItems.map(item => (
        <Card key={item}>
          <Toggle
            label={onboarding.items[item].label}
            value={selected[item]}
            disabled={busy || (item !== 'memory' && !selected.memory)}
            // Turning memory off clears the others, so nothing stays chosen unseen.
            onChange={on => setSelected(before => (item === 'memory' && !on ? none : { ...before, [item]: on }))}
          />
          {onboardingFacets.map(facet => (
            <Words kind="note" key={facet}>
              {onboarding.facets[facet]}：{onboarding.items[item][facet]}
            </Words>
          ))}
        </Card>
      ))}
      <Problem error={error} />
      <Button
        label={onboarding.start}
        busy={busy}
        disabled={!channels.data}
        onPress={() => finish({ action: 'choose', ...selected })}
      />
      <Button
        kind="plain"
        label={onboarding.skip}
        disabled={busy || !channels.data}
        onPress={() => finish({ action: 'skip' })}
      />
      <Words kind="note">{onboarding.skipNote}</Words>
    </Page>
  );
}
