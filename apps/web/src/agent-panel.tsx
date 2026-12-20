import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { api, localChat, RequestError } from './chat-api';
import { announceChange, type SpeechState } from './channels';
import { useUiLanguage } from './i18n';
import { agentVoices, type AgentProfile } from '@meetmomo/momo-contract';

const copy = {
  'zh-CN': {
    title: '智能体设置',
    close: '关闭设置',
    description: '仅对当前账号生效。保存后，所有会话的新回复都会使用这份资料。',
    syntheticDescription: '仅对当前测试账号生效。模拟聊天使用固定回复，朗读音色使用此设置。',
    name: '智能体名称',
    role: '角色介绍',
    rolePlaceholder: '默认是留意生活细节、愿意慢慢聊的 AI 伙伴',
    style: '说话风格',
    stylePlaceholder: '默认简短亲切，先倾听，需要时再给建议',
    voice: '朗读音色',
    voiceHint: '用于本机自动朗读。回复语气会根据对话内容自动变化。',
    voices: { Serena: 'Serena', Vivian: 'Vivian' },
    speechGroup: '回复朗读',
    speechLocal: '本机自动朗读新回复',
    speechSynthetic: '自动朗读新回复',
    speechHint: '仅在此设备生效。关闭后仍可手动朗读回复。',
    speechApplied: '更改后立即生效',
    speechOn: '已开启',
    speechOff: '已关闭',
    stale: '其他窗口更新了资料。请取消后重新打开设置。',
    errors: {
      invalidName: '名称请以文字或数字开头，可包含空格、点、短横线和下划线。',
      stale: '资料已更新，请刷新页面后重新编辑。',
      save: '未能保存。请检查连接和登录状态后重试。',
      speech: '未能更新朗读设置，请重试。'
    },
    reset: '恢复默认',
    cancel: '取消',
    saving: '保存中…',
    save: '保存设置'
  },
  en: {
    title: 'Agent settings',
    close: 'Close settings',
    description:
      'This applies to the current account. After saving, new replies in all conversations will use this profile.',
    syntheticDescription:
      'This applies to the current test account. Simulated chat uses fixed replies and the selected reading voice.',
    name: 'Agent name',
    role: 'Role description',
    rolePlaceholder: 'A thoughtful AI companion who notices life details and takes time to listen',
    style: 'Speaking style',
    stylePlaceholder: 'Brief and warm by default, listening first and offering advice when useful',
    voice: 'Reading voice',
    voiceHint: 'Used for local read-aloud. The speaking tone still follows the conversation.',
    voices: { Serena: 'Serena', Vivian: 'Vivian' },
    speechGroup: 'Reply read-aloud',
    speechLocal: 'Read new replies aloud on this device',
    speechSynthetic: 'Read new replies aloud',
    speechHint: 'Only applies on this device. You can still read replies manually when it is off.',
    speechApplied: 'Changes take effect immediately',
    speechOn: 'On',
    speechOff: 'Off',
    stale: 'Another window updated the profile. Cancel and reopen settings.',
    errors: {
      invalidName: 'The name must start with a letter or number and may include spaces, dots, hyphens and underscores.',
      stale: 'The profile was updated. Refresh the page and edit it again.',
      save: 'Could not save. Check the connection and sign-in status, then try again.',
      speech: 'Could not update read-aloud settings. Try again.'
    },
    reset: 'Restore defaults',
    cancel: 'Cancel',
    saving: 'Saving…',
    save: 'Save settings'
  }
} as const;
type ErrorCode = keyof (typeof copy)['zh-CN']['errors'];

// The profile the API returns, from the shared HTTP contract.
export type Agent = AgentProfile;

