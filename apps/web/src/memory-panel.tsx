import { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Trash2, X } from 'lucide-react';
import { api, chatApi, chatPath, RequestError } from './chat-api';
import { serviceNames, useUiLanguage, type UiLanguage } from './i18n';
import { pendingReview } from '@meetmomo/momo-contract';
import type {
  DeletionPlan,
  DeletionReceipt,
  DeletionStatus,
  MemoryProposal,
  MemoryStatus,
  PendingReview,
  SpeakerModel,
  PersonEdit
} from '@meetmomo/momo-contract';
import { AboutMe, PeopleSection, describeUnderstanding, useUnderstandingText } from './people-panel';
import { GuideHelpButton, type GuideTarget } from './phrase-guide';
import { candidateElementId } from './pending-notice';
import { StoredVoiceReview } from './channels';
import {
  clearSpeakerIdentityUser,
  clearPendingSpeakers,
  speakerSummary,
  removeSpeakerIdentityPerson
} from './speaker-storage';

const copy = {
  'zh-CN': {
    names: {
      city: '居住地',
      housing: '找房近况',
      name: '称呼',
      preference: '个人偏好',
      color: '喜欢的颜色',
      job: '求职近况',
      people: '身边的人',
      traits: '生活习惯',
      all: '全部数据'
    },
    stages: { online: '在线清理', external: '外部副本', backup: '备份轮换' },
    retained: {
      complete: 'Momo 里存的数据已删除',
      stage: '对方仍保留',
      services: serviceNames['zh-CN'],
      note: (names: string) => `聊天内容发给过${names}。对方会按自己的规则保留，Momo 删不掉那边的内容。`
    },
    progressLabel: '删除进度',
    closeProgress: '关闭进度',
    deletionComplete: '删除已完成',
    dataStopped: '已停止使用相关数据',
    overdue: '已超时',
    verified: '已核验',
    pending: '待处理',
    progressUnavailable: '进度暂时不可用',
    errors: {
      memoryAccess: '无法访问记忆，请返回聊天确认登录状态。',
      deletionRolledBack: '删除未生效，原数据保持不变。请稍后重试。',
      operationUnknown: '未能确认操作结果，请刷新核对。删除范围若已变化，请重新预览。'
    },
    title: '记忆与数据',
    refreshMemory: '刷新记忆',
    description: '开启后，新消息中符合规则的事实可用于其他会话。关闭后停止提取和引用，仅使用当前会话的近期对话。',
    allowLongTerm: '允许长期记忆',
    noFacts: '还没有已记录的事实。可以在聊天里说「我的名字是小雨」或「我最喜欢的颜色是紫色」。',
    noCurrentValue: '无当前值',
    overdueFact: '待重新确认',
    historicalFact: '历史记录',
    pendingFact: '待确认',
    currentFact: '当前',
    recordedFacts: '事实记录',
    manageData: '数据管理',
    sourceMessage: (number: number) => `来源消息 #${number}`,
    viewConversation: '查看来源会话',
    forget: (name: string) => `忘记${name}`,
    correctionHint: '要更正记录，可在对话中提供新事实，例如「我搬到杭州了」。',
    createExport: '创建导出',
    downloadExport: '下载 JSON · 24 小时内有效',
    deleteAll: '删除全部数据',
    confirmDelete: (name: string) => `确认删除${name}？`,
    planDescription: (facts: number, turns: number, files: number) =>
      `将清除 ${facts} 条事实、${turns} 轮相关对话，撤销 ${files} 个导出链接。混合消息会整条移除，已下载的文件无法收回。`,
    reviewSnippets: (withMore: boolean) => `核对片段${withMore ? '或补选其他消息' : ''}`,
    accountDeletionWarning: '这会停用当前账号并退出所有窗口，无法撤销。',
    cancel: '取消',
    confirmDeletion: '确认删除',
    allowEvents: '对话后整理有日期的安排（试验）',
    allowReflection: '学习我确认过的交流习惯',
    allowPeople: '记住我提到的家人、朋友和同事（试验）',
    allowTraits: '慢慢了解我的作息和生活习惯（试验）',
    featureHint: '以上四项需开启长期记忆，内容经你确认后才跨会话使用。',
    oneItem: '这一项',
    timezoneMissing: '整理安排需要知道你的时区，请重新登录后再试。',
    proposals: '待确认的记忆变化',
    confirmed: '已确认的安排与习惯',
    noProposals: '暂时没有待确认的变化。',
    eventKind: '安排',
    rescheduleKind: '改期',
    habitKind: '交流习惯',
    toldKind: (device?: string | null) => `${device ? `「${device}」` : '小智设备'}听到的，说话的人不一定是你`,
    habitText: '我分享日常小事时，回应一个细节后停下，不用问题结尾；我主动邀请时只问一个问题。',
    eventTitle: '内容',
    eventDate: '日期',
    saveEdit: '保存修改',
    confirmCandidate: '确认',
    rejectCandidate: '拒绝',
    endCandidate: '标记已结束',
    withdrawCandidate: '撤回',
    expired: '已到期',
    endedCandidate: '已结束',
    supersededCandidate: '已改期',
    withdrawnCandidate: '已撤回',
    localVoiceBound: '本机已关联声纹'
  },
  en: {
    names: {
      city: 'City',
      housing: 'Housing search',
      name: 'Name',
      preference: 'Personal preference',
      color: 'Favorite color',
      job: 'Job search',
      people: 'People in my life',
      traits: 'Habits',
      all: 'All data'
    },
    stages: { online: 'Online cleanup', external: 'External copies', backup: 'Backup rotation' },
    retained: {
      complete: 'The data Momo stored has been deleted',
      stage: 'Still kept there',
      services: serviceNames.en,
      note: (names: string) =>
        `Chat content was sent to ${names}. It is kept there under the service’s own rules, and Momo cannot delete it there.`
    },
    progressLabel: 'Deletion progress',
    closeProgress: 'Close deletion progress',
    deletionComplete: 'Deletion complete',
    dataStopped: 'Use of related data has stopped',
    overdue: 'Timed out',
    verified: 'Verified',
    pending: 'Pending',
    progressUnavailable: 'Progress is temporarily unavailable',
    errors: {
      memoryAccess: 'Could not access memory. Return to chat and confirm that you are signed in.',
      deletionRolledBack: 'The deletion did not take effect. The original data is unchanged. Try again later.',
      operationUnknown:
        'The operation result could not be confirmed. Refresh to check. If the deletion scope changed, preview it again.'
    },
    title: 'Memory & data',
    refreshMemory: 'Refresh memory',
    description:
      'When enabled, eligible facts from new messages can be used in other chats. Turning memory off stops extraction and recall. Recent messages still inform the current chat.',
    allowLongTerm: 'Allow long-term memory',
    noFacts:
      'There are no recorded facts yet. You can say “My name is Xiaoyu” or “My favorite color is purple” in chat.',
    noCurrentValue: 'No current value',
    overdueFact: 'Needs reconfirmation',
    historicalFact: 'Historical record',
    pendingFact: 'Pending confirmation',
    currentFact: 'Current',
    recordedFacts: 'Recorded facts',
    manageData: 'Manage data',
    sourceMessage: (number: number) => `Source message #${number}`,
    viewConversation: 'View source',
    forget: (name: string) => `Forget ${name}`,
    correctionHint: 'To correct a record, share a new fact in chat, such as “I moved to Hangzhou.”',
    createExport: 'Create export',
    downloadExport: 'Download JSON · valid for 24 hours',
    deleteAll: 'Delete all data',
    confirmDelete: (name: string) => `Confirm deleting ${name}?`,
    planDescription: (facts: number, turns: number, files: number) =>
      `This will clear ${facts} facts, remove ${turns} related conversation turns, and revoke ${files} export links. Mixed messages are removed as a whole, and downloaded files cannot be recalled.`,
    reviewSnippets: (withMore: boolean) => `Review snippets${withMore ? ' or select more messages' : ''}`,
    accountDeletionWarning: 'This will deactivate the current account and sign out all windows. It cannot be undone.',
    cancel: 'Cancel',
    confirmDeletion: 'Confirm deletion',
    allowEvents: 'Suggest dated plans after conversations (trial)',
    allowReflection: 'Learn conversation habits I confirm',
    allowPeople: 'Remember family, friends and colleagues I mention (trial)',
    allowTraits: 'Get to know my routine and lifestyle over time (trial)',
    oneItem: 'this item',
    featureHint:
      'These only suggest changes. They are used in other conversations after you confirm. Long-term memory must be on.',
    timezoneMissing: 'Plans need your time zone. Sign in again, then try once more.',
    proposals: 'Memory changes to review',
    confirmed: 'Confirmed plans and habits',
    noProposals: 'Nothing to review right now.',
    eventKind: 'Plan',
    rescheduleKind: 'New date',
    habitKind: 'Conversation habit',
    toldKind: (device?: string | null) => `Heard by ${device ? `“${device}”` : 'a device'}, maybe not from you`,
    habitText:
      'When I share everyday moments, respond to one detail and stop without a question. Ask one question only when I invite it.',
    eventTitle: 'What',
    eventDate: 'Date',
    saveEdit: 'Save changes',
    confirmCandidate: 'Confirm',
    rejectCandidate: 'Reject',
    endCandidate: 'Mark as finished',
    withdrawCandidate: 'Withdraw',
    expired: 'Past',
    endedCandidate: 'Finished',
    supersededCandidate: 'Rescheduled',
    withdrawnCandidate: 'Withdrawn',
    localVoiceBound: 'Local voice bound'
  }
} as const;
export { copy as memoryCopy };

