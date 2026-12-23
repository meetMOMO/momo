import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { api, localChat, RequestError } from './chat-api';
import { forBuild, serverBuild, type Wording } from './server-build';
import { announceChange, type SpeechState } from './channels';
import { useUiLanguage } from './i18n';
import { agentVoices, type AgentProfile } from '@meetmomo/momo-contract';

const table = {
  'zh-CN': {
    title: '智能体设置',
    close: '关闭设置',
    description: '保存后，设定将用于当前账号的所有新回复。',
    syntheticDescription: '测试回复固定，可为当前账号更换朗读音色。',
    name: '智能体名称',
    role: '角色介绍',
    rolePlaceholder: '留心日常、耐心倾听的 AI 伙伴',
    style: '说话风格',
    stylePlaceholder: '简短亲切，先倾听，按需给建议',
    favoriteColor: 'Momo 最喜欢的颜色（手动设置）',
    favoriteColorPlaceholder: '留空则由对话记忆决定',
    rememberedFavoriteColor: (color: string) => `对话记忆：${color}`,
    defaultFavoriteColor: '角色默认：蓝色',
    removeColor: '清除角色颜色',
    clearFavoriteColor:
      '保存后会清除手动和对话记住的角色颜色，撤销旧导出链接。账号中的用户偏好和聊天记录会保留。确认继续吗？',
    voice: '朗读音色',
    voiceHint: '音色保存后生效，语气随对话内容变化。',
    voices: { Serena: 'Serena', Vivian: 'Vivian' },
    speechLocal: '本机自动朗读新回复',
    speechSynthetic: '自动朗读新回复',
    speechHint: '在此设备上立即生效。关闭后仍可手动朗读。',
    outsideVoices: { Serena: '声音一', Vivian: '声音二' },
    outsideHint: (host: string) =>
      `打开后，新回复的文字会发给 MiniMax（${host}）合成声音，里面可能提到你说过的事。之前的回复不会补读，关闭后马上停止。`,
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
    description: 'Once saved, this profile applies to new replies in all chats on this account.',
    syntheticDescription: 'This test account uses fixed replies. You can change the reading voice.',
    name: 'Agent name',
    role: 'Role description',
    rolePlaceholder: 'An AI companion who notices the little things and takes time to listen',
    style: 'Speaking style',
    stylePlaceholder: 'Warm and concise. Offer advice when helpful.',
    favoriteColor: 'Momo’s favorite color (manual setting)',
    favoriteColorPlaceholder: 'Leave blank to use conversation memory',
    rememberedFavoriteColor: (color: string) => `Remembered in conversation: ${color}`,
    defaultFavoriteColor: 'Role default: blue',
    removeColor: 'Clear role color',
    clearFavoriteColor:
      'Saving clears the manual and remembered role colors and revokes previous export links. Your own preferences and chat history will remain. Continue?',
    voice: 'Reading voice',
    voiceHint: 'Save to apply. Tone adapts to the conversation.',
    voices: { Serena: 'Serena', Vivian: 'Vivian' },
    speechLocal: 'Read new replies aloud on this device',
    speechSynthetic: 'Read new replies aloud',
    speechHint: 'Applies immediately on this device. Manual playback stays available.',
    outsideVoices: { Serena: 'Voice 1', Vivian: 'Voice 2' },
    outsideHint: (host: string) =>
      `When this is on, the text of new replies goes to MiniMax (${host}) to be turned into speech. It may mention things you told Momo. Earlier replies are not read, and turning it off stops right away.`,
    stale: 'Another window updated the profile. Cancel and reopen settings.',
    errors: {
      invalidName: 'The name must start with a letter or number and may include spaces, dots, hyphens and underscores.',
      stale: 'The profile was updated. Refresh the page and edit it again.',
      save: 'Could not save. Check the connection and sign-in status, then try again.',
      speech: 'Could not update read-aloud settings. Try again.'
    },
    reset: 'Reset',
    cancel: 'Cancel',
    saving: 'Saving…',
    save: 'Save settings'
  }
} as const;
export const agentWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': { speechLocal: '自动朗读新回复', speechHint: '打开或关闭后马上生效。' },
    en: { speechLocal: 'Read new replies aloud', speechHint: 'Takes effect right away.' }
  }
};
const copy = forBuild(agentWording);
type ErrorCode = keyof (typeof table)['zh-CN']['errors'];

