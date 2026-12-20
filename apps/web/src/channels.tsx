import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, accountChannel, chatApi, localChat } from './chat-api';
import { useUiLanguage } from './i18n';
import type { Channels, MemoryStatus, RelationType } from '@meetmomo/momo-contract';
import { SpeakerVerifier } from './speaker-verification';
import { clearSpeakerIdentity, loadSpeakerIdentity, saveSpeakerIdentity } from './speaker-storage';

const copy = {
  'zh-CN': {
    panel: '问候',
    greeting: '允许站内问候',
    resumeGreeting: '主动恢复问候',
    inboxSummary: (count: number) => `问候 · ${count} 条未读`,
    markRead: '标为已读',
    operationFailed: '操作未完成，请重试。',
    speechUnavailable: '语音暂不可用，文字仍可查看。',
    speakerPanel: '本机声纹验证',
    speakerToggle: '只听我的声音',
    speakerDescription: '仅在本机内存中比对本次通话的声音。关闭后会立即清除本次录入。',
    identityToggle: '记录新声纹',
    identityDescription: '另行授权后，旁人声音才会形成待确认候选。候选不会转写或发送。',
    identityConsent: '我已确认在场参与者同意记录其声音，并理解只保存在本机。',
    identityRequiresPeople: '请先开启长期记忆和「身边的人」，再单独授权记录新声纹。',
    speakerConsent: '开启前请确认你同意录入自己的声音。录入不会转写、发送或写入记忆，刷新、退出或关闭后会清除。',
    speakerRecord: '录入声音',
    speakerRerecord: '重新录入',
    speakerFinish: '结束这一段',
    speakerCancel: '取消录入',
    speakerListening: '请说一句完整的话，然后结束录入',
    speakerRecording: '正在收音',
    speakerProgress: (count: number) => `已完成 ${count}/3 段`,
    speakerReady: '声纹已就绪。连续对话只会转写通过验证的声音。',
    speakerKnown: (label: string) => `已识别为「${label}」，这段声音不会发送。`,
    speakerRejected: '录入失败，请重试。',
    speakerCandidates: '待确认声音',
    speakerCandidate: (count: number) => `陌生声音 · 出现 ${count} 次`,
    speakerExpiry: '有效至',
    speakerAfterHangup: '挂断后开始计算 24 小时',
    speakerChoose: '选择已确认的人',
    speakerNoPeople: '还没有可绑定的人。你也可以添加新人。',
    speakerKnownBindings: '已关联的声纹',
    speakerRebind: '改绑',
    speakerRemoveBinding: '删除声纹',
    speakerBindingChoose: '选择新的关联人物',
    speakerAddPerson: '添加新人',
    speakerName: '姓名',
    speakerNamePlaceholder: '例如：小雨',
    speakerRelation: '关系',
    speakerCreate: '创建并绑定',
    speakerCancelCreate: '取消',
    speakerCreateFailed: '添加人物失败，请重试。',
    speakerConfirm: '确认并记住',
    speakerIgnore: '忽略并删除',
    speakerPendingHint: '候选只在本机暂存 24 小时，不保存原始录音。',
    speakerMemoryUnavailable: '暂时无法读取人物列表。'
  },
  en: {
    panel: 'Greetings',
    greeting: 'Allow in-app greetings',
    resumeGreeting: 'Resume greetings',
    inboxSummary: (count: number) => `Greetings · ${count} unread`,
    markRead: 'Mark as read',
    operationFailed: 'The action did not complete. Try again.',
    speechUnavailable: 'Speech is temporarily unavailable. You can still read the text.',
    speakerPanel: 'Local speaker verification',
    speakerToggle: 'Only listen to my voice',
    speakerDescription:
      'Voice matching stays in memory on this device for the current session. Turning it off clears the sample.',
    identityToggle: 'Record new voices',
    identityDescription:
      'With separate consent, nearby voices can become review candidates. They are never transcribed or sent.',
    identityConsent:
      'I confirm that everyone present agrees to voice recording and understands it stays on this device.',
    identityRequiresPeople: 'Turn on long-term memory and People first, then separately authorize new voice recording.',
    speakerConsent:
      'Confirm that you agree to record your voice. Samples are not transcribed, sent, or added to memory, and are cleared when you refresh, sign out, or turn this off.',
    speakerRecord: 'Record voice',
    speakerRerecord: 'Record again',
    speakerFinish: 'Finish this sample',
    speakerCancel: 'Cancel recording',
    speakerListening: 'Say one complete sentence, then finish the sample',
    speakerRecording: 'Listening',
    speakerProgress: (count: number) => `${count}/3 samples complete`,
    speakerReady: 'Voice profile ready. Continuous conversation will transcribe only verified speech.',
    speakerKnown: (label: string) => `Recognized as “${label}”. This segment will not be sent.`,
    speakerRejected: 'Recording failed. Try again.',
    speakerCandidates: 'Sounds to review',
    speakerCandidate: (count: number) => `Unknown voice · heard ${count} time${count === 1 ? '' : 's'}`,
    speakerExpiry: 'expires',
    speakerAfterHangup: '24 hours after hangup',
    speakerChoose: 'Choose a confirmed person',
    speakerNoPeople: 'There are no confirmed people to bind yet. You can add a new person.',
    speakerKnownBindings: 'Bound voices',
    speakerRebind: 'Rebind',
    speakerRemoveBinding: 'Remove voice',
    speakerBindingChoose: 'Choose another person',
    speakerAddPerson: 'Add new person',
    speakerName: 'Name',
    speakerNamePlaceholder: 'For example, Alex',
    speakerRelation: 'Relationship',
    speakerCreate: 'Create and bind',
    speakerCancelCreate: 'Cancel',
    speakerCreateFailed: 'Could not add the person. Try again.',
    speakerConfirm: 'Confirm and remember',
    speakerIgnore: 'Ignore and delete',
    speakerPendingHint: 'Candidates stay on this device for 24 hours. Original recordings are not kept.',
    speakerMemoryUnavailable: 'The people list is temporarily unavailable.'
  }
} as const;

