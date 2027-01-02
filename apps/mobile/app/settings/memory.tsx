import { File, Paths } from 'expo-file-system';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  waitsForAnswer,
  type Channels,
  type DeletionPlan,
  type DeletionReceipt,
  type ExportTicket,
  type MemoryNote,
  type MemoryProposal,
  type MemoryStatus,
  type NoteSaved,
  type PersonEdit,
  type PersonRecord,
  type TraitRecord
} from '@meetmomo/momo-contract';
import { deletedNames, describeUnderstanding } from '@meetmomo/momo-wording';
import { client, eraseAll, knowAccount, useApp, usesApple, withApple, type Receipt } from '../../src/app.ts';
import { askApple } from '../../src/apple.ts';
import { Choices } from '../../src/choices.tsx';
import { Failure } from '../../src/client.ts';
import { Progress } from '../../src/progress.tsx';
import { Receivers } from '../../src/receivers.tsx';
import { language, memory as text, own, people as understanding } from '../../src/text.ts';
import {
  Button,
  Card,
  Field,
  Page,
  Problem,
  Toggle,
  useInFront,
  useLoaded,
  useWork,
  Waiting,
  Words
} from '../../src/ui.tsx';

type Action = 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw';
type Act = (item: MemoryProposal, action: Action, edit?: object) => void;
type Key = DeletionPlan['key'];
type Preview = (key: Key, extras?: number[], item?: string) => void;
type Person = MemoryProposal & { kind: 'person'; proposal: PersonRecord };
type Trait = MemoryProposal & { kind: 'trait'; proposal: TraitRecord };

const kindOf = (item: MemoryProposal) =>
  item.kind === 'habit'
    ? text.habitKind
    : item.kind === 'event'
      ? item.proposal?.replaces
        ? text.rescheduleKind
        : text.eventKind
      : item.kind === 'told'
        ? text.toldKind(item.device)
        : (describeUnderstanding(item, understanding)?.kind ?? '');
const describe = (item: MemoryProposal) =>
  item.kind === 'habit'
    ? text.habitText
    : item.kind === 'event'
      ? `${item.proposal?.date ?? ''} · ${item.proposal?.title ?? ''}`
      : item.kind === 'told'
        ? (item.proposal?.facts ?? []).map(({ key, value }) => `${text.names[key]}：${value}`).join('，')
        : (describeUnderstanding(item, understanding)?.describe ?? '');

// Without a clear answer the server may have done it all the same (MOMO-US-103).
const unclear = (error: unknown) => {
  const open = error instanceof Failure && (error.code === 'offline' || error.code === 'busy');
  throw open ? new Failure('unconfirmed', true) : error;
};

