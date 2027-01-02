import { memo, useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Download, RefreshCw, Trash2, X } from 'lucide-react';
import { api, chatApi, limit, RequestError, unanswered } from './chat-api';
import { day, deletedNames, memoryCopy } from '@meetmomo/momo-wording';
import { useUiLanguage, type UiLanguage } from './i18n';
import { pendingReview, waitsForAnswer } from '@meetmomo/momo-contract';
import type {
  DeletionPlan,
  DeletionReceipt,
  DeletionStatus,
  MemoryNote,
  MemoryProposal,
  MemoryStatus,
  NoteSaved,
  PendingReview,
  SpeakerModel,
  PersonEdit
} from '@meetmomo/momo-contract';
import { AboutMe, PeopleSection, SourceLink, describeUnderstanding, useUnderstandingText } from './people-panel';
import { Modal, notify, StandingNotice } from './overlays';
import { candidateElementId } from './pending-notice';
import { StoredVoiceReview } from './channels';
import {
  clearSpeakerIdentityUser,
  clearPendingSpeakers,
  speakerSummary,
  removeSpeakerIdentityPerson
} from './speaker-storage';

export { memoryCopy };

// Where the entry in the complaints panel leads (MOMO-US-013).
export const deleteAllId = 'delete-all';
type Key = keyof (typeof memoryCopy)['zh-CN']['names'];

// Response shapes from the shared HTTP contract. The receipt also keeps who asked, for the status check.
type Candidate = MemoryProposal;
// The page never reads the data version. Older servers may omit it.
type Settings = Omit<MemoryStatus, 'version'>;
type Plan = DeletionPlan;
export type Receipt = DeletionReceipt & { user: string };
type Status = DeletionStatus;

export function Progress({ receipt, close }: { receipt: Receipt; close: () => void }) {
  const language = useUiLanguage();
  const text = memoryCopy[language];
  const [result, setResult] = useState<Status>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const status = await api<Status>(
          `/deletions/${receipt.id}/status`,
          'POST',
          { user: receipt.user, proof: receipt.proof },
          abort.signal
        );
        if (!abort.signal.aborted) {
          setResult(status);
          setFailed(false);
        }
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(load, 4000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, [receipt]);
  const [headline, ...lines] = deletionSummary(result, language);
  return (
    <StandingNotice
      id="deletion"
      text={headline!}
      detail={[...lines, ...(failed ? [text.progressUnavailable] : [])].join('\n')}
      corner
      close={{ label: text.closeProgress, run: close }}
    />
  );
}

// `complete` covers Momo's own copies only. Content already sent to an outside model service is named, and neither the
// headline nor the external stage may read as if it had been cleaned up (MOMO-US-408).
export function deletionSummary(result: Status | undefined, language: UiLanguage) {
  const text = memoryCopy[language];
  const retained = result?.retained ?? [];
  const names = new Intl.ListFormat(language).format(
    retained.map(service => text.retained.services[service] ?? text.retained.services.external)
  );
  return [
    !result?.complete ? text.dataStopped : retained.length ? text.retained.complete : text.deletionComplete,
    ...(result?.stages ?? []).map(
      stage =>
        `${text.stages[stage.operation]} · ${
          stage.operation === 'external' && retained.length
            ? text.retained.stage
            : stage.overdue
              ? text.overdue
              : stage.state === 'done'
                ? text.verified
                : text.pending
        }`
    ),
    ...(retained.length ? [text.retained.note(names)] : [])
  ];
}

const tabShown = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
};
// Whether somebody can see it. On a phone the panel stands closed beside the chat, and a tab can be in the background.
function useSeen(part: RefObject<HTMLElement | null>) {
  const [onScreen, setOnScreen] = useState(false);
  const shown = useSyncExternalStore(tabShown, () => !document.hidden);
  useEffect(() => {
    const observer = new IntersectionObserver(entries => setOnScreen(entries.at(-1)!.isIntersecting));
    observer.observe(part.current!);
    return () => observer.disconnect();
  }, [part]);
  return onScreen && shown;
}