export function AgentPanel({
  agent,
  close,
  saved
}: {
  agent: Agent;
  speech: SpeechState;
  speechChanged: (enabled: boolean) => void;
  close: () => void;
  saved: (agent: Agent) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Agent>(() => ({ ...agent, voice: agent.voice ?? 'Serena' }));
  const [busy, setBusy] = useState(false);
  const [speechBusy, setSpeechBusy] = useState(false);
  const [error, setError] = useState<ErrorCode>();
  const stale = agent.version !== draft.version;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function changeSpeech(enabled: boolean) {
    if (busy || speechBusy || !speech.available) return;
    setSpeechBusy(true);
    setError(undefined);
    try {
      await api('/speech', 'PUT', { enabled });
      speechChanged(enabled);
      announceChange('speech');
    } catch {
      setError('speech');
    } finally {
      setSpeechBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || stale) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api<Agent>('/agent', 'PUT', draft);
      if (dialog.current) saved(result);
    } catch (e) {
      if (e instanceof RequestError && e.status === 400) setError('invalidName');
      else if (e instanceof RequestError && e.status === 409) setError('stale');
      else setError('save');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="agent-panel"
      ref={dialog}
      aria-labelledby="agent-title"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={save}>
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="32" />
          <h2 id="agent-title">{text.title}</h2>
          <button type="button" aria-label={text.close} disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p className="agent-intro">{localChat ? text.description : text.syntheticDescription}</p>
        <fieldset disabled={busy}>
          <label className="agent-field">
            {text.name}
            <input
              required
              maxLength={24}
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="agent-field">
            <span className="agent-label-row">
              {text.role}
              <small aria-hidden="true">{draft.description.length} / 300</small>
            </span>
            <textarea
              rows={3}
              placeholder={text.rolePlaceholder}
              maxLength={300}
              value={draft.description}
              onChange={e => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label className="agent-field">
            <span className="agent-label-row">
              {text.style}
              <small aria-hidden="true">{draft.style.length} / 120</small>
            </span>
            <textarea
              rows={2}
              placeholder={text.stylePlaceholder}
              maxLength={120}
              value={draft.style}
              onChange={e => setDraft({ ...draft, style: e.target.value })}
            />
          </label>
          {speech.available && (
            <div className="agent-speech-section">
              <span className="agent-section-title">{text.speechGroup}</span>
              <label className="agent-speech-toggle">
                <span className="agent-speech-copy">
                  <span>{speech.mode === 'local' ? text.speechLocal : text.speechSynthetic}</span>
                  <small>{text.speechHint}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={speech.mode === 'local' ? text.speechLocal : text.speechSynthetic}
                  checked={speech.enabled}
                  disabled={busy || speechBusy}
                  onChange={event => void changeSpeech(event.target.checked)}
                />
              </label>
              <span className="agent-speech-state" aria-live="polite">
                {speech.enabled ? text.speechOn : text.speechOff} · {text.speechApplied}
              </span>
            </div>
          )}
          <label className="agent-field">
            {text.voice}
            <select
              className="ui-select"
              value={draft.voice ?? 'Serena'}
              onChange={e => setDraft({ ...draft, voice: e.target.value as Agent['voice'] })}
            >
              {agentVoices.map(voice => (
                <option key={voice} value={voice}>
                  {text.voices[voice]}
                </option>
              ))}
            </select>
            <span className="agent-help">{text.voiceHint}</span>
          </label>
          {stale ? (
            <p className="agent-alert" role="alert">
              {text.stale}
            </p>
          ) : (
            error && (
              <p className="agent-alert" role="alert">
                {text.errors[error]}
              </p>
            )
          )}
          <div className="agent-actions">
            <button
              type="button"
              className="reset-agent"
              onClick={() => {
                setDraft({ name: 'Momo', description: '', style: '', voice: 'Serena', version: draft.version });
                setError(undefined);
              }}
            >
              <RotateCcw size={15} />
              {text.reset}
            </button>
            <button type="button" className="btn secondary" onClick={close}>
              {text.cancel}
            </button>
            <button className="btn primary" disabled={!draft.name.trim() || stale}>
              {busy ? text.saving : text.save}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