const speakerRelations: RelationType[] = [
  'father',
  'mother',
  'partner',
  'child',
  'sibling',
  'grandparent',
  'relative',
  'friend',
  'ex',
  'colleague',
  'manager',
  'report',
  'classmate',
  'teacher',
  'roommate',
  'neighbor'
];

const speakerRelationLabels = {
  'zh-CN': {
    father: '爸爸',
    mother: '妈妈',
    partner: '伴侣',
    child: '孩子',
    sibling: '兄弟姐妹',
    grandparent: '祖辈',
    relative: '亲戚',
    friend: '朋友',
    ex: '前任',
    colleague: '同事',
    manager: '上司',
    report: '下属',
    classmate: '同学',
    teacher: '老师',
    roommate: '室友',
    neighbor: '邻居',
    pet: '宠物'
  },
  en: {
    father: 'Father',
    mother: 'Mother',
    partner: 'Partner',
    child: 'Child',
    sibling: 'Sibling',
    grandparent: 'Grandparent',
    relative: 'Relative',
    friend: 'Friend',
    ex: 'Former partner',
    colleague: 'Colleague',
    manager: 'Manager',
    report: 'Direct report',
    classmate: 'Classmate',
    teacher: 'Teacher',
    roommate: 'Roommate',
    neighbor: 'Neighbor',
    pet: 'Pet'
  }
} satisfies Record<'zh-CN' | 'en', Record<RelationType, string>>;