// What Momo may remember, what it does remember, and getting it out or rid of it (MOMO-US-613). The rules are the
// server's. This page only shows them and asks first.
export default function Memory() {
  const router = useRouter();
  const {
    delete: wanted,
    note: opened,
    waiting: first
  } = useLocalSearchParams<{ delete?: string; note?: string; waiting?: string }>();
  const { data, error, reload } = useLoaded<MemoryStatus>('/memory');
  const { busy, error: problem, run } = useWork();
  const [plan, setPlan] = useState<DeletionPlan>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Deleting everything also ends what Apple keeps, which only Apple's own sheet can allow (MOMO-US-615). Closing it
  // deletes nothing: whoever does that may have changed their mind. After it there is a way without Apple.
  const app = useApp();
  const asksApple = withApple && usesApple(app);
  const [unconfirmed, setUnconfirmed] = useState(false);
  // Proposals come a little after a conversation, so the page looks again while it is open.
  useInFront(
    useCallback(() => {
      const timer = setInterval(() => void reload(), 5000);
      return () => clearInterval(timer);
    }, [reload])
  );
  // Whatever became of it, what is shown is read again.
  const change = useCallback(
    async (work: () => Promise<unknown>) => {
      const done = await run(() => work().catch(unclear));
      await reload();
      return done;
    },
    [run, reload]
  );
  const act: Act = (item, action, edit = {}) =>
    void change(() => client.call('POST', `/candidates/${item.id}/${action}`, { revision: item.revision, ...edit }));
  const editPerson = (id: string, body: PersonEdit) => change(() => client.call('POST', `/people/${id}`, body));
  const reword = async (note: MemoryNote, words: string) => {
    let refused: NoteSaved['refused'];
    await change(async () => {
      ({ refused } = await client.call<NoteSaved>('POST', `/notes/${note.id}`, {
        revision: note.revision,
        text: words
      }));
    });
    return refused;
  };
  const preview = useCallback<Preview>(
    (key, extras = [], item) =>
      void run(async () => {
        if (key === 'all' && withApple) await knowAccount();
        setPlan(await client.call<DeletionPlan>('POST', '/deletions/preview', { key, extras, ...(item && { item }) }));
      }),
    [run]
  );
  // From the page with the ways out.
  const asked = useRef(wanted);
  useEffect(() => {
    if (asked.current !== 'all') return;
    asked.current = undefined;
    preview('all');
  }, [preview]);

  const confirm = ({ key, revision, extras, item }: DeletionPlan, alone = false) =>
    void run(async () => {
      let appleCode: string | undefined;
      if (key === 'all' && asksApple && !alone) {
        appleCode = (await askApple().catch(() => undefined))?.code;
        if (!appleCode) return setUnconfirmed(true);
      }
      // From here on nobody can promise that nothing was deleted.
      setUnconfirmed(false);
      const send = async () => ({
        // Afterwards nobody is logged in any more.
        user: (await client.user())!,
        ...(await client.call<DeletionReceipt>('POST', '/deletions', {
          key,
          revision,
          extras,
          ...(item && { item }),
          ...(appleCode && { appleCode })
        }))
      });
      setDeleting(true);
      try {
        if (key === 'all') return await eraseAll(send).catch(unclear);
        setReceipt(await send().catch(unclear));
        setPlan(undefined);
      } finally {
        setDeleting(false);
      }
      await reload();
    });
  const save = () =>
    void run(async () => {
      setExporting(true);
      try {
        await exportAll();
      } finally {
        setExporting(false);
      }
    });

  if (plan)
    return (
      <Page>
        <Stack.Screen options={{ title: text.manageData }} />
        <Deletion
          plan={plan}
          busy={busy}
          deleting={deleting}
          preview={preview}
          cancel={() => {
            setPlan(undefined);
            setUnconfirmed(false);
          }}
          confirm={confirm}
          apple={plan.key !== 'all' || !asksApple ? undefined : unconfirmed ? 'unconfirmed' : 'ask'}
        />
        <Problem error={problem} />
      </Page>
    );
  const settings = data;
  const candidates = settings?.enabled ? settings.candidates : [];
  const waiting = candidates.filter(waitsForAnswer);
  const missed = candidates.filter(({ state, expired }) => state === 'proposed' && expired);
  const decided = candidates.filter(
    ({ state, kind }) => state !== 'proposed' && (kind === 'event' || kind === 'habit')
  );
  const people = candidates.filter(
    (item): item is Person =>
      item.kind === 'person' &&
      !item.subject_id &&
      (item.state === 'confirmed' || item.state === 'ended') &&
      !!item.proposal &&
      !('action' in item.proposal)
  );
  const traits = candidates.filter(
    (item): item is Trait => item.kind === 'trait' && item.state === 'confirmed' && !!item.proposal
  );
  const proposals = (
    <>
      <Words kind="heading">
        {text.proposals}
        {waiting.length ? ` · ${waiting.length}` : ''}
      </Words>
      {!waiting.length && <Words kind="note">{text.noProposals}</Words>}
      {waiting.map(item => (
        <Proposal key={`${item.id}/${item.revision}`} item={item} act={act} busy={busy} />
      ))}
      {missed.map(item => (
        <Card key={item.id}>
          <Words>
            {kindOf(item)} · {describe(item)}
          </Words>
          <Words kind="note">
            {text.missed} · {text.sourceMessage(item.source_no)}
          </Words>
          <Button kind="plain" label={text.rejectCandidate} disabled={busy} onPress={() => act(item, 'reject')} />
        </Card>
      ))}
    </>
  );
  return (
    <Page>
      <Stack.Screen options={{ title: text.title }} />
      {/* Opened from the chat's line about them, they come first, as the note that was just kept does. */}
      {first && settings?.enabled && proposals}
      <Words>{text.description}</Words>
      <Problem error={error} retry={reload} />
      <Problem error={problem} />
      {receipt && <Progress receipt={receipt} />}
      {!settings && !error && <Waiting />}
      {settings && (
        <Card>
          <Toggle
            label={text.allowLongTerm}
            value={settings.enabled}
            disabled={busy}
            onChange={enabled => void change(() => client.call('PUT', '/memory', { enabled }))}
          />
          {(
            [
              ['events', text.allowEvents],
              ['reflection', text.allowReflection],
              ['people', text.allowPeople],
              ['traits', text.allowTraits]
            ] as const
          ).map(([name, label]) => (
            <Toggle
              key={name}
              label={label}
              value={settings.enabled && settings[name]}
              disabled={busy || !settings.enabled}
              onChange={on => void change(() => client.call('PUT', '/memory/features', { [name]: on }))}
            />
          ))}
          <Words kind="note">{text.featureHint}</Words>
          {settings.enabled && settings.events && !settings.timezone && <Words>{text.timezoneMissing}</Words>}
        </Card>
      )}
      {settings?.enabled && settings.notes && (
        <>
          <Words kind="heading">{text.names.notes}</Words>
          <Words kind="note">{settings.notes.length ? text.notes.hint : text.notes.empty}</Words>
          {/* The one just kept, opened from the chat, comes first. */}
          {[...settings.notes]
            .sort((a, b) => Number(b.id === opened) - Number(a.id === opened))
            .map(note => (
              <NoteCard
                key={`${note.id}/${note.revision}`}
                note={note}
                busy={busy}
                reword={reword}
                decide={action =>
                  void change(() =>
                    client.call('POST', `/candidates/${note.id}/${action}`, { revision: note.revision })
                  )
                }
                forget={() => preview('notes', [], note.id)}
              />
            ))}
        </>
      )}
      {settings?.enabled && (
        <>
          {!first && proposals}
          {decided.length > 0 && <Words kind="heading">{text.confirmed}</Words>}
          {decided.map(item => (
            <Card key={item.id}>
              <Words>
                {kindOf(item)} · {describe(item)}
              </Words>
              {item.state === 'held' && <Words>{text.notes.held}</Words>}
              <Words kind="note">
                {[...statusOf(item), ...(item.sources ?? [item.source_no]).map(text.sourceMessage)].join(' · ')}
              </Words>
              {item.state === 'held' && (
                <>
                  <Button label={text.notes.keep} disabled={busy} onPress={() => act(item, 'confirm')} />
                  <Button kind="danger" label={text.notes.drop} disabled={busy} onPress={() => act(item, 'reject')} />
                </>
              )}
              {item.state === 'confirmed' && item.kind === 'event' && !item.expired && (
                <Button kind="plain" label={text.endCandidate} disabled={busy} onPress={() => act(item, 'end')} />
              )}
              {item.state === 'confirmed' && (
                <Button
                  kind="plain"
                  label={text.withdrawCandidate}
                  disabled={busy}
                  onPress={() => act(item, 'withdraw')}
                />
              )}
            </Card>
          ))}
          {(settings.people || people.length > 0) && <Words kind="heading">{understanding.people}</Words>}
          {settings.people && !people.length && <Words kind="note">{understanding.noPeople}</Words>}
          {people.map(person => (
            <PersonCard
              key={`${person.id}/${person.revision}`}
              person={person}
              // Somebody added by hand has no messages (source 0). Who was noted keeps theirs, so only the other way round.
              others={people.filter(
                ({ id, proposal, source_no }) =>
                  id !== person.id &&
                  (proposal.relation === 'pet') === (person.proposal.relation === 'pet') &&
                  (!person.source_no || source_no)
              )}
              busy={busy}
              act={act}
              edit={editPerson}
              preview={preview}
            />
          ))}
          {traits.length > 0 && <Words kind="heading">{understanding.aboutTraits}</Words>}
          {traits.map(item => (
            <Card key={item.id}>
              <Words>
                {understanding.categories[item.proposal.category]} · {item.proposal.value}
              </Words>
              <Words kind="note">
                {item.uncertain ? `${understanding.uncertain} · ` : ''}
                {understanding.sources(item.sources ?? [item.source_no])}
              </Words>
              <Button
                kind="plain"
                label={understanding.withdraw}
                disabled={busy}
                onPress={() => act(item, 'withdraw')}
              />
              <Button
                kind="danger"
                label={understanding.forgetTrait}
                disabled={busy}
                onPress={() => preview('traits', [], item.id)}
              />
            </Card>
          ))}
          <Words kind="heading">{text.recordedFacts}</Words>
          {!settings.facts.length && <Words kind="note">{text.noFacts}</Words>}
          {settings.facts.map(fact => (
            <Card key={`${fact.turn_id}/${fact.fact_key}/${fact.item}`}>
              <Words>
                {text.names[fact.fact_key]} · {fact.value ?? (fact.item || text.noCurrentValue)}
              </Words>
              <Words kind="note">
                {fact.overdue
                  ? text.overdueFact
                  : !fact.active
                    ? text.historicalFact
                    : fact.state === 'pending'
                      ? text.pendingFact
                      : text.currentFact}{' '}
                · {text.sourceMessage(fact.source_no)}
              </Words>
              <Button
                kind="plain"
                label={text.viewConversation}
                onPress={() => router.push(`/chat/${fact.conversation_id}`)}
              />
              <Button
                kind="danger"
                label={text.forget(text.names[fact.fact_key])}
                disabled={busy}
                onPress={() => preview(fact.fact_key)}
              />
            </Card>
          ))}
          {settings.facts.length > 0 && <Words kind="note">{text.correctionHint}</Words>}
        </>
      )}
      <Words kind="heading">{text.manageData}</Words>
      <Button kind="plain" label={text.createExport} busy={exporting} disabled={busy} onPress={save} />
      {exporting && <Words kind="note">{own.exportWait}</Words>}
      <Button kind="danger" label={own.deleteAll} disabled={busy} onPress={() => preview('all')} />
    </Page>
  );
}

