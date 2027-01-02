import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, accountChannel, apiSound, chatApi, limit, localChat, unanswered } from './chat-api';
import { serverBuild } from './server-build';
import { useUiLanguage } from './i18n';
import { notify } from './overlays';
import { localSpeakerEmbedding } from './voice-input';
import { openingCopy, when } from '@meetmomo/momo-wording';
import type { Opening } from './opening';
import type { Channels, MemoryStatus, RelationType, SpeakerModel, VoiceService } from '@meetmomo/momo-contract';
import { usableSpeakerAudio, SpeakerVerifier } from './speaker-verification';
import {
  clearPendingSpeakers,
  clearSpeakerIdentityUser,
  openSpeakerIdentity,
  watchSpeakerIdentity
} from './speaker-storage';

const copy = {
  'zh-CN': {
    operationFailed: '操作未完成，请重试。',
    speechUnavailable: '语音暂不可用，文字仍可查看。',
    speakerPanel: '本机声纹验证',
    speakerOff: '未配置本机声纹模型，连续对话可能收录旁人的话。',
    speakerFailed: '本机声纹录入中断，已清除本次录入。请检查麦克风和模型。',
    speakerSearch: '搜索姓名或称呼',
    speakerLater: '稍后处理',
    speakerNew: '听到一个新声音，是谁？',
    speakerNow: '现在确认',
    speakerOpening: '正在检查本机授权',
    speakerClear: '撤回保存授权并删除本机声纹',
    speakerStorageError: '无法核对本机声纹记录，已停止记录。请检查设置后重新授权。',
    speakerToggle: '只听我的声音',
    speakerDescription:
      '仅用于本机试验。用途是连续对话时只转写你的声音，跳过旁人。录音只交给本机服务比对，重叠说话仍可能混入旁人。挂断、取消、切换会话或模型、退出账号时清除本人声纹。',
    identityToggle: '记录新声纹',
    identityDescription:
      '另行授权后，旁人声音才会形成待确认候选。片段仅供本机比对，不转写。关闭记录会清除候选和已关联声纹，保留人物。',
    identityConsent: '我已确认在场参与者同意记录其声音，并理解只保存在本机。',
    identityRequiresPeople: '请先开启长期记忆和「身边的人」，再单独授权记录新声纹。',
    speakerConsent: '请确认你同意录入自己的声音。请说三句不同的话，每句 3–5 秒。登记语音不会转写或发给聊天模型。',
    speakerRecord: '录入声音',
    speakerRerecord: '重新录入',
    speakerFinish: '结束这一段',
    speakerCancel: '取消录入',
    speakerListening: '请说一句完整的话，然后结束录入',
    speakerRecording: '正在收音',
    speakerProgress: (count: number) => `已完成 ${count}/3 段`,
    speakerReady: '声纹已就绪。连续对话只会转写通过验证的声音。',
    speakerKnown: (label: string) => `已识别为「${label}」，这段声音不会发送。`,
    speakerRejected: '没有录到 3–5 秒清晰语音，请重录这一段。',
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
    operationFailed: 'The action did not complete. Try again.',
    speechUnavailable: 'Speech is temporarily unavailable. You can still read the text.',
    speakerPanel: 'Local speaker verification',
    speakerOff: 'No local speaker model is configured. Calls may pick up nearby voices.',
    speakerFailed: 'Enrollment interrupted. Samples cleared. Check the microphone and local model.',
    speakerSearch: 'Search names and aliases',
    speakerNew: 'Who is this new voice?',
    speakerLater: 'Review later',
    speakerNow: 'Review now',
    speakerOpening: 'Checking local permission',
    speakerClear: 'Withdraw consent and erase local voices',
    speakerStorageError:
      'Local voice records could not be verified. Recording new voices has stopped. Check settings before granting permission again.',
    speakerToggle: 'Only listen to my voice',
    speakerDescription:
      'Experimental. Used so that continuous conversation transcribes only your voice and skips others. Audio is compared only on this device. Overlapping speech may still be included. Hangup, cancel, changing chats or model, or signing out clears enrollment.',
    identityToggle: 'Record new voices',
    identityDescription:
      'With separate consent, nearby voices can become review candidates. They stay on this device without transcription. Turning off recording removes pending and linked voices, keeping the people.',
    identityConsent:
      'I confirm that everyone present agrees to voice recording and understands it stays on this device.',
    identityRequiresPeople: 'Turn on long-term memory and People first, then separately authorize new voice recording.',
    speakerConsent:
      'Confirm that you agree to record three different sentences, each 3–5 seconds long. The local service compares samples without transcription or sharing with the chat model.',
    speakerRecord: 'Record voice',
    speakerRerecord: 'Record again',
    speakerFinish: 'Finish this sample',
    speakerCancel: 'Cancel recording',
    speakerListening: 'Say one complete sentence, then finish the sample',
    speakerRecording: 'Listening',
    speakerProgress: (count: number) => `${count}/3 samples complete`,
    speakerReady: 'Voice profile ready. Continuous conversation will transcribe only verified speech.',
    speakerKnown: (label: string) => `Recognized as “${label}”. This segment will not be sent.`,
    speakerRejected: 'Record 3–5 seconds of clear speech and try again.',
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
export { copy as channelsCopy };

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
// `external` sends each new reply to an outside voice service (MOMO-US-406), once the user agreed to its address.
export type SpeechMode = false | 'local' | 'synthetic' | 'external';
export type SpeechState = {
  available: boolean;
  enabled: boolean;
  mode: Exclude<SpeechMode, false>;
  receiver?: string;
  service?: VoiceService;
};
export function announceChange(type: 'account' | 'agent' | 'speech' | 'conversation' | 'onboarding' = 'account') {
  const bus = new BroadcastChannel(accountChannel);
  bus.postMessage({ tab: tabId, type });
  bus.close();
}
export function ChannelsPanel({
  user,
  callActive,
  onAudio,
  onSpeech,
  onInput,
  reset,
  speaker,
  conversationId,
  speakerEnabled,
  onSpeakerEnabled,
  onSpeakerChanged,
  onSpeakerModel,
  onOpening
}: {
  user: string;
  callActive?: boolean;
  onAudio: (mode: SpeechMode) => void;
  onSpeech: (state: SpeechState) => void;
  // Undefined: nobody has answered for a while, so the page no longer knows.
  onInput: (available?: boolean) => void;
  reset: () => void;
  speaker: SpeakerVerifier;
  conversationId?: string;
  speakerEnabled: boolean;
  onSpeakerEnabled: (enabled: boolean) => void;
  onSpeakerChanged: () => void;
  onSpeakerModel?: (model?: SpeakerModel) => void;
  // What Momo asked first and nobody answered yet (MOMO-US-308). Must stay the same function.
  onOpening?: (opening?: Opening) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const first = openingCopy[language];
  const [status, setStatus] = useState<Channels>();
  const [version, bump] = useState(0);
  useEffect(() => {
    const guard = new AbortController();
    let reading = false;
    let missed = 0;
    let heard = Date.now();
    async function load() {
      if (reading) return;
      reading = true;
      const answer = limit(5000, guard.signal);
      try {
        const next = await api<Channels>('/channels', 'GET', undefined, answer.signal);
        if (guard.signal.aborted) return;
        missed = 0;
        heard = Date.now();
        if (next.user !== user) {
          reset();
          return;
        }
        onInput(next.available.input === true);
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
        const model = next.available.speaker;
        // Voiceprint is not open on a server yet, whatever it reports (MOMO-US-407).
        if (serverBuild || !local || !next.available.input || (model !== 'campplus' && model !== 'eres2netv2'))
          delete next.available.speaker;
        onSpeakerModel?.(next.available.speaker);
        const receiver = next.available.speechReceiver;
        const mode = receiver ? 'external' : next.available.localSpeech || localChat ? 'local' : 'synthetic';
        onSpeech({
          available: next.available.speech,
          enabled: next.speech,
          mode,
          receiver,
          service: next.available.speechService
        });
        onAudio(next.available.speech && next.speech ? mode : false);
        onOpening?.(next.available.greeting ? next.inbox[0] : undefined);
        setStatus(next);
      } catch (error) {
        // One answer that fails or comes late changes nothing. After the second in a row nobody knows whether this page may
        // still listen, and a call ends: at most 15 s after the last answer, which is 2.5 s until the page asks, 5 s
        // without an answer, and both once more. The timers of a page in the background or of a computer that slept come
        // later than that, and then the first one counts. So does a refusal, which is an answer.
        const silent = unanswered(error);
        if (!guard.signal.aborted && !(silent && ++missed < 2 && Date.now() - heard < 15_000)) {
          onInput(silent ? undefined : false);
          onSpeakerModel?.(undefined);
          onSpeech({ available: false, enabled: false, mode: localChat ? 'local' : 'synthetic' });
          onAudio(false);
          setStatus(undefined);
        }
      } finally {
        answer.end();
        reading = false;
      }
    }
    void load();
    const timer = setInterval(load, 2500);
    return () => {
      clearInterval(timer);
      guard.abort();
    };
  }, [version, user, onAudio, onSpeech, onInput, onSpeakerModel, onOpening, reset]);
  async function change(path: string, body?: unknown) {
    try {
      await api(path, body ? 'PUT' : 'POST', body);
      bump(v => v + 1);
      announceChange(path === '/speech' ? 'speech' : 'account');
    } catch {
      notify.failed(text.operationFailed);
    }
  }
  const voiceprint = !serverBuild && status?.available.input;
  if (!status || (!status.available.greeting && !voiceprint)) return null;
  return (
    <section className="channel-panel" aria-label={voiceprint ? text.speakerPanel : first.allow}>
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
            {first.allow}
          </label>
          <p>{status.quieted ? first.quieted : status.greeting && !status.plans ? first.plans : first.about}</p>
          {status.greeting && status.paused && (
            <p>
              {first.paused} <button onClick={() => void change('/greeting/resume')}>{first.resume}</button>
            </p>
          )}
        </>
      )}
      {voiceprint &&
        (status.available.speaker && conversationId ? (
          <SpeakerVerificationPanel
            key={`${user}/${conversationId}/${status.available.speaker}`}
            language={language}
            callActive={callActive}
            speaker={speaker}
            storageUser={user}
            enabled={speakerEnabled}
            onEnabledChange={onSpeakerEnabled}
            onChanged={onSpeakerChanged}
            speakerModel={status.available.speaker}
          />
        ) : (
          <div className="speaker-panel">
            <label className="speaker-toggle">
              <input type="checkbox" disabled checked={false} readOnly /> {text.speakerToggle}
            </label>
            <p className="speaker-description">{text.speakerOff}</p>
          </div>
        ))}
    </section>
  );
}

// Review runs with a separate verifier. It has no microphone, enrollment or link to the active call.
export function StoredVoiceReview({ user, model }: { user: string; model: SpeakerModel }) {
  const language = useUiLanguage();
  const [review] = useState(() => new SpeakerVerifier());
  const [, refresh] = useState(0);
  return (
    <SpeakerVerificationPanel
      language={language}
      storageUser={user}
      speakerModel={model}
      speaker={review}
      enabled
      reviewOnly
      onChanged={() => refresh(value => value + 1)}
    />
  );
}

function SpeakerVerificationPanel({
  language,
  callActive = false,
  speaker,
  storageUser,
  enabled,
  onEnabledChange,
  onChanged,
  speakerModel,
  reviewOnly = false
}: {
  language: 'zh-CN' | 'en';
  callActive?: boolean;
  speaker: SpeakerVerifier;
  storageUser: string;
  enabled: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  reviewOnly?: boolean;
  onChanged: () => void;
  speakerModel: SpeakerModel;
}) {
  const text = copy[language];
  const active = useRef<{ controller: AbortController; finish?: () => void } | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<'speakerRejected' | 'speakerFailed' | 'speakerStorageError'>();
  const [people, setPeople] = useState<{ id: string; label: string; aliases: string[]; revision: number }[]>([]);
  const [allowed, setAllowed] = useState(false);
  const [participantConsent, setParticipantConsent] = useState(false);
  const [opening, setOpening] = useState(false);
  const registry = useRef<AbortController | undefined>(undefined);
  const closing = useRef(new Set<AbortController>());
  const [search, setSearch] = useState('');
  const [later, setLater] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [bindingTarget, setBindingTarget] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<string>();
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState<RelationType>('friend');
  const [createError, setCreateError] = useState(false);
  const changed = useRef(onChanged);
  const previousCall = useRef(false);
  useEffect(() => {
    changed.current = onChanged;
  }, [onChanged]);
  useEffect(() => {
    if (callActive && !previousCall.current) speaker.beginIdentityCall();
    else if (previousCall.current && !callActive) speaker.endIdentityCall();
    previousCall.current = callActive;
  }, [callActive, speaker]);

  async function suspend() {
    const controller = registry.current;
    if (controller) closing.current.add(controller);
    speaker.onIdentityChange = undefined;
    speaker.identityCurrent = undefined;
    speaker.setIdentityEnabled(false);
    setParticipantConsent(false);
    setOpening(false);
    setAdding(undefined);
    setChosen({});
    setBindingTarget({});
    changed.current();
    try {
      await speaker.flushIdentityChanges();
    } finally {
      if (registry.current === controller) {
        controller?.abort();
        registry.current = undefined;
      }
      if (controller) closing.current.delete(controller);
    }
  }

  useLayoutEffect(() => {
    speaker.setEmbeddingModel(speakerModel);
    const leave = () => {
      active.current?.controller.abort();
      active.current = undefined;
      speaker.endIdentityCall();
      speaker.clear();
      registry.current?.abort();
      speaker.onIdentityChange = undefined;
      speaker.identityCurrent = undefined;
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [speaker, speakerModel]);

  function confirmedPeople(result: Partial<MemoryStatus>) {
    if (
      result.enabled !== true ||
      result.people !== true ||
      !Array.isArray(result.about?.people) ||
      !Array.isArray(result.candidates)
    )
      return;
    const versions = new Map(
      result.candidates
        .filter(item => item.kind === 'person' && item.state === 'confirmed' && !item.expired)
        .map(item => [item.id, item.revision])
    );
    return result.about.people.flatMap(person => {
      const proposal = person.proposal;
      const revision = versions.get(person.id);
      if (
        revision === undefined ||
        person.state !== 'confirmed' ||
        !proposal ||
        'action' in proposal ||
        proposal.relation === 'pet'
      )
        return [];
      return [
        {
          id: person.id,
          revision,
          aliases: proposal.aliases,
          label: `${proposal.name ?? proposal.aliases[0] ?? '未命名'}（${speakerRelationLabels[language][proposal.relation]}）`
        }
      ];
    });
  }

  useEffect(() => {
    if (!enabled) {
      void suspend();
      setAllowed(false);
      return;
    }
    const abort = new AbortController();
    const unsubscribe = watchSpeakerIdentity(storageUser, () => void suspend());
    let reading = false;
    const loadPeople = async () => {
      if (reading) return;
      reading = true;
      const answer = limit(5000, abort.signal);
      try {
        const result = await api<Partial<MemoryStatus>>('/memory', 'GET', undefined, answer.signal);
        if (abort.signal.aborted) return;
        const current = confirmedPeople(result);
        setAllowed(!!current);
        setPeople(current ?? []);
        if (!current) {
          if (registry.current) {
            void suspend();
            if (result.enabled === false || result.people === false) await clearPendingSpeakers(storageUser);
          }
          return;
        }
        if (
          speaker.identityEnabled &&
          speaker.updateKnownLabels(current.map(person => ({ personId: person.id, label: person.label })))
        )
          changed.current();
      } catch {
        if (!abort.signal.aborted) {
          setPeople([]);
          setAllowed(false);
          void suspend();
        }
      } finally {
        answer.end();
        reading = false;
      }
    };
    void loadPeople();
    const timer = setInterval(loadPeople, 3000);
    return () => {
      unsubscribe();
      clearInterval(timer);
      abort.abort();
    };
  }, [enabled, language, speaker, storageUser]);

  function revoke() {
    void suspend();
    void clearSpeakerIdentityUser(storageUser).catch(() => setError('speakerStorageError'));
  }

  async function authorize() {
    if (registry.current || !allowed || (!reviewOnly && !participantConsent) || !enabled) return;
    const controller = new AbortController();
    registry.current = controller;
    setOpening(true);
    const { signal } = controller;
    const invalid = () => {
      if (signal.aborted) return;
      void suspend();
      setError('speakerStorageError');
    };
    try {
      const result = await api<Partial<MemoryStatus>>('/memory', 'GET', undefined, signal);
      const current = confirmedPeople(result);
      if (!current) return invalid();
      const account = await openSpeakerIdentity(storageUser, speakerModel, signal);
      if (
        signal.aborted ||
        registry.current !== controller ||
        closing.current.has(controller) ||
        (!reviewOnly && !speaker.enabled) ||
        speaker.embeddingModel !== speakerModel
      )
        return;
      const labels = new Map(current.map(person => [person.id, person.label]));
      const known = account.state.known.flatMap(item => {
        const label = labels.get(item.personId);
        return label ? [{ ...item, label }] : [];
      });
      speaker.restoreIdentityState({ ...account.state, known, enabled: true });
      speaker.identityCurrent = async () => {
        if (signal.aborted) return false;
        const answer = limit(5000, signal);
        try {
          // A participant or a graph node may have been withdrawn since the last panel refresh.
          const settings = await api<Partial<MemoryStatus>>('/memory', 'GET', undefined, answer.signal);
          if (signal.aborted) return false;
          const graph = confirmedPeople(settings);
          if (!graph) {
            void suspend();
            setAllowed(false);
            if (settings.enabled === false || settings.people === false) await clearPendingSpeakers(storageUser);
            return false;
          }
          if (speaker.updateKnownLabels(graph.map(person => ({ personId: person.id, label: person.label }))))
            changed.current();
          if ((await account.current()) && !signal.aborted) return true;
        } catch {
          /* Unavailable storage cannot authorize a stale binding. */
        } finally {
          answer.end();
        }
        invalid();
        return false;
      };
      speaker.onIdentityChange = state => {
        if (!signal.aborted) {
          return account.save(state).then(ok => {
            if (!ok) invalid();
          }, invalid);
        }
      };
      if (known.length !== account.state.known.length) speaker.onIdentityChange(speaker.exportIdentityState());
      setPeople(current);
      setOpening(false);
      setError(undefined);
      changed.current();
    } catch {
      invalid();
    }
  }

  useEffect(() => {
    if (allowed && reviewOnly) void authorize();
  }, [allowed, reviewOnly]);

  // Recheck the current graph, storage revision and consent before changing a binding.
  async function reviewPerson(personId?: string) {
    const signal = registry.current?.signal;
    if (!signal || !speaker.identityEnabled || !(await speaker.identityCurrent?.())) return;
    const current = await api<Partial<MemoryStatus>>('/memory', 'GET', undefined, signal)
      .then(confirmedPeople)
      .catch(() => undefined);
    if (signal.aborted || !speaker.identityEnabled || !current) return;
    const person = current.find(item => item.id === personId);
    const displayed = people.find(item => item.id === personId);
    if (personId && (!person || person.label !== displayed?.label || person.revision !== displayed.revision)) {
      setChosen({});
      setBindingTarget({});
      setPeople(current);
      return;
    }
    return { signal, person };
  }

  function cancel() {
    active.current?.controller.abort();
    active.current = undefined;
    setRecording(false);
    speaker.clearEnrollment();
    onChanged();
  }

  async function record() {
    if (active.current || !speaker.enabled || speaker.embeddingModel !== speakerModel) return;
    const controller = new AbortController();
    active.current = { controller };
    const { signal } = controller;
    setError(undefined);
    setRecording(true);
    function complete(problem?: 'speakerRejected' | 'speakerFailed') {
      if (signal.aborted || active.current?.controller !== controller) return;
      controller.abort();
      active.current = undefined;
      if (problem === 'speakerFailed') speaker.clearEnrollment();
      setError(problem);
      setRecording(false);
      changed.current();
    }
    try {
      const { capture } = await import('./voice-detector');
      if (signal.aborted) return;
      const finish = await capture(
        signal,
        true,
        () => {},
        async samples => {
          if (signal.aborted) return;
          if (!usableSpeakerAudio(samples, true)) return complete('speakerRejected');
          try {
            const embedding = await localSpeakerEmbedding(samples, speakerModel, signal);
            if (signal.aborted || active.current?.controller !== controller || speaker.embeddingModel !== speakerModel)
              return;
            const accepted = speaker.enrollEmbedding(embedding);
            embedding.fill(0);
            complete(accepted ? undefined : 'speakerRejected');
          } catch {
            complete('speakerFailed');
          } finally {
            samples.fill(0);
          }
        },
        () => complete('speakerFailed')
      );
      if (finish && !signal.aborted && active.current?.controller === controller) active.current.finish = finish;
    } catch {
      complete('speakerFailed');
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
      speaker.endIdentityCall();
      void suspend();
    }
    setError(undefined);
    onEnabledChange?.(next);
  }

  function clear() {
    cancel();
    setError(undefined);
  }

  async function confirmCandidate(id: string) {
    const { person } = (await reviewPerson(chosen[id])) ?? {};
    if (!person || !speaker.confirmPending(id, person.id, person.label)) {
      // The candidate may have expired while the list was on screen. Refresh so it disappears instead of lingering.
      onChanged();
      return;
    }
    setChosen(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    onChanged();
  }

  async function rebindVoice(personId: string) {
    const { person } = (await reviewPerson(bindingTarget[personId])) ?? {};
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
    if (creating || !name || adding !== candidateId) return;
    setCreating(true);
    setCreateError(false);
    try {
      const check = await reviewPerson();
      if (!check || !speaker.pending.some(item => item.id === candidateId)) {
        onChanged();
        return;
      }
      const result = await api<{ id?: string; label?: string; name?: string; revision: number }>(
        '/people',
        'POST',
        {
          name,
          relation: newRelation
        },
        check.signal
      );
      if (check.signal.aborted) return;
      const personId = result.id;
      const label = result.label ?? result.name ?? name;
      const displayLabel = `${label}（${speakerRelationLabels[language][newRelation]}）`;
      if (!personId || !speaker.confirmPending(candidateId, personId, displayLabel)) {
        throw new Error('person was not created');
      }
      setPeople(previous => [
        ...previous.filter(person => person.id !== personId),
        { id: personId, label: displayLabel, aliases: [], revision: result.revision }
      ]);
      setAdding(undefined);
      setNewName('');
      onChanged();
    } catch {
      setCreateError(true);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="speaker-panel">
      {!reviewOnly && (
        <>
          <label className="speaker-toggle">
            <input type="checkbox" checked={enabled} onChange={event => toggle(event.target.checked)} />{' '}
            {text.speakerToggle}
          </label>
          <p className="speaker-description">{text.speakerDescription}</p>
        </>
      )}
      {enabled && (
        <div className="speaker-enrollment">
          {!reviewOnly && (
            <>
              <p>{text.speakerConsent}</p>
              <label className="speaker-toggle">
                <input
                  type="checkbox"
                  checked={speaker.identityEnabled}
                  disabled={opening || (!speaker.identityEnabled && (!allowed || !participantConsent))}
                  onChange={event => {
                    if (event.target.checked) void authorize();
                    else revoke();
                  }}
                />{' '}
                {text.identityToggle}
              </label>
              <label className="speaker-toggle">
                <input
                  type="checkbox"
                  checked={participantConsent}
                  disabled={!allowed}
                  onChange={event => {
                    const next = event.target.checked;
                    setParticipantConsent(next);
                    if (!next && registry.current) revoke();
                  }}
                />{' '}
                {text.identityConsent}
              </label>
              {opening && <p role="status">{text.speakerOpening}</p>}
              {!allowed && <p className="speaker-description">{text.identityRequiresPeople}</p>}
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
                <button type="button" onClick={() => void record()}>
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
            </>
          )}
          {speaker.identityEnabled && speaker.pending.length > 0 && (
            <div className="speaker-candidates" aria-label={text.speakerCandidates}>
              <strong>{text.speakerCandidates}</strong>
              <p>{text.speakerPendingHint}</p>
              <input
                type="search"
                aria-label={text.speakerSearch}
                placeholder={text.speakerSearch}
                value={search}
                onChange={event => {
                  setSearch(event.target.value);
                  setChosen({});
                }}
              />
              {speaker.pending.map((candidate, index) => (
                <div className="speaker-candidate" key={candidate.id}>
                  <span>
                    #{index + 1} · {new Date(candidate.firstSeen).toLocaleTimeString(language)} ·{' '}
                    {text.speakerCandidate(candidate.count)} ·{' '}
                    {candidate.expiresAt === 0
                      ? text.speakerAfterHangup
                      : `${text.speakerExpiry} ${when(language, new Date(candidate.expiresAt).toISOString())}`}
                  </span>
                  {!later.includes(candidate.id) && <strong>{text.speakerNew}</strong>}
                  <button
                    type="button"
                    onClick={() =>
                      setLater(previous =>
                        previous.includes(candidate.id)
                          ? previous.filter(id => id !== candidate.id)
                          : [...previous, candidate.id]
                      )
                    }
                  >
                    {later.includes(candidate.id) ? text.speakerNow : text.speakerLater}
                  </button>
                  {!later.includes(candidate.id) && (
                    <>
                      {people.length > 0 ? (
                        <>
                          <select
                            aria-label={text.speakerChoose}
                            value={chosen[candidate.id] ?? ''}
                            onChange={event =>
                              setChosen(previous => ({ ...previous, [candidate.id]: event.target.value }))
                            }
                          >
                            <option value="">{text.speakerChoose}</option>
                            {people
                              .filter(person =>
                                [person.label, ...person.aliases].some(name =>
                                  name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
                                )
                              )
                              .map(person => (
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
                          <button type="submit" disabled={creating || !newName.trim()}>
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
                    </>
                  )}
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
          {reviewOnly && speaker.identityEnabled && (
            <button type="button" onClick={revoke}>
              {text.speakerClear}
            </button>
          )}
          {error && (
            <p className="speaker-error" role="alert">
              {text[error]}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
// WebKit asks for the first two bytes of a sound and gives up when it gets all of it. A reply can only be fetched once,
// so there it is played from memory: in Safari, in every browser on an iPhone and in the desktop pet on a Mac.
const playsStreams = () => !navigator.vendor.startsWith('Apple');
type Play = { audio: HTMLAudioElement; id?: string; url?: string; asking: AbortController };
export function useSpeech(allowed: boolean) {
  const language = useUiLanguage();
  const text = copy[language];
  const [playing, setPlaying] = useState<{ reply: string; audio: HTMLAudioElement; narration?: HTMLAudioElement }>();
  const current = useRef<Play>(undefined);
  function stop() {
    const play = current.current;
    current.current = undefined;
    setPlaying(undefined);
    if (!play) return;
    play.asking.abort();
    play.audio.onended = null;
    play.audio.onerror = null;
    play.audio.oncanplay = null;
    play.audio.pause();
    play.audio.removeAttribute('src');
    play.audio.load();
    if (play.url) URL.revokeObjectURL(play.url);
    if (play.id) void api(`/audio/${play.id}`, 'DELETE').catch(() => {});
  }
  async function speak(reply: string, sentAt?: number) {
    if (!allowed) return;
    const displayedAt = Date.now();
    stop();
    const audio = new Audio();
    // Only the first, automatic reading should reveal text. Replays keep the full transcript.
    setPlaying({ reply, audio, narration: sentAt === undefined ? undefined : audio });
    const play: Play = { audio, asking: new AbortController() };
    current.current = play;
    const fail = () => {
      if (current.current === play) {
        stop();
        notify.failed(text.speechUnavailable);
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
      const path = `/audio/${ticket.id}`;
      if (playsStreams()) audio.src = `${chatApi}${path}`;
      else {
        const sound = await apiSound(path, 'GET', undefined, play.asking.signal);
        if (current.current !== play) return;
        audio.src = play.url = URL.createObjectURL(sound);
      }
      await audio.play();
    } catch {
      fail();
    }
  }
  useLayoutEffect(() => {
    if (!allowed) stop();
    return stop;
  }, [allowed]);
  return {
    playing: playing?.reply,
    narration: playing?.narration,
    // For the pet's mouth (MOMO-US-608).
    player: playing?.audio,
    speak,
    stop
  };
}