// The profile the API returns, from the shared HTTP contract.
export type Agent = AgentProfile;

export function AgentPanel({
  agent,
  speech,
  speechChanged,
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
  // Read-only memory and source fields never belong in a profile edit. Only an explicit
  // clear sends null, so changing the voice or display name leaves the role color intact.
  const [draft, setDraft] = useState<Agent>(() => ({
    name: agent.name,
    description: agent.description,
    style: agent.style,
    version: agent.version,
    voice: agent.voice ?? 'Serena',
    favoriteColor: agent.favoriteColor || undefined
  }));
  const [busy, setBusy] = useState(false);
  const [speechBusy, setSpeechBusy] = useState(false);
  const [error, setError] = useState<ErrorCode>();
  const stale = agent.version !== draft.version;
  const errorMessage = stale ? text.stale : error && text.errors[error];
  // An outside voice says where the text goes before anyone turns it on (MOMO-US-406).
  const outside = speech.mode === 'external' && speech.receiver ? new URL(speech.receiver).host : undefined;
  const voices = outside ? text.outsideVoices : text.voices;
  const speechLabel = speech.mode === 'local' ? text.speechLocal : text.speechSynthetic;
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
      await api('/speech', 'PUT', { enabled, ...(enabled && outside ? { receiver: speech.receiver } : {}) });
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
    const clearingColor = draft.favoriteColor === null && (agent.favoriteColor || agent.rememberedFavoriteColor);
    if (clearingColor && !window.confirm(text.clearFavoriteColor)) return;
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
      lang={language}
      ref={dialog}
      aria-labelledby="agent-title"
      aria-describedby="agent-intro"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={save}>
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="26" />
          <h2 id="agent-title">{text.title}</h2>
          <button type="button" aria-label={text.close} disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <fieldset className="agent-body" disabled={busy}>
          <p id="agent-intro">{localChat ? text.description : text.syntheticDescription}</p>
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
          <label className="agent-field">
            {text.favoriteColor}
            <input
              maxLength={32}
              placeholder={text.favoriteColorPlaceholder}
              value={draft.favoriteColor ?? ''}
              onChange={e => setDraft({ ...draft, favoriteColor: e.target.value || null })}
            />
            {draft.favoriteColor === undefined && agent.rememberedFavoriteColor ? (
              <small>{text.rememberedFavoriteColor(agent.rememberedFavoriteColor)}</small>
            ) : !draft.favoriteColor ? (
              <small>{text.defaultFavoriteColor}</small>
            ) : null}
          </label>
          {draft.favoriteColor === undefined && agent.rememberedFavoriteColor && (
            <button type="button" className="reset-agent" onClick={() => setDraft({ ...draft, favoriteColor: null })}>
              {text.removeColor}
            </button>
          )}
          {/* A server without a voice offers no reading voice to pick. */}
          {(!serverBuild || speech.available) && (
            <div className="agent-reading">
              <label className="agent-preference">
                {text.voice}
                <small id="agent-voice-hint">{text.voiceHint}</small>
                <select
                  className="ui-select"
                  aria-label={text.voice}
                  aria-describedby="agent-voice-hint"
                  value={draft.voice ?? 'Serena'}
                  onChange={e => setDraft({ ...draft, voice: e.target.value as Agent['voice'] })}
                >
                  {agentVoices.map(voice => (
                    <option key={voice} value={voice}>
                      {voices[voice]}
                    </option>
                  ))}
                </select>
              </label>
              {speech.available && (
                <label className="agent-preference">
                  {speechLabel}
                  <small id="agent-speech-hint">{outside ? text.outsideHint(outside) : text.speechHint}</small>
                  <input
                    type="checkbox"
                    aria-label={speechLabel}
                    aria-describedby="agent-speech-hint"
                    checked={speech.enabled}
                    disabled={speechBusy}
                    onChange={event => void changeSpeech(event.target.checked)}
                  />
                </label>
              )}
            </div>
          )}
        </fieldset>
        <fieldset className="agent-footer" disabled={busy}>
          {errorMessage && (
            <p className="agent-alert" role="alert">
              {errorMessage}
            </p>
          )}
          <div className="agent-actions">
            <button
              type="button"
              className="reset-agent"
              onClick={() => {
                setDraft({
                  name: 'Momo',
                  description: '',
                  style: '',
                  voice: 'Serena',
                  favoriteColor: null,
                  version: draft.version
                });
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