export const tabId = crypto.randomUUID();
export type SpeechMode = false | 'local' | 'synthetic';
export type SpeechState = {
  available: boolean;
  enabled: boolean;
  mode: Exclude<SpeechMode, false>;
};
export function announceChange(type: 'account' | 'agent' | 'speech' | 'conversation' = 'account') {
  const bus = new BroadcastChannel(accountChannel);
  bus.postMessage({ tab: tabId, type });
  bus.close();
}
export function ChannelsPanel({
  user,
  onAudio,
  onSpeech,
  onInput,
  reset,
  speaker,
  conversationId,
  speakerEnabled,
  onSpeakerEnabled,
  onSpeakerChanged
}: {
  user: string;
  onAudio: (mode: SpeechMode) => void;
  onSpeech: (state: SpeechState) => void;
  onInput: (available: boolean) => void;
  reset: () => void;
  speaker: SpeakerVerifier;
  conversationId?: string;
  speakerEnabled: boolean;
  onSpeakerEnabled: (enabled: boolean) => void;
  onSpeakerChanged: () => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const [status, setStatus] = useState<Channels>();
  const [failed, setFailed] = useState(false);
  const [version, bump] = useState(0);
  useEffect(() => {
    const guard = new AbortController();
    let reading = false;
    async function load() {
      if (reading) return;
      reading = true;
      try {
        // A stalled status check must not keep the previous microphone permission alive indefinitely.
        const signal = AbortSignal.any([guard.signal, AbortSignal.timeout(5000)]);
        const next = await api<Channels>('/channels', 'GET', undefined, signal);
        if (guard.signal.aborted) return;
        if (next.user !== user) {
          reset();
          return;
        }
        onInput(next.available.input === true);
        const mode = next.available.localSpeech || localChat ? 'local' : 'synthetic';
        onSpeech({ available: next.available.speech, enabled: next.speech, mode });
        onAudio(next.available.speech && next.speech ? mode : false);
        setStatus(next);
      } catch {
        if (!guard.signal.aborted) {
          onInput(false);
          onSpeech({ available: false, enabled: false, mode: localChat ? 'local' : 'synthetic' });
          onAudio(false);
          setStatus(undefined);
        }
      } finally {
        reading = false;
      }
    }
    void load();
    const timer = setInterval(load, 2500);
    return () => {
      clearInterval(timer);
      guard.abort();
    };
  }, [version, user, onAudio, onSpeech, onInput, reset]);
  async function change(path: string, body?: unknown) {
    setFailed(false);
    try {
      await api(path, body ? 'PUT' : 'POST', body);
      bump(v => v + 1);
      announceChange(path === '/speech' ? 'speech' : 'account');
    } catch {
      setFailed(true);
    }
  }
  if (!status || (!status.available.greeting && !status.available.input)) return null;
  return (
    <section className="channel-panel" aria-label={status.available.input ? text.speakerPanel : text.panel}>
      {status.available.greeting && (
        <>
          <label>
            <input
              type="checkbox"
              checked={status.greeting}
              onChange={e =>
                void change('/greeting', {
                  enabled: e.target.checked,
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
                })
              }
            />{' '}
            {text.greeting}
          </label>
          {status.paused && <button onClick={() => void change('/greeting/resume')}>{text.resumeGreeting}</button>}
          <details>
            <summary>{text.inboxSummary(status.inbox.filter(g => !g.read_at).length)}</summary>
            {status.inbox.map(g => (
              <div key={g.id}>
                {g.body}
                {!g.read_at && <button onClick={() => void change(`/greeting/${g.id}/read`)}>{text.markRead}</button>}
              </div>
            ))}
          </details>
        </>
      )}
      {failed && <p role="alert">{text.operationFailed}</p>}
      {status.available.input && (
        <SpeakerVerificationPanel
          available={status.available.input === true}
          language={language}
          speaker={speaker}
          storageUser={user}
          storageConversation={conversationId}
          enabled={speakerEnabled}
          onEnabledChange={onSpeakerEnabled}
          onChanged={onSpeakerChanged}
        />
      )}
    </section>
  );
}

function SpeakerVerificationPanel({
  available,
  language,
  speaker,
  storageUser,
  storageConversation,
  enabled,
  onEnabledChange,
  onChanged
}: {
  available: boolean;
  language: 'zh-CN' | 'en';
  speaker: SpeakerVerifier;
  storageUser: string;
  storageConversation?: string;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onChanged: () => void;
}) {
  const text = copy[language];
  const active = useRef<{ controller: AbortController; finish?: () => void } | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState(false);
  const [people, setPeople] = useState<{ id: string; label: string }[]>([]);
  const [memoryAllowed, setMemoryAllowed] = useState<boolean>();
  const [peopleAllowed, setPeopleAllowed] = useState<boolean>();
  const [participantConsent, setParticipantConsent] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [bindingTarget, setBindingTarget] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<string>();
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState<RelationType>('friend');
  const [createError, setCreateError] = useState(false);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);

  useEffect(() => {
    return () => active.current?.controller.abort();
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    const loadPeople = () => {
      void api<Partial<MemoryStatus>>('/memory', 'GET', undefined, abort.signal)
        .then(result => {
          if (abort.signal.aborted) return;
          setMemoryAllowed(typeof result.enabled === 'boolean' ? result.enabled : undefined);
          setPeopleAllowed(typeof result.people === 'boolean' ? result.people : undefined);
          if (result.enabled !== true || result.people !== true) {
            setParticipantConsent(false);
            if (speaker.identityEnabled) {
              speaker.setIdentityEnabled(false);
              changed.current();
            }
          }
          const confirmed = result.about?.people ?? [];
          const availablePeople = confirmed.flatMap(person => {
            const proposal = person.proposal;
            if (!proposal || 'action' in proposal || proposal.relation === 'pet') return [];
            return [
              {
                id: person.id,
                label: `${proposal.name ?? proposal.aliases[0] ?? '未命名'}（${speakerRelationLabels[language][proposal.relation]}）`
              }
            ];
          });
          setPeople(availablePeople);
          if (speaker.updateKnownLabels(availablePeople.map(person => ({ personId: person.id, label: person.label }))))
            changed.current();
        })
        .catch(() => {
          if (!abort.signal.aborted) {
            setPeople([]);
            setMemoryAllowed(undefined);
            setPeopleAllowed(undefined);
          }
        });
    };
    loadPeople();
    const timer = setInterval(loadPeople, 3000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, [enabled, language, speaker]);
  useEffect(() => {
    if (!storageConversation) return;
    let alive = true;
    void loadSpeakerIdentity(storageUser, storageConversation).then(state => {
      if (!alive || !state) return;
      speaker.restoreIdentityState(state);
      setParticipantConsent(state.enabled === true);
      changed.current();
    });
    return () => {
      alive = false;
    };
  }, [speaker, storageUser, storageConversation]);
  const identitySignature = `${speaker.identityEnabled}|${speaker.pending
    .map(candidate => `${candidate.id}:${candidate.count}`)
    .join(',')}|${speaker
    .exportIdentityState()
    .known.map(item => `${item.personId}:${item.label}`)
    .join(',')}`;
  useEffect(() => {
    if (!storageConversation) return;
    if (speaker.identityEnabled)
      void saveSpeakerIdentity(storageUser, storageConversation, speaker.exportIdentityState());
    else void clearSpeakerIdentity(storageUser, storageConversation);
  }, [speaker, storageUser, storageConversation, identitySignature]);
  const previousSpeaker = useRef(speaker);
  useEffect(() => {
    if (previousSpeaker.current === speaker) return;
    active.current?.controller.abort();
    active.current = undefined;
    setRecording(false);
    setError(false);
    previousSpeaker.current = speaker;
  }, [speaker]);

  function cancel() {
    active.current?.controller.abort();
    active.current = undefined;
    setRecording(false);
    speaker.clearEnrollment();
    speaker.setEnabled(enabled);
    onChanged();
  }

  async function record() {
    if (active.current || !available) return;
    const controller = new AbortController();
    active.current = { controller };
    setError(false);
    setRecording(true);
    try {
      const { capture } = await import('./voice-detector');
      if (controller.signal.aborted) return;
      const finish = await capture(
        controller.signal,
        true,
        () => {},
        samples => {
          if (controller.signal.aborted) return;
          if (!speaker.enrollSample(samples)) setError(true);
          onChanged();
          setRecording(false);
          active.current = undefined;
        },
        () => {
          if (controller.signal.aborted) return;
          setError(true);
          setRecording(false);
          active.current = undefined;
        }
      );
      if (finish && !controller.signal.aborted && active.current) active.current.finish = finish;
    } catch {
      if (!controller.signal.aborted) {
        setError(true);
        setRecording(false);
        active.current = undefined;
      }
    }
  }

  function finish() {
    const current = active.current;
    if (!current?.finish) return;
    const done = current.finish;
    current.finish = undefined;
    done();
  }

  function toggle(next: boolean) {
    if (!next) {
      cancel();
      speaker.clear();
      speaker.setEnabled(false);
      onChanged();
      onEnabledChange(false);
      return;
    }
    speaker.setEnabled(true);
    onEnabledChange(true);
  }

  const canRecordNewVoice = participantConsent && memoryAllowed === true && peopleAllowed === true;

  function clear() {
    cancel();
    speaker.clearEnrollment();
    speaker.setEnabled(enabled);
    setError(false);
    onChanged();
  }

  function confirmCandidate(id: string) {
    const personId = chosen[id];
    const person = people.find(item => item.id === personId);
    if (!person || !speaker.confirmPending(id, person.id, person.label)) return;
    setChosen(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    onChanged();
  }

  function rebindVoice(personId: string) {
    const nextId = bindingTarget[personId];
    const person = people.find(item => item.id === nextId);
    if (!person || !speaker.rebindVoice(personId, person.id, person.label)) return;
    setBindingTarget(previous => {
      const next = { ...previous };
      delete next[personId];
      return next;
    });
    onChanged();
  }

  function removeVoiceBinding(personId: string) {
    if (!speaker.removeVoiceBinding(personId)) return;
    setBindingTarget(previous => {
      const next = { ...previous };
      delete next[personId];
      return next;
    });
    onChanged();
  }

  function rejectCandidate(id: string) {
    if (!speaker.rejectPending(id)) return;
    setChosen(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    if (adding === id) {
      setAdding(undefined);
      setNewName('');
      setCreateError(false);
    }
    onChanged();
  }

  async function createPerson(candidateId: string) {
    const name = newName.trim();
    if (!name || adding !== candidateId) return;
    setCreateError(false);
    try {
      const result = await api<{ id?: string; label?: string; name?: string }>('/people', 'POST', {
        name,
        relation: newRelation
      });
      const personId = result.id;
      const label = result.label ?? result.name ?? name;
      const displayLabel = `${label}（${speakerRelationLabels[language][newRelation]}）`;
      if (!personId || !speaker.confirmPending(candidateId, personId, displayLabel)) {
        throw new Error('person was not created');
      }
      setPeople(previous => [
        ...previous.filter(person => person.id !== personId),
        { id: personId, label: displayLabel }
      ]);
      setAdding(undefined);
      setNewName('');
      onChanged();
    } catch {
      setCreateError(true);
    }
  }

  return (
    <div className="speaker-panel">
      <label className="speaker-toggle">
        <input type="checkbox" checked={enabled} onChange={event => toggle(event.target.checked)} />{' '}
        {text.speakerToggle}
      </label>
      <p className="speaker-description">{text.speakerDescription}</p>
      {enabled && (
        <div className="speaker-enrollment">
          <p>{text.speakerConsent}</p>
          <label className="speaker-toggle">
            <input
              type="checkbox"
              checked={speaker.identityEnabled}
              disabled={!canRecordNewVoice && !speaker.identityEnabled}
              onChange={event => {
                if (event.target.checked && !canRecordNewVoice) return;
                speaker.setIdentityEnabled(event.target.checked);
                if (!event.target.checked) setParticipantConsent(false);
                onChanged();
              }}
            />{' '}
            {text.identityToggle}
          </label>
          <label className="speaker-toggle">
            <input
              type="checkbox"
              checked={participantConsent}
              onChange={event => {
                const next = event.target.checked;
                setParticipantConsent(next);
                if (!next && speaker.identityEnabled) {
                  speaker.setIdentityEnabled(false);
                  onChanged();
                }
              }}
            />{' '}
            {text.identityConsent}
          </label>
          {!canRecordNewVoice && !speaker.identityEnabled && (
            <p className="speaker-description">{text.identityRequiresPeople}</p>
          )}
          <p className="speaker-description">{text.identityDescription}</p>
          <p className="speaker-progress">
            {speaker.enrolled ? text.speakerReady : text.speakerProgress(speaker.sampleCount)}
          </p>
          {speaker.lastKnown && (
            <p className="speaker-known" role="status">
              {speaker.lastKnownPersonId ? (
                <a href={`#person-${speaker.lastKnownPersonId}`}>{text.speakerKnown(speaker.lastKnown)}</a>
              ) : (
                text.speakerKnown(speaker.lastKnown)
              )}
            </p>
          )}
          {!speaker.enrolled && !recording && (
            <button type="button" onClick={() => void record()} disabled={!available}>
              {text.speakerRecord}
            </button>
          )}
          {recording && (
            <div className="speaker-recording">
              <span role="status">{text.speakerListening}</span>
              <button type="button" onClick={finish}>
                {text.speakerFinish}
              </button>
              <button type="button" onClick={cancel}>
                {text.speakerCancel}
              </button>
            </div>
          )}
          {speaker.enrolled && (
            <button type="button" onClick={clear}>
              {text.speakerRerecord}
            </button>
          )}
          {speaker.identityEnabled && speaker.pending.length > 0 && (
            <div className="speaker-candidates" aria-label={text.speakerCandidates}>
              <strong>{text.speakerCandidates}</strong>
              <p>{text.speakerPendingHint}</p>
              {speaker.pending.map(candidate => (
                <div className="speaker-candidate" key={candidate.id}>
                  <span>
                    {text.speakerCandidate(candidate.count)} ·{' '}
                    {candidate.expiresAt === 0
                      ? text.speakerAfterHangup
                      : `${text.speakerExpiry} ${new Date(candidate.expiresAt).toLocaleString(language === 'en' ? 'en-US' : 'zh-CN')}`}
                  </span>
                  {people.length > 0 ? (
                    <>
                      <select
                        aria-label={text.speakerChoose}
                        value={chosen[candidate.id] ?? ''}
                        onChange={event => setChosen(previous => ({ ...previous, [candidate.id]: event.target.value }))}
                      >
                        <option value="">{text.speakerChoose}</option>
                        {people.map(person => (
                          <option key={person.id} value={person.id}>
                            {person.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!chosen[candidate.id]}
                        onClick={() => confirmCandidate(candidate.id)}
                      >
                        {text.speakerConfirm}
                      </button>
                    </>
                  ) : (
                    <span className="speaker-muted">{text.speakerNoPeople}</span>
                  )}
                  {adding === candidate.id ? (
                    <form
                      className="speaker-new-person"
                      onSubmit={event => {
                        event.preventDefault();
                        void createPerson(candidate.id);
                      }}
                    >
                      <label>
                        {text.speakerName}{' '}
                        <input
                          autoFocus
                          value={newName}
                          maxLength={20}
                          placeholder={text.speakerNamePlaceholder}
                          onChange={event => setNewName(event.target.value)}
                        />
                      </label>
                      <label>
                        {text.speakerRelation}{' '}
                        <select
                          value={newRelation}
                          onChange={event => setNewRelation(event.target.value as RelationType)}
                        >
                          {speakerRelations.map(relation => (
                            <option key={relation} value={relation}>
                              {speakerRelationLabels[language][relation]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button type="submit" disabled={!newName.trim()}>
                        {text.speakerCreate}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdding(undefined);
                          setNewName('');
                          setCreateError(false);
                        }}
                      >
                        {text.speakerCancelCreate}
                      </button>
                      {createError && (
                        <span className="speaker-error" role="alert">
                          {text.speakerCreateFailed}
                        </span>
                      )}
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAdding(candidate.id);
                        setNewName('');
                        setNewRelation('friend');
                        setCreateError(false);
                      }}
                    >
                      {text.speakerAddPerson}
                    </button>
                  )}
                  <button type="button" onClick={() => rejectCandidate(candidate.id)}>
                    {text.speakerIgnore}
                  </button>
                </div>
              ))}
            </div>
          )}
          {speaker.identityEnabled && speaker.knownBindings.length > 0 && (
            <div className="speaker-candidates" aria-label={text.speakerKnownBindings}>
              <strong>{text.speakerKnownBindings}</strong>
              {speaker.knownBindings.map(binding => (
                <div className="speaker-candidate" key={`bound-${binding.personId}`}>
                  <span>{binding.label}</span>
                  {people.length > 1 && (
                    <>
                      <select
                        aria-label={text.speakerBindingChoose}
                        value={bindingTarget[binding.personId] ?? ''}
                        onChange={event =>
                          setBindingTarget(previous => ({ ...previous, [binding.personId]: event.target.value }))
                        }
                      >
                        <option value="">{text.speakerBindingChoose}</option>
                        {people
                          .filter(person => person.id !== binding.personId)
                          .map(person => (
                            <option key={person.id} value={person.id}>
                              {person.label}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!bindingTarget[binding.personId]}
                        onClick={() => rebindVoice(binding.personId)}
                      >
                        {text.speakerRebind}
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => removeVoiceBinding(binding.personId)}>
                    {text.speakerRemoveBinding}
                  </button>
                </div>
              ))}
            </div>
          )}
          {error && (
            <p className="speaker-error" role="alert">
              {text.speakerRejected}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
export function useSpeech(allowed: boolean) {
  const language = useUiLanguage();
  const text = copy[language];
  const [playing, setPlaying] = useState<{ reply: string; narration?: HTMLAudioElement }>();
  const [failed, setFailed] = useState(false);
  const current = useRef<{ audio: HTMLAudioElement; id?: string } | undefined>(undefined);
  function stop() {
    const play = current.current;
    current.current = undefined;
    setPlaying(undefined);
    if (!play) return;
    play.audio.onended = null;
    play.audio.onerror = null;
    play.audio.oncanplay = null;
    play.audio.pause();
    play.audio.removeAttribute('src');
    play.audio.load();
    if (play.id) void api(`/audio/${play.id}`, 'DELETE').catch(() => {});
  }
  async function speak(reply: string, sentAt?: number) {
    if (!allowed) return;
    const displayedAt = Date.now();
    stop();
    setFailed(false);
    const audio = new Audio();
    // Only the first, automatic reading should reveal text. Replays keep the full transcript.
    setPlaying({ reply, narration: sentAt === undefined ? undefined : audio });
    const play: { audio: HTMLAudioElement; id?: string } = { audio };
    current.current = play;
    const fail = () => {
      if (current.current === play) {
        stop();
        setFailed(true);
      }
    };
    try {
      const ticket = await api<{ id: string; committedAt?: number; tone?: string; config?: string }>(
        `/speech/${reply}`,
        'POST'
      );
      if (current.current !== play) {
        void api(`/audio/${ticket.id}`, 'DELETE').catch(() => {});
        return;
      }
      play.id = ticket.id;
      if (sentAt && ticket.committedAt) {
        const { committedAt, tone, config } = ticket;
        audio.oncanplay = () => {
          audio.oncanplay = null;
          if (current.current === play)
            window.dispatchEvent(
              new CustomEvent('momo-speech-sample', {
                detail: { sentAt, committedAt, displayedAt, playableAt: Date.now(), tone, config }
              })
            );
        };
      }
      audio.onended = stop;
      audio.onerror = fail;
      audio.src = `${chatApi}/audio/${ticket.id}`;
      await audio.play();
    } catch {
      fail();
    }
  }
  useLayoutEffect(() => {
    if (!allowed) {
      stop();
      setFailed(false);
    }
    return stop;
  }, [allowed]);
  return {
    playing: playing?.reply,
    narration: playing?.narration,
    failure: failed ? text.speechUnavailable : '',
    speak,
    stop
  };
}