type Key = keyof (typeof copy)['zh-CN']['names'];
type ErrorCode = keyof (typeof copy)['zh-CN']['errors'];

// Response shapes from the shared HTTP contract. The receipt also keeps who asked, for the status check.
type Candidate = MemoryProposal;
// The page never reads the data version. Older servers may omit it.
type Settings = Omit<MemoryStatus, 'version'>;
type Plan = DeletionPlan;
export type Receipt = DeletionReceipt & { user: string };
type Status = DeletionStatus;

export function Progress({ receipt, close }: { receipt: Receipt; close: () => void }) {
  const language = useUiLanguage();
  const text = copy[language];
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
  return (
    <section className="privacy-note" aria-label={text.progressLabel}>
      <button className="float-right" aria-label={text.closeProgress} onClick={close}>
        <X size={18} />
      </button>
      <DeletionSummary result={result} language={language} />
      {failed && <span>{text.progressUnavailable}</span>}
    </section>
  );
}

// `complete` covers Momo's own copies only. Content already sent to an outside model service is named, and neither the
// headline nor the external stage may read as if it had been cleaned up (MOMO-US-408).
export function DeletionSummary({ result, language }: { result?: Status; language: UiLanguage }) {
  const text = copy[language];
  const retained = result?.retained ?? [];
  const names = new Intl.ListFormat(language).format(
    retained.map(service => text.retained.services[service] ?? text.retained.services.external)
  );
  return (
    <>
      <strong>
        {!result?.complete ? text.dataStopped : retained.length ? text.retained.complete : text.deletionComplete}
      </strong>
      {result?.stages.map(stage => (
        <span key={stage.operation}>
          {text.stages[stage.operation]} ·{' '}
          {stage.operation === 'external' && retained.length
            ? text.retained.stage
            : stage.overdue
              ? text.overdue
              : stage.state === 'done'
                ? text.verified
                : text.pending}
        </span>
      ))}
      {retained.length > 0 && <p>{text.retained.note(names)}</p>}
    </>
  );
}

