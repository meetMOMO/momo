import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { api, localChat, RequestError } from './chat-api';
import { forBuild, serverBuild, type Wording } from './server-build';
import { announceChange, type SpeechState } from './channels';
import { serviceNames, spaced, useUiLanguage } from './i18n';
import { Modal, notify, useAsk } from './overlays';
import { VoicePicker } from './voice-picker';
import { agentVoices, type AgentProfile, type OutsideVoice, type Voices } from '@meetmomo/momo-contract';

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
    clearColorTitle: '清除角色颜色？',
    clearColorConfirm: '清除并保存',
    clearFavoriteColor: '保存后会清除手动和对话记住的角色颜色，撤销旧导出链接。账号中的用户偏好和聊天记录会保留。',
    voice: '朗读音色',
    voiceHint: '音色保存后生效，语气随对话内容变化。',
    voices: { Serena: 'Serena', Vivian: 'Vivian' },
    speechLocal: '本机自动朗读新回复',
    speechSynthetic: '自动朗读新回复',
    speechHint: '在此设备上立即生效。关闭后仍可手动朗读。',
    changeVoice: '更换',
    changeVoiceLabel: '更换朗读音色',
    voicesLoading: '正在读取音色…',
    outsideHint: (service: string, host: string) =>
      `打开后，新回复的文字会发给${spaced(service)}（${host}）合成声音，里面可能提到你说过的事。之前的回复不会补读，关闭后马上停止。`,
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
    save: '保存设置',
    saved: '设置已保存。'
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
    clearColorTitle: 'Clear the role color?',
    clearColorConfirm: 'Clear and save',
    clearFavoriteColor:
      'Saving clears the manual and remembered role colors and revokes previous export links. Your own preferences and chat history will remain.',
    voice: 'Reading voice',
    voiceHint: 'Save to apply. Tone adapts to the conversation.',
    voices: { Serena: 'Serena', Vivian: 'Vivian' },
    speechLocal: 'Read new replies aloud on this device',
    speechSynthetic: 'Read new replies aloud',
    speechHint: 'Applies immediately on this device. Manual playback stays available.',
    changeVoice: 'Change',
    changeVoiceLabel: 'Change the reading voice',
    voicesLoading: 'Loading voices…',
    outsideHint: (service: string, host: string) =>
      `When this is on, the text of new replies goes to ${service} (${host}) to be turned into speech. It may mention things you told Momo. Earlier replies are not read, and turning it off stops right away.`,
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
    save: 'Save settings',
    saved: 'Settings saved.'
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

// What the outside services offer (MOMO-US-411). `failed` until it is asked again.
function useVoices(wanted: boolean) {
  const [list, setList] = useState<Voices>();
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    const guard = new AbortController();
    setFailed(false);
    api<Voices>('/voices', 'GET', undefined, guard.signal).then(setList, () => {
      if (!guard.signal.aborted) setFailed(true);
    });
    return () => guard.abort();
  }, [wanted, round]);
  function reload() {
    setList(undefined);
    setRound(round => round + 1);
  }
  return { list, failed, setList, reload };
}

