import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  complaintCategories,
  complaintKinds,
  protection as rules,
  stopAppeals,
  type ComplaintReceipt,
  type ComplaintRecord
} from '@meetmomo/momo-contract';
import { client, complaintDraft, signOut, useApp, type ComplaintDraft } from '../../src/app.ts';
import { Choices } from '../../src/choices.tsx';
import type { Failure } from '../../src/client.ts';
import { useStay } from '../../src/recovery.tsx';
import { day, fill, own, protection } from '../../src/text.ts';
import { Button, Card, Field, Page, Problem, useLoaded, useWork, Words } from '../../src/ui.tsx';

const { panel: text } = protection;
const explain = ({ code }: Failure) =>
  code === 'limit_reached'
    ? fill(text.errors.limited, { limit: rules.complaintDailyLimit })
    : code === 'invalid_request' || code === 'too_long'
      ? text.errors.invalid
      : code === 'offline' || code === 'busy'
        ? text.errors.unsure
        : text.errors.unavailable;

// Complaints, appeals and the ways out (MOMO-US-013).
export default function Help() {
  const router = useRouter();
  // While the replies are stopped, an appeal against that comes first (AC6).
  const stopped = useApp().account?.stopped;
  const about = stopped ? stopAppeals[stopped] : undefined;
  const [form, setForm] = useState<ComplaintDraft>(() => {
    const before = complaintDraft.read();
    return {
      kind: about ? 'appeal' : 'complaint',
      category: about ?? 'content',
      about,
      // Written before the replies stopped, or started again: the words stay, and what they are about is chosen anew.
      ...(before?.about === about ? before : undefined),
      text: before?.text ?? ''
    };
  });
  const { kind, category, text: details } = form;
  // Going back is no reason to lose it. The list of what was sent has to be looked at, or the chat.
  const write = (change: Partial<ComplaintDraft>) => {
    const next = { ...form, ...change };
    setForm(next);
    complaintDraft.keep(next.text.trim() ? next : undefined);
  };
  const [receipt, setReceipt] = useState<ComplaintReceipt>();
  const before = useLoaded<ComplaintRecord[]>('/complaints');
  const { busy, error, run } = useWork();
  // Gone before the answer, they would find the same words again as if nothing was on its way, and send them twice.
  const way = useStay(busy);
  const leaving = useWork();
  const submit = () =>
    void run(async () => {
      setReceipt(undefined);
      try {
        const complaint = { kind, category, text: details.trim() };
        setReceipt(await client.call<ComplaintReceipt>('POST', '/complaints', complaint));
        write({ text: '' });
      } finally {
        // Without an answer only this list can tell whether it arrived.
        void before.reload();
      }
    });
  return (
    <Page>
      <Stack.Screen options={{ title: text.title, ...way }} />
      <Words>{text.intro}</Words>
      <Words kind="note">{text.localNote}</Words>
      <Card>
        <Choices
          label={text.kind}
          options={complaintKinds.map(kind => [kind, text.kinds[kind]] as const)}
          value={kind}
          onChange={kind => write({ kind })}
          disabled={busy}
        />
        <Choices
          label={text.category}
          options={complaintCategories
            .filter(category => category !== 'age' || about === 'age')
            .map(category => [category, text.categories[category]] as const)}
          value={category}
          onChange={category => write({ category })}
          disabled={busy}
        />
        <Field
          label={text.text}
          value={details}
          onChangeText={text => write({ text })}
          multiline
          maxLength={2000}
          editable={!busy}
        />
        <Words kind="note">{text.textHint}</Words>
        {error && <Words kind="danger">{explain(error)}</Words>}
        <Button label={busy ? text.sending : text.submit} busy={busy} disabled={!details.trim()} onPress={submit} />
        {receipt && (
          <Words selectable accessibilityLiveRegion="polite">
            {fill(text.received, { id: receipt.id })}{' '}
            {fill(text.due, { days: receipt.days, date: day(receipt.due_at) })} {text.keep}
          </Words>
        )}
      </Card>
      <Words kind="heading">{text.history}</Words>
      <Problem error={before.error} retry={before.reload} />
      {before.data?.length === 0 && <Words kind="note">{text.historyEmpty}</Words>}
      {before.data?.map(record => (
        <Card key={record.id}>
          <Words>
            {record.source === 'notice' ? text.fromNotice : text.kindNames[record.kind]} ·{' '}
            {text.categories[record.category]} · {text.states[record.state]}
          </Words>
          <Words kind="note" selectable>
            {record.id}
          </Words>
          {record.source === 'form' && <Words>{record.text ?? text.cleared}</Words>}
          {record.answer && record.answered_at && (
            <Words selectable>{fill(text.answer, { date: day(record.answered_at), text: record.answer })}</Words>
          )}
          <Words kind="note">{day(record.created_at)}</Words>
        </Card>
      ))}
      <Words kind="heading">{text.exit}</Words>
      <Problem error={leaving.error} />
      <Button kind="plain" label={text.logout} busy={leaving.busy} onPress={() => void leaving.run(signOut)} />
      <Button
        kind="danger"
        label={own.deleteAll}
        onPress={() => router.push({ pathname: '/settings/memory', params: { delete: 'all' } })}
      />
    </Page>
  );
}