export const MemoryPanel = memo(function MemoryPanel({
  user,
  deleted,
  speakerPersonRemoved,
  speakerModel,
  close,
  onPending
}: {
  user: string;
  deleted: (r: Receipt, scope: { key: Key; item?: string }) => void;
  speakerPersonRemoved?: (personId: string) => void;
  speakerModel?: SpeakerModel;
  // Only on a phone, where the panel covers the chat.
  close: () => void;
  // The chat page's notice (MOMO-US-113) reads the same list this page shows, so the two always agree.
  onPending?: (pending: PendingReview | undefined) => void;
}) {
  const language = useUiLanguage();
  const text = memoryCopy[language];
  const [settings, setSettings] = useState<Settings>();
  const pending = settings?.enabled ? pendingReview(settings.candidates) : undefined;
  const pendingKey = pending && JSON.stringify(pending);
  useEffect(() => {
    onPending?.(pendingKey ? (JSON.parse(pendingKey) as PendingReview) : undefined);
  }, [pendingKey, onPending]);
  useEffect(() => () => onPending?.(undefined), [onPending]);
  const [plan, setPlan] = useState<Plan>();
  const [unreadable, setUnreadable] = useState<'memoryAccess' | 'memoryBusy'>();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // The account is locked while the server works on it, so the list would only wait and fail. It is read afterwards.
  const working = useRef(false);
  const [revision, reload] = useState(0);
  const [file, setFile] = useState<string>();
  const [exporting, setExporting] = useState<'waiting' | 'cancelled'>();
  const waiting = useRef<AbortController>(undefined);
  useEffect(() => () => waiting.current?.abort(), []);
  const [voices, setVoices] = useState<Awaited<ReturnType<typeof speakerSummary>>>();
  const [reviewVoices, setReviewVoices] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const seen = useSeen(panel);
  const read = useRef({ at: 0, again: () => {} });
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      read.current.at = Date.now();
      try {
        const result = await api<Partial<Settings> & Pick<Settings, 'enabled' | 'facts'>>(
          '/memory',
          'GET',
          undefined,
          abort.signal
        );
        // Older servers omit the candidate fields. Treat them as switched off.
        if (abort.signal.aborted) return;
        setUnreadable(undefined);
        setSettings({
          reflection: false,
          events: false,
          people: false,
          traits: false,
          timezone: null,
          candidates: [],
          about: { facts: [], events: [], habits: [], people: [], traits: [] },
          ...result
        });
        const summary =
          result.enabled && result.people && speakerModel
            ? await speakerSummary(user, speakerModel).catch(() => undefined)
            : undefined;
        if (!abort.signal.aborted) setVoices(summary);
      } catch (e) {
        if (abort.signal.aborted || working.current) return;
        // A server that is busy or restarting says nothing about the login, and must not cost what is being typed in the
        // list.
        setUnreadable(unanswered(e) ? 'memoryBusy' : 'memoryAccess');
        if (!unanswered(e)) setSettings(undefined);
      }
    }
    read.current.again = () => {
      if (!working.current) void load();
    };
    void load();
    return () => abort.abort();
  }, [revision, user, speakerModel]);
  // The list grows with every memory, so it is read often only while somebody looks at it, and at once when it comes into
  // view. Otherwise now and then, for the notice in the chat that something waits (MOMO-US-113).
  useEffect(() => {
    if (seen && Date.now() - read.current.at > 1000) read.current.again();
    const timer = setInterval(() => read.current.again(), seen ? 3000 : 40_000);
    return () => clearInterval(timer);
  }, [seen]);
  async function act(task: () => Promise<void>) {
    setBusy(true);
    working.current = true;
    try {
      await task();
      reload(x => x + 1);
    } catch (error) {
      notify.failed(
        error instanceof RequestError && error.code === 'deletion_rolled_back'
          ? text.errors.deletionRolledBack
          : text.errors.operationUnknown
      );
    } finally {
      setBusy(false);
      working.current = false;
    }
  }
  function feature(name: 'reflection' | 'events' | 'people' | 'traits', enabled: boolean) {
    void act(async () => {
      await api('/memory/features', 'PUT', { [name]: enabled });
      if (name === 'people' && !enabled) await clearPendingSpeakers(user);
    });
  }
  function candidate(c: Candidate, action: 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw', edit = {}) {
    void act(async () => {
      await api(`/candidates/${c.id}/${action}`, 'POST', { revision: c.revision, ...edit });
      if (c.kind === 'person' && (action === 'end' || action === 'withdraw')) {
        await removeSpeakerIdentityPerson(user, c.id);
        speakerPersonRemoved?.(c.id);
      }
    });
  }
  async function reword(note: MemoryNote, words: string) {
    let refused: NoteSaved['refused'];
    await act(async () => {
      ({ refused } = await api<NoteSaved>(`/notes/${note.id}`, 'POST', { revision: note.revision, text: words }));
    });
    return refused;
  }
  function preview(key: Key, extras: number[] = [], item?: string) {
    void act(async () =>
      setPlan(await api<Plan>('/deletions/preview', 'POST', { key, extras, ...(item ? { item } : {}) }))
    );
  }
  function editPerson(id: string, body: PersonEdit) {
    void act(async () => {
      await api(`/people/${id}`, 'POST', body);
      if (body.action === 'merge') {
        await removeSpeakerIdentityPerson(user, id);
        speakerPersonRemoved?.(id);
      }
    });
  }
  function confirm() {
    if (!plan) return;
    setDeleting(true);
    void act(async () => {
      const result = await api<Receipt>('/deletions', 'POST', {
        key: plan.key,
        revision: plan.revision,
        extras: plan.extras,
        ...(plan.item ? { item: plan.item } : {})
      });
      // Voice bindings are local-only. Keep them in sync with the memory deletion that removed their person.
      if (plan.key === 'all') await clearSpeakerIdentityUser(user);
      else if (plan.key === 'people' && plan.item) await removeSpeakerIdentityPerson(user, plan.item);
      setPlan(undefined);
      setSettings(undefined);
      endExport();
      reload(x => x + 1);
      deleted({ ...result, user }, { key: plan.key, ...(plan.item ? { item: plan.item } : {}) });
    }).finally(() => setDeleting(false));
  }
  // The server makes one file at a time, after what is already waiting there. The phone waits as long (MOMO-US-613).
  async function requestExport() {
    const abort = (waiting.current = new AbortController());
    setExporting('waiting');
    try {
      const { id } = await api<{ id: string }>('/exports', 'POST', undefined, abort.signal);
      // The server keeps one file. The link to the one before it leads nowhere now.
      setFile(undefined);
      for (const end = Date.now() + 90_000; Date.now() < end;) {
        // No answer in time is no reason to stop: the file may be there a moment later.
        const answer = limit(10_000, abort.signal);
        const status = await fetch(`${chatApi}/exports/${id}`, { cache: 'no-store', signal: answer.signal }).then(
          res => res.status,
          () => undefined
        );
        answer.end();
        if (abort.signal.aborted) return;
        if (status === 200) return setFile(id);
        // The data changed meanwhile, here or on another device.
        if (status === 404) return endExport();
        if (status && status >= 400 && status < 500) break;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      throw new Error('export not ready');
    } catch {
      if (!abort.signal.aborted) notify.failed(text.errors.exportFailed);
    } finally {
      if (waiting.current === abort) {
        waiting.current = undefined;
        setExporting(undefined);
      }
    }
  }
  // The one file may have been replaced from another window or the phone, and the browser only says that the download
  // failed.
  async function checkExport(id: string) {
    const answer = await fetch(`${chatApi}/exports/${id}`, {
      method: 'HEAD',
      cache: 'no-store',
      headers: { 'X-Momo': 'chat' }
    }).catch(() => undefined);
    if (answer?.status !== 404) return;
    setFile(shown => (shown === id ? undefined : shown));
    notify.info(text.errors.exportGone);
  }
  // The server drops every file made before a deletion or a change of the memory switch.
  function endExport() {
    setFile(undefined);
    if (!waiting.current) return;
    waiting.current.abort();
    waiting.current = undefined;
    setExporting('cancelled');
  }
  return (
    <section
      ref={panel}
      className="memory-panel"
      lang={language}
      aria-labelledby="memory-title"
      // On a phone it covers the conversation a source link leads to.
      onClick={e => {
        if ((e.target as Element).closest('[data-source]')) close();
      }}
    >
      <div className="memory-title">
        <h2 id="memory-title">{text.title}</h2>
        <button aria-label={text.refreshMemory} title={text.refreshMemory} onClick={() => reload(n => n + 1)}>
          <RefreshCw size={16} />
        </button>
        <button className="inspector-close" type="button" aria-label={text.close} onClick={close}>
          <X size={19} />
        </button>
      </div>
      <p>{text.description}</p>
      {unreadable && <p role="alert">{text.errors[unreadable]}</p>}
      {settings && (
        <fieldset disabled={busy}>
          <div className="memory-option memory-master">
            <label>
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={e => {
                  const enabled = e.target.checked;
                  void act(async () => {
                    await api('/memory', 'PUT', { enabled });
                    if (!enabled) await clearPendingSpeakers(user);
                    setPlan(undefined);
                    endExport();
                    setSettings(undefined);
                  });
                }}
              />{' '}
              <span>{text.allowLongTerm}</span>
            </label>
          </div>
          {(['events', 'reflection', 'people', 'traits'] as const).map(name => (
            <div className="memory-option" key={name}>
              <label>
                <input
                  type="checkbox"
                  checked={settings.enabled && settings[name]}
                  disabled={!settings.enabled}
                  onChange={e => feature(name, e.target.checked)}
                />{' '}
                <span>
                  {
                    {
                      events: text.allowEvents,
                      reflection: text.allowReflection,
                      people: text.allowPeople,
                      traits: text.allowTraits
                    }[name]
                  }
                </span>
              </label>
            </div>
          ))}
          <p>{text.featureHint}</p>
          {settings.enabled && settings.events && !settings.timezone && <p role="note">{text.timezoneMissing}</p>}
          {settings.enabled &&
            (settings.events ||
              settings.reflection ||
              settings.people ||
              settings.traits ||
              settings.candidates.length > 0) && <Candidates settings={settings} act={candidate} />}
          {settings.enabled &&
            (settings.people ||
              settings.traits ||
              settings.candidates.some(c => c.kind === 'person' || c.kind === 'trait')) && (
              <PeopleSection
                candidates={settings.candidates}
                act={candidate}
                edit={editPerson}
                forget={(key, item) => preview(key, [], item)}
                speakerBindings={voices?.known}
              />
            )}
          {settings.enabled &&
            settings.people &&
            voices &&
            speakerModel &&
            !!(voices.pending.length || voices.known.length) && (
              <div className="voice-review">
                <button type="button" aria-expanded={reviewVoices} onClick={() => setReviewVoices(value => !value)}>
                  {language === 'zh-CN'
                    ? `待确认声音 ${voices.pending.length} · 本机已关联 ${voices.known.length}`
                    : `Pending voices ${voices.pending.length} · Linked ${voices.known.length}`}
                </button>
                {reviewVoices && <StoredVoiceReview key={`${user}/${speakerModel}`} user={user} model={speakerModel} />}
              </div>
            )}
          {settings.enabled && <AboutMe about={settings.about} />}
          {settings.enabled && settings.notes && (
            <>
              <h3 id="memory-notes">
                {text.names.notes}
                {settings.notes.length > 0 && <span className="pending-count"> · {settings.notes.length}</span>}
              </h3>
              <p>{settings.notes.length ? text.notes.hint : text.notes.empty}</p>
              {settings.notes.map(note => (
                <Note
                  key={`${note.id}/${note.revision}`}
                  note={note}
                  reword={reword}
                  decide={action =>
                    void act(() => api(`/candidates/${note.id}/${action}`, 'POST', { revision: note.revision }))
                  }
                  forget={() => preview('notes', [], note.id)}
                />
              ))}
            </>
          )}
          {settings.enabled && <h3 id="memory-facts">{text.recordedFacts}</h3>}
          {settings.enabled && settings.facts.length === 0 && <p>{text.noFacts}</p>}
          {settings.enabled &&
            settings.facts.map(f => (
              <div className="fact-row" key={`${f.turn_id}/${f.fact_key}/${f.item}`}>
                <div>
                  <strong>
                    {text.names[f.fact_key]} · {f.value ?? (f.item || text.noCurrentValue)}
                  </strong>
                  <p>
                    {f.overdue
                      ? text.overdueFact
                      : !f.active
                        ? text.historicalFact
                        : f.state === 'pending'
                          ? text.pendingFact
                          : text.currentFact}{' '}
                    · {text.sourceMessage(f.source_no)} · {day(language, f.valid_from)}
                  </p>
                </div>
                <div className="record-actions">
                  <SourceLink conversation={f.conversation_id} />
                  <div>
                    <button className="forget" onClick={() => preview(f.fact_key)}>
                      {text.forget(text.names[f.fact_key])}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          {settings.enabled && settings.facts.length > 0 && <p>{text.correctionHint}</p>}
          <h3>{text.manageData}</h3>
          <div className="memory-data-actions">
            <button className="btn secondary" disabled={exporting === 'waiting'} onClick={() => void requestExport()}>
              <Download size={16} />
              {text.createExport}
            </button>
            <button id={deleteAllId} className="btn secondary forget" onClick={() => preview('all')}>
              <Trash2 size={16} />
              {text.deleteAll}
            </button>
          </div>
          {exporting && <p role="status">{exporting === 'waiting' ? text.exportWait : text.exportCancelled}</p>}
          {file && (
            <a
              className="memory-download"
              href={`${chatApi}/exports/${file}`}
              download
              onClick={() => void checkExport(file)}
            >
              {text.downloadExport}
            </a>
          )}
        </fieldset>
      )}
      {plan && (
        <Modal
          className="overlay-question deletion-preview"
          aria-labelledby="deletion-title"
          aria-describedby="deletion-scope"
          // Read out from the start. The first button comes after everything that goes.
          initialFocus="content"
          busy={busy}
          close={() => setPlan(undefined)}
        >
          <fieldset disabled={busy}>
            <h2 id="deletion-title">{text.confirmDelete(plan.item ? text.oneItem : text.names[plan.key])}</h2>
            <div id="deletion-scope">
              <p>{text.planDescription(plan.facts ?? 0, plan.turns.length, plan.files ?? 0)}</p>
              {plan.others && <p>{text.otherMessages}</p>}
              {plan.key !== 'all' && <p>{text.agentStays}</p>}
              {!!plan.named?.length && (
                <>
                  <p>{text.goesByName}</p>
                  <ul>
                    {deletedNames(plan, language).map((line, i) => (
                      <li key={`${i}/${line}`}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <details>
              <summary>{text.reviewSnippets(plan.key !== 'all')}</summary>
              {plan.fragments.map(f => (
                <label key={f.source}>
                  <input
                    type="checkbox"
                    checked={plan.turns.includes(f.source)}
                    disabled={f.required}
                    onChange={e =>
                      preview(
                        plan.key,
                        e.target.checked ? [...plan.extras, f.source] : plan.extras.filter(n => n !== f.source),
                        plan.item
                      )
                    }
                  />{' '}
                  <span>
                    #{f.source} {f.snippet}
                  </span>
                </label>
              ))}
            </details>
            {plan.key === 'all' && <p>{text.accountDeletionWarning}</p>}
            {deleting && <p role="status">{text.deleting}</p>}
            <div className="memory-data-actions">
              <button className="btn secondary" onClick={() => setPlan(undefined)}>
                {text.cancel}
              </button>
              <button className="btn primary danger" onClick={confirm}>
                {text.confirmDeletion}
              </button>
            </div>
          </fieldset>
        </Modal>
      )}
    </section>
  );
});

export function Candidates({
  settings,
  act
}: {
  settings: Settings;
  act: (c: Candidate, action: 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw', edit?: object) => void;
}) {
  const language = useUiLanguage();
  const text = memoryCopy[language];
  const understanding = useUnderstandingText();
  const pending = settings.candidates.filter(waitsForAnswer);
  // Confirmed people and traits are listed and edited in their own section.
  const missed = settings.candidates.filter(c => c.state === 'proposed' && c.expired);
  const decided = settings.candidates.filter(c => c.state !== 'proposed' && (c.kind === 'event' || c.kind === 'habit'));
  const describe = (c: Candidate) =>
    c.kind === 'habit'
      ? text.habitText
      : c.kind === 'event'
        ? `${c.proposal?.date ?? ''} · ${c.proposal?.title ?? ''}`
        : c.kind === 'told'
          ? (c.proposal?.facts ?? []).map(({ key, value }) => `${text.names[key]}：${value}`).join('，')
          : (describeUnderstanding(c, understanding)?.describe ?? '');
  const kind = (c: Candidate) =>
    c.kind === 'habit'
      ? text.habitKind
      : c.kind === 'event'
        ? c.proposal?.replaces
          ? text.rescheduleKind
          : text.eventKind
        : c.kind === 'told'
          ? text.toldKind(c.device)
          : (describeUnderstanding(c, understanding)?.kind ?? '');
  const status = (c: Candidate) =>
    c.state === 'confirmed'
      ? c.expired
        ? text.expired
        : text.currentFact
      : c.state === 'ended'
        ? text.endedCandidate
        : c.state === 'superseded'
          ? text.supersededCandidate
          : text.withdrawnCandidate;
  return (
    <div className="candidates" id="memory-candidates">
      <h3>
        {text.proposals}
        {pending.length > 0 && <span className="pending-count"> · {pending.length}</span>}
      </h3>
      {pending.length === 0 && <p>{text.noProposals}</p>}
      {pending.map(c => (
        <PendingCandidate key={`${c.id}/${c.revision}`} c={c} kind={kind(c)} describe={describe(c)} act={act} />
      ))}
      {missed.map(c => (
        <div className="fact-row" key={c.id} data-candidate-state="missed">
          <div>
            <strong>
              {kind(c)} · {describe(c)}
            </strong>
            <p>{[text.missed, text.sourceMessage(c.source_no)].join(' · ')}</p>
          </div>
          <div className="record-actions">
            <SourceLink conversation={c.conversation_id} />
            <div>
              <button onClick={() => act(c, 'reject')}>{text.rejectCandidate}</button>
            </div>
          </div>
        </div>
      ))}
      {decided.length > 0 && <h3>{text.confirmed}</h3>}
      {decided.map(c => (
        <div className="fact-row" key={c.id} data-candidate-state={c.state}>
          <div>
            <strong>
              {kind(c)} · {describe(c)}
            </strong>
            {c.state === 'held' && <p>{text.notes.held}</p>}
            <p>
              {[
                ...(c.state === 'held' ? [] : [status(c)]),
                ...(c.sources ?? [c.source_no]).map(text.sourceMessage)
              ].join(' · ')}
            </p>
          </div>
          <div className="record-actions">
            <SourceLink conversation={c.conversation_id} />
            {c.state === 'confirmed' && (
              <div>
                {c.kind === 'event' && !c.expired && <button onClick={() => act(c, 'end')}>{text.endCandidate}</button>}
                <button onClick={() => act(c, 'withdraw')}>{text.withdrawCandidate}</button>
              </div>
            )}
            {c.state === 'held' && (
              <div>
                <button className="confirm" onClick={() => act(c, 'confirm')}>
                  {text.notes.keep}
                </button>
                <button onClick={() => act(c, 'reject')}>{text.notes.drop}</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Note({
  note,
  reword,
  decide,
  forget
}: {
  note: MemoryNote;
  reword: (note: MemoryNote, words: string) => Promise<NoteSaved['refused']>;
  decide: (action: 'confirm' | 'reject') => void;
  forget: () => void;
}) {
  const language = useUiLanguage();
  const text = memoryCopy[language];
  const [words, setWords] = useState<string>();
  const [refused, setRefused] = useState<NoteSaved['refused']>();
  const field = useId();
  return (
    <div className="fact-row" id={candidateElementId(note.id)} tabIndex={-1} data-note>
      <div>
        {words === undefined ? (
          <strong>{note.text}</strong>
        ) : (
          <span className="note-edit">
            <label htmlFor={field}>{text.notes.text}</label>
            <textarea id={field} rows={2} value={words} onChange={e => setWords(e.target.value)} />
          </span>
        )}
        {refused && <p role="alert">{text.notes.refused[refused]}</p>}
        {note.held && <p>{text.notes.stopped}</p>}
        {!note.held && note.now?.map((plan, i) => <p key={i}>{text.notes.now(plan)}</p>)}
        <p>
          {(note.sources ?? [note.source_no]).map(text.sourceMessage).join(' · ')} · {day(language, note.created_at)}
          {note.edited_at && ` · ${text.notes.reworded}`}
        </p>
      </div>
      <div className="record-actions">
        <SourceLink conversation={note.conversation_id} />
        <div>
          {words === undefined ? (
            <>
              {note.held && (
                <button className="confirm" onClick={() => decide('confirm')}>
                  {text.notes.keep}
                </button>
              )}
              <button onClick={() => setWords(note.text)}>{text.notes.reword}</button>
              {note.held ? (
                <button onClick={() => decide('reject')}>{text.notes.drop}</button>
              ) : (
                <button className="forget" onClick={forget}>
                  {text.notes.forget}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                className="confirm"
                disabled={!words.trim() || words.trim() === note.text}
                onClick={() => void reword(note, words.trim()).then(setRefused)}
              >
                {text.saveEdit}
              </button>
              <button
                onClick={() => {
                  setWords(undefined);
                  setRefused(undefined);
                }}
              >
                {text.cancel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PendingCandidate({
  c,
  kind,
  describe,
  act
}: {
  c: Candidate;
  kind: string;
  describe: string;
  act: (c: Candidate, action: 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw', edit?: object) => void;
}) {
  const language = useUiLanguage();
  const text = memoryCopy[language];
  const event = c.kind === 'event' ? c.proposal : null;
  const [title, setTitle] = useState(event?.title ?? '');
  const [date, setDate] = useState(event?.date ?? '');
  const changed = c.kind === 'event' && (title !== event?.title || date !== event?.date);
  return (
    <div className="fact-row" id={candidateElementId(c.id)} tabIndex={-1} data-candidate-state="proposed">
      <div>
        <strong>
          {kind} · {describe}
        </strong>
        {c.kind === 'event' && (
          <span className="event-edit">
            <label>
              {text.eventTitle} <input value={title} maxLength={24} onChange={e => setTitle(e.target.value)} />
            </label>
            <label>
              {text.eventDate} <input type="date" value={date} onChange={e => setDate(e.target.value)} />
            </label>
          </span>
        )}
        <p>{(c.sources ?? [c.source_no]).map(n => text.sourceMessage(n)).join(' · ')}</p>
      </div>
      <div className="record-actions">
        <SourceLink conversation={c.conversation_id} />
        <div>
          {changed ? (
            <button className="confirm" onClick={() => act(c, 'edit', { title, date })}>
              {text.saveEdit}
            </button>
          ) : (
            <button className="confirm" onClick={() => act(c, 'confirm')}>
              {text.confirmCandidate}
            </button>
          )}
          <button onClick={() => act(c, 'reject')}>{text.rejectCandidate}</button>
        </div>
      </div>
    </div>
  );
}