export function MemoryPanel({
  user,
  deleted,
  speakerPersonRemoved,
  speakerModel,
  openGuide,
  onPending
}: {
  user: string;
  deleted: (r: Receipt, scope: { key: Key; item?: string }) => void;
  speakerPersonRemoved?: (personId: string) => void;
  speakerModel?: SpeakerModel;
  openGuide?: (target?: GuideTarget) => void;
  // The chat page's notice (MOMO-US-113) reads the same list this page shows, so the two always agree.
  onPending?: (pending: PendingReview | undefined) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const [settings, setSettings] = useState<Settings>();
  const pending = settings?.enabled ? pendingReview(settings.candidates) : undefined;
  const pendingKey = pending && JSON.stringify(pending);
  useEffect(() => {
    onPending?.(pendingKey ? (JSON.parse(pendingKey) as PendingReview) : undefined);
  }, [pendingKey, onPending]);
  useEffect(() => () => onPending?.(undefined), [onPending]);
  const [plan, setPlan] = useState<Plan>();
  const [error, setError] = useState<ErrorCode>();
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const [file, setFile] = useState<string>();
  const [voices, setVoices] = useState<Awaited<ReturnType<typeof speakerSummary>>>();
  const [reviewVoices, setReviewVoices] = useState(false);
  const deletionPreview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    deletionPreview.current?.scrollIntoView({ block: 'nearest' });
  }, [plan?.key, plan?.item]);
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const result = await api<Partial<Settings> & Pick<Settings, 'enabled' | 'facts'>>(
          '/memory',
          'GET',
          undefined,
          abort.signal
        );
        // Older servers omit the candidate fields. Treat them as switched off.
        if (!abort.signal.aborted)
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
        if (abort.signal.aborted) return;
        const summary =
          result.enabled && result.people && speakerModel
            ? await speakerSummary(user, speakerModel).catch(() => undefined)
            : undefined;
        if (!abort.signal.aborted) setVoices(summary);
      } catch {
        if (!abort.signal.aborted) {
          setSettings(undefined);
          setError('memoryAccess');
        }
      }
    }
    void load();
    const timer = setInterval(load, 3000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, [revision, user, speakerModel]);
  async function act(task: () => Promise<void>) {
    setError(undefined);
    setBusy(true);
    try {
      await task();
      reload(x => x + 1);
    } catch (error) {
      setError(
        error instanceof RequestError && error.code === 'deletion_rolled_back'
          ? 'deletionRolledBack'
          : 'operationUnknown'
      );
    } finally {
      setBusy(false);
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
    if (plan)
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
        setSettings(undefined);
        setFile(undefined);
        reload(x => x + 1);
        deleted({ ...result, user }, { key: plan.key, ...(plan.item ? { item: plan.item } : {}) });
      });
  }
  function requestExport() {
    void act(async () => {
      const { id } = await api<{ id: string }>('/exports', 'POST');
      for (let count = 0; count < 20; count++) {
        const res = await fetch(`${chatApi}/exports/${id}`, { cache: 'no-store' });
        if (res.status === 200) {
          setFile(id);
          return;
        }
        if (res.status !== 202) break;
        await new Promise(resolve => setTimeout(resolve, 350));
      }
      throw new Error('export not ready');
    });
  }
  return (
    <section className="memory-panel" lang={language} aria-labelledby="memory-title">
      <div className="memory-title">
        <h2 id="memory-title">{text.title}</h2>
        <button aria-label={text.refreshMemory} title={text.refreshMemory} onClick={() => reload(n => n + 1)}>
          <RefreshCw size={16} />
        </button>
      </div>
      <p>{text.description}</p>
      {error && <p role="alert">{text.errors[error]}</p>}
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
                    setFile(undefined);
                    setSettings(undefined);
                  });
                }}
              />{' '}
              <span>{text.allowLongTerm}</span>
            </label>
            <GuideHelpButton target={{ section: 'facts', need: 'memory' }} openGuide={openGuide} />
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
              <GuideHelpButton
                target={{
                  section: { events: 'events', reflection: 'habit', people: 'people', traits: 'traits' }[name],
                  need: name
                }}
                openGuide={openGuide}
              />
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
                    · {text.sourceMessage(f.source_no)} ·{' '}
                    {new Date(f.valid_from).toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN')}
                  </p>
                </div>
                <div className="record-actions">
                  <a href={`${chatPath}/${f.conversation_id}`}>{text.viewConversation}</a>
                  <div>
                    <button className="forget" onClick={() => preview(f.fact_key)}>
                      {text.forget(text.names[f.fact_key])}
                    </button>
                    <GuideHelpButton target={{ section: 'facts', need: 'memory' }} openGuide={openGuide} />
                  </div>
                </div>
              </div>
            ))}
          {settings.enabled && settings.facts.length > 0 && <p>{text.correctionHint}</p>}
          <h3>{text.manageData}</h3>
          <div className="memory-data-actions">
            <button className="btn secondary" onClick={requestExport}>
              <Download size={16} />
              {text.createExport}
            </button>
            <button className="btn secondary forget" onClick={() => preview('all')}>
              <Trash2 size={16} />
              {text.deleteAll}
            </button>
          </div>
          {file && (
            <a className="memory-download" href={`${chatApi}/exports/${file}`} download>
              {text.downloadExport}
            </a>
          )}
          {plan && (
            <div className="deletion-preview" ref={deletionPreview}>
              <strong>{text.confirmDelete(plan.item ? text.oneItem : text.names[plan.key])}</strong>
              <p>{text.planDescription(plan.facts ?? 0, plan.turns.length, plan.files ?? 0)}</p>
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
              <div className="memory-data-actions">
                <button className="btn secondary" onClick={() => setPlan(undefined)}>
                  {text.cancel}
                </button>
                <button className="btn primary" onClick={confirm}>
                  {text.confirmDeletion}
                </button>
              </div>
            </div>
          )}
        </fieldset>
      )}
    </section>
  );
}