export function AgentPanel({
  agent,
  speech,
  speechChanged,
  voiceChanged,
  close,
  saved
}: {
  agent: Agent;
  speech: SpeechState;
  speechChanged: (enabled: boolean) => void;
  // A voice of an outside service applies as soon as it is picked, without saving the rest of the form.
  voiceChanged: (agent: Agent) => void;
  close: () => void;
  saved: (agent: Agent) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const ask = useAsk();
  const shown = useRef(false);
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
  const outside =
    speech.mode === 'external' && speech.receiver
      ? { host: new URL(speech.receiver).host, service: serviceNames[language][speech.service ?? 'external'] }
      : undefined;
  const voices = useVoices(!!outside);
  const [picking, setPicking] = useState(false);
  const reader = voices.list?.groups.flatMap(group => group.voices).find(({ id }) => id === voices.list?.selected);
  // Named by its service as long as the list cannot be read.
  const readerName = reader?.name ?? voices.list?.selected.replace(/^[^/]*\//, '');
  const speechLabel = speech.mode === 'local' ? text.speechLocal : text.speechSynthetic;
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  async function changeSpeech(enabled: boolean) {
    if (busy || speechBusy || !speech.available) return;
    setSpeechBusy(true);
    try {
      await api('/speech', 'PUT', { enabled, ...(enabled && outside ? { receiver: speech.receiver } : {}) });
      speechChanged(enabled);
      announceChange('speech');
    } catch {
      notify.failed(text.errors.speech);
    } finally {
      setSpeechBusy(false);
    }
  }
  // Sent with what is saved, never with what is still being typed.
  async function changeVoice(voice: OutsideVoice, receiver: string) {
    const { name, description, style, version } = agent;
    const result = await api<Agent>('/agent', 'PUT', {
      name,
      description,
      style,
      version,
      voice,
      ...(speech.enabled ? { speechReceiver: receiver } : {})
    });
    if (!shown.current) return;
    setDraft(draft => ({ ...draft, voice: result.voice, version: result.version }));
    voices.setList(list => list && { ...list, selected: voice });
    voiceChanged(result);
    setPicking(false);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || stale) return;
    const clearingColor = draft.favoriteColor === null && (agent.favoriteColor || agent.rememberedFavoriteColor);
    if (
      clearingColor &&
      !(await ask({
        title: text.clearColorTitle,
        text: text.clearFavoriteColor,
        confirm: text.clearColorConfirm,
        cancel: text.cancel,
        danger: true
      }))
    )
      return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api<Agent>('/agent', 'PUT', draft);
      if (shown.current) saved(result);
      notify.done(text.saved);
    } catch (e) {
      if (e instanceof RequestError && e.status === 400) setError('invalidName');
      else if (e instanceof RequestError && e.status === 409) setError('stale');
      else setError('save');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Modal
        className="agent-panel"
        aria-labelledby="agent-title"
        aria-describedby="agent-intro"
        busy={busy}
        close={close}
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
                {outside ? (
                  <div className="agent-preference">
                    {text.voice}
                    <small id="agent-voice-hint">
                      {readerName
                        ? `${readerName} · ${outside.service}`
                        : voices.failed
                          ? outside.service
                          : text.voicesLoading}
                    </small>
                    <button
                      type="button"
                      className="btn secondary"
                      aria-label={text.changeVoiceLabel}
                      aria-describedby="agent-voice-hint"
                      disabled={stale}
                      onClick={() => setPicking(true)}
                    >
                      {text.changeVoice}
                    </button>
                  </div>
                ) : (
                  <label className="agent-preference">
                    {text.voice}
                    <small id="agent-voice-hint">{text.voiceHint}</small>
                    <select
                      className="ui-select"
                      aria-label={text.voice}
                      aria-describedby="agent-voice-hint"
                      value={draft.voice === 'Vivian' ? 'Vivian' : 'Serena'}
                      onChange={e => setDraft({ ...draft, voice: e.target.value as Agent['voice'] })}
                    >
                      {agentVoices.map(voice => (
                        <option key={voice} value={voice}>
                          {text.voices[voice]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {speech.available && (
                  <label className="agent-preference">
                    {speechLabel}
                    <small id="agent-speech-hint">
                      {outside ? text.outsideHint(outside.service, outside.host) : text.speechHint}
                    </small>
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
                    // A voice of an outside service has its own window and is not part of this form.
                    voice: outside ? draft.voice : 'Serena',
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
      </Modal>
      {picking && (
        <VoicePicker
          list={voices.list}
          failed={voices.failed}
          reload={voices.reload}
          reading={speech.enabled}
          choose={changeVoice}
          close={() => setPicking(false)}
        />
      )}
    </>
  );
}