// The file exists only while the share sheet is open.
async function exportAll() {
  const { id } = await client.call<ExportTicket>('POST', '/exports');
  for (const until = Date.now() + 90_000; Date.now() < until;) {
    const response = await client.request('GET', `/exports/${id}`).catch((error: unknown): undefined => {
      if (!(error instanceof Failure)) throw error;
      // The data changed meanwhile, here or somewhere else.
      if (error.code === 'not_found') throw new Failure('export_cancelled', true);
      // No answer once is no reason to stop: the file may be there a moment later.
      if (!error.retry) throw error;
    });
    if (response?.status === 200) {
      const file = new File(Paths.cache, `momo-${new Date().toISOString().slice(0, 10)}.json`);
      try {
        file.create({ overwrite: true });
        file.write(new Uint8Array(await response.arrayBuffer()));
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
      } finally {
        if (file.exists) file.delete();
      }
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Failure('export_failed', true);
}

// One on hold says why instead.
const statusOf = ({ state, expired }: MemoryProposal) => {
  if (state === 'held') return [];
  if (state === 'confirmed') return [expired ? text.expired : text.currentFact];
  if (state === 'ended') return [text.endedCandidate];
  return [state === 'superseded' ? text.supersededCandidate : text.withdrawnCandidate];
};

function NoteCard({
  note,
  busy,
  reword,
  decide,
  forget
}: {
  note: MemoryNote;
  busy: boolean;
  reword: (note: MemoryNote, words: string) => Promise<NoteSaved['refused']>;
  decide: (action: 'confirm' | 'reject') => void;
  forget: () => void;
}) {
  const [words, setWords] = useState<string>();
  const [refused, setRefused] = useState<NoteSaved['refused']>();
  return (
    <Card>
      {words === undefined ? (
        <Words>{note.text}</Words>
      ) : (
        <Field label={text.notes.text} value={words} onChangeText={setWords} multiline />
      )}
      {refused && <Words kind="danger">{text.notes.refused[refused]}</Words>}
      {note.held && <Words>{text.notes.stopped}</Words>}
      {!note.held && note.now?.map((plan, i) => <Words key={i}>{text.notes.now(plan)}</Words>)}
      <Words kind="note">
        {(note.sources ?? [note.source_no]).map(text.sourceMessage).join(' · ')}
        {note.edited_at ? ` · ${text.notes.reworded}` : ''}
      </Words>
      {words === undefined ? (
        <>
          {note.held && <Button label={text.notes.keep} disabled={busy} onPress={() => decide('confirm')} />}
          <Button kind="plain" label={text.notes.reword} disabled={busy} onPress={() => setWords(note.text)} />
          <Button
            kind="danger"
            label={note.held ? text.notes.drop : text.notes.forget}
            disabled={busy}
            onPress={() => (note.held ? decide('reject') : forget())}
          />
        </>
      ) : (
        <>
          <Button
            label={text.saveEdit}
            disabled={busy || !words.trim() || words.trim() === note.text}
            onPress={() => void reword(note, words.trim()).then(setRefused)}
          />
          <Button
            kind="plain"
            label={text.cancel}
            disabled={busy}
            onPress={() => {
              setWords(undefined);
              setRefused(undefined);
            }}
          />
        </>
      )}
    </Card>
  );
}

function Proposal({ item, act, busy }: { item: MemoryProposal; act: Act; busy: boolean }) {
  const event = item.kind === 'event' ? item.proposal : null;
  const [title, setTitle] = useState(event?.title ?? '');
  const [date, setDate] = useState(event?.date ?? '');
  const changed = !!event && (title !== event.title || date !== event.date);
  return (
    <Card>
      <Words>
        {kindOf(item)} · {describe(item)}
      </Words>
      <Words kind="note">{(item.sources ?? [item.source_no]).map(text.sourceMessage).join(' · ')}</Words>
      {event && (
        <>
          <Field label={text.eventTitle} value={title} onChangeText={setTitle} maxLength={24} />
          <Field
            label={text.eventDate}
            value={date}
            onChangeText={setDate}
            placeholder="2026-12-24"
            keyboardType="numbers-and-punctuation"
            maxLength={10}
          />
        </>
      )}
      <Button
        label={changed ? text.saveEdit : text.confirmCandidate}
        disabled={busy || (changed && (!title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date)))}
        onPress={() => (changed ? act(item, 'edit', { title: title.trim(), date }) : act(item, 'confirm'))}
      />
      <Button kind="plain" label={text.rejectCandidate} disabled={busy} onPress={() => act(item, 'reject')} />
    </Card>
  );
}

function PersonCard({
  person,
  others,
  busy,
  act,
  edit,
  preview
}: {
  person: Person;
  others: Person[];
  busy: boolean;
  act: Act;
  edit: (id: string, body: PersonEdit) => Promise<boolean>;
  preview: Preview;
}) {
  const { id, revision, proposal, state, sources } = person;
  const color = proposal.profile?.favoriteColor;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(proposal.name ?? '');
  const [alias, setAlias] = useState('');
  const [favorite, setFavorite] = useState(color ?? '');
  const [into, setInto] = useState<string>();
  const target = others.find(other => other.id === into);
  const label = ({ proposal: { name, aliases, relation } }: Person) =>
    `${name ?? aliases[0] ?? understanding.unnamed}（${understanding.relations[relation]}）`;
  return (
    <Card>
      <Words>
        {label(person)}
        {state === 'ended' ? ` · ${understanding.ended}` : ''}
      </Words>
      <Words kind="note">{sources?.length ? understanding.sources(sources) : understanding.manualSource}</Words>
      {color && (
        <Words kind="note">
          {understanding.favoriteColor} · {color}
        </Words>
      )}
      {proposal.aliases.map(alias => (
        <Button
          key={alias}
          kind="plain"
          label={understanding.removeAlias(alias)}
          disabled={busy}
          onPress={() => void edit(id, { action: 'remove_alias', revision, alias })}
        />
      ))}
      {open ? (
        <>
          <Field label={understanding.rename} value={name} onChangeText={setName} maxLength={20} />
          {!!name.trim() && name.trim() !== proposal.name && (
            <Button
              label={understanding.save}
              disabled={busy}
              onPress={() => void edit(id, { action: 'rename', revision, name: name.trim() })}
            />
          )}
          <Field label={understanding.addAlias} value={alias} onChangeText={setAlias} maxLength={20} />
          {!!alias.trim() && (
            <Button
              label={understanding.save}
              disabled={busy}
              onPress={() => void edit(id, { action: 'add_alias', revision, alias: alias.trim() })}
            />
          )}
          <Field
            label={understanding.favoriteColor}
            value={favorite}
            onChangeText={setFavorite}
            placeholder={understanding.favoriteColorPlaceholder}
            maxLength={32}
          />
          {favorite.trim() !== (color ?? '') && (
            <Button
              label={understanding.save}
              disabled={busy}
              onPress={() =>
                void edit(id, {
                  action: 'update_profile',
                  revision,
                  profile: { favoriteColor: favorite.trim() || null }
                })
              }
            />
          )}
          {others.length > 0 && (
            <Choices
              label={understanding.mergeInto}
              options={others.map(other => [other.id, label(other)] as const)}
              value={into}
              onChange={setInto}
              disabled={busy}
            />
          )}
          {target && (
            <Button
              label={understanding.merge}
              disabled={busy}
              onPress={() =>
                void edit(id, { action: 'merge', revision, into: target.id, intoRevision: target.revision })
              }
            />
          )}
          {state === 'confirmed' && (
            <>
              <Button kind="plain" label={understanding.end} disabled={busy} onPress={() => act(person, 'end')} />
              <Button
                kind="plain"
                label={understanding.withdraw}
                disabled={busy}
                onPress={() => act(person, 'withdraw')}
              />
            </>
          )}
          <Button
            kind="danger"
            label={understanding.forget}
            disabled={busy}
            onPress={() => preview('people', [], id)}
          />
        </>
      ) : (
        <Button kind="plain" label={understanding.edit} onPress={() => setOpen(true)} />
      )}
    </Card>
  );
}

// Who else has a copy that is not deleted along with it (MOMO-US-613).
function Outside() {
  const { data } = useLoaded<Channels>('/channels');
  return data ? <Receivers {...data.available} /> : <Words>{own.receivers.more}</Words>;
}
// What goes with it is listed before anything is deleted.
export function Deletion({
  plan,
  busy,
  deleting,
  preview,
  cancel,
  confirm,
  apple
}: {
  plan: DeletionPlan;
  busy: boolean;
  deleting: boolean;
  preview: Preview;
  cancel: () => void;
  confirm: (plan: DeletionPlan, alone?: boolean) => void;
  apple?: 'ask' | 'unconfirmed';
}) {
  const all = plan.key === 'all';
  return (
    <>
      <Words kind="title">{text.confirmDelete(plan.item ? text.oneItem : text.names[plan.key])}</Words>
      <Words>{text.planDescription(plan.facts ?? 0, plan.turns.length, plan.files ?? 0)}</Words>
      {plan.others && <Words>{text.otherMessages}</Words>}
      {!all && <Words>{text.agentStays}</Words>}
      {!!plan.named?.length && (
        <Words>{[text.goesByName, ...deletedNames(plan, language).map(line => `• ${line}`)].join('\n')}</Words>
      )}
      {all && <Words kind="danger">{text.accountDeletionWarning}</Words>}
      {all && <Outside />}
      <Words kind="heading">{text.reviewSnippets(!all)}</Words>
      {plan.fragments.map(({ source, required, snippet }) => (
        <Toggle
          key={source}
          label={`#${source} ${snippet ?? ''}`}
          value={plan.turns.includes(source)}
          disabled={busy || required}
          onChange={on =>
            preview(plan.key, on ? [...plan.extras, source] : plan.extras.filter(extra => extra !== source), plan.item)
          }
        />
      ))}
      {apple && <Words kind={apple === 'ask' ? 'body' : 'danger'}>{own.apple.deletion[apple]}</Words>}
      {deleting && <Words accessibilityLiveRegion="polite">{text.deleting}</Words>}
      <Button kind="plain" label={text.cancel} disabled={busy} onPress={cancel} />
      <Button kind="danger" label={text.confirmDeletion} busy={busy} onPress={() => confirm(plan)} />
      {apple === 'unconfirmed' && (
        <Button kind="danger" label={own.apple.deletion.without} busy={busy} onPress={() => confirm(plan, true)} />
      )}
    </>
  );
}