function Candidates({
  settings,
  act
}: {
  settings: Settings;
  act: (c: Candidate, action: 'confirm' | 'reject' | 'edit' | 'end' | 'withdraw', edit?: object) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const understanding = useUnderstandingText();
  const pending = settings.candidates.filter(c => c.state === 'proposed');
  // Confirmed people and traits are listed and edited in their own section.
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
      {decided.length > 0 && <h3>{text.confirmed}</h3>}
      {decided.map(c => (
        <div className="fact-row" key={c.id} data-candidate-state={c.state}>
          <div>
            <strong>
              {kind(c)} · {describe(c)}
            </strong>
            <p>
              {status(c)} · {text.sourceMessage(c.source_no)}
            </p>
          </div>
          <div className="record-actions">
            <a href={`${chatPath}/${c.conversation_id}`}>{text.viewConversation}</a>
            {c.state === 'confirmed' && (
              <div>
                {c.kind === 'event' && !c.expired && <button onClick={() => act(c, 'end')}>{text.endCandidate}</button>}
                <button onClick={() => act(c, 'withdraw')}>{text.withdrawCandidate}</button>
              </div>
            )}
          </div>
        </div>
      ))}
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
  const text = copy[language];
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
        <a href={`${chatPath}/${c.conversation_id}`}>{text.viewConversation}</a>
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
