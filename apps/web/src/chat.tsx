import { VoiceInput, type StopVoice } from './voice-input';
import { ChannelsPanel, announceChange, useSpeech, tabId } from './channels';
import { api, RequestError, localChat, chatApi, chatPath, accountChannel } from './chat-api';
import { MemoryPanel, Progress, type Receipt } from './memory-panel';
import { AgentPanel, type Agent } from './agent-panel';
import { ModelPicker, useLocalModel, type ModelSelection } from './model-picker';
import { LanguagePicker, uiText, useUiLanguage, type UiKey, type UiLanguage } from './i18n';
import { PhraseGuide } from './phrase-guide';
import { MessageLog, PendingMessage, ReplyMessage } from './chat-messages';
import { messageForDraft, reconcileDraft, type Draft } from './chat-draft';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArrowUp,
  Brain,
  Lightbulb,
  LoaderCircle,
  LogOut,
  Menu,
  MessageCircle,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  X
} from 'lucide-react';
import './chat.css';
import type { Conversations as Account, History, Reply } from '@meetmomo/momo-contract';

function Login({ refresh, models, language }: { refresh: () => void; models: ModelSelection; language: UiLanguage }) {
  const [error, setError] = useState<UiKey>();
  const [register, setRegister] = useState(localChat);
  const [busy, setBusy] = useState(false);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await api('/login', 'POST', {
        user: data.get('user'),
        password: data.get('password'),
        ...(localChat ? { register, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {})
      });
      announceChange();
      refresh();
    } catch (e) {
      if (!localChat) setError('loginFailed');
      else if (e instanceof RequestError && e.status === 409) setError('accountUsed');
      else if (e instanceof RequestError && e.status === 400) setError('invalidAccount');
      else setError('serviceUnavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="login-panel" onSubmit={login}>
      <div className="login-heading">
        <img src="/momo.svg" alt="" width="40" />
        <LanguagePicker language={language} />
        {localChat && <ModelPicker models={models} language={language} />}
      </div>
      <div>
        <h1>{uiText(language, 'loginTitle')}</h1>
        <p>{localChat ? uiText(language, 'localIntro') : uiText(language, 'syntheticIntro')}</p>
      </div>
      {localChat ? (
        <label>
          {uiText(language, 'localAccount')}
          <input
            name="user"
            required
            autoComplete="username"
            pattern={'[a-zA-Z0-9_\\-]{1,32}'}
            maxLength={32}
            placeholder={uiText(language, 'accountPlaceholder')}
          />
        </label>
      ) : (
        <label>
          {uiText(language, 'testAccount')}
          <select name="user">
            <option value="synthetic-a">synthetic-a</option>
            <option value="synthetic-b">synthetic-b</option>
          </select>
        </label>
      )}
      <label>
        {localChat ? uiText(language, 'localPassword') : uiText(language, 'testPassword')}
        <input
          type="password"
          name="password"
          required
          minLength={localChat ? 8 : 1}
          maxLength={128}
          placeholder={localChat ? uiText(language, 'passwordPlaceholder') : undefined}
          autoComplete={register ? 'new-password' : 'current-password'}
        />
      </label>
      {error && <p role="alert">{uiText(language, error)}</p>}
      <button className="btn primary" disabled={busy}>
        {register ? uiText(language, 'createAccount') : uiText(language, 'login')}
      </button>
      {localChat ? (
        <button
          type="button"
          className="login-toggle"
          disabled={busy}
          onClick={() => {
            setRegister(!register);
            setError(undefined);
          }}
        >
          {register ? uiText(language, 'existingAccount') : uiText(language, 'firstUse')}
        </button>
      ) : (
        <a className="login-toggle" href="/local">
          {uiText(language, 'realModel')}
        </a>
      )}
    </form>
  );
}

const maxLength = 2000;

function Transcript({
  id,
  saved,
  saveDraft,
  refresh,
  audio,
  voiceEnabled,
  stopVoice,
  models,
  agent,
  edit,
  language,
  guide,
  setGuide
}: {
  id: string;
  saved?: Draft;
  saveDraft: (next?: Draft) => void;
  refresh: () => void;
  audio: boolean;
  voiceEnabled: boolean;
  stopVoice: RefObject<StopVoice>;
  models: ModelSelection;
  agent?: Agent;
  edit: () => void;
  language: UiLanguage;
  guide: boolean;
  setGuide: (open: boolean) => void;
}) {
  const model = models.selected;
  const speech = useSpeech(audio);
  const submitted = useRef(new Map<string, number>());
  const recordings = useRef(new Map<string, string>());
  const [, refreshRecordings] = useState(0);
  const [unknownVoice, setUnknownVoice] = useState<string>();
  useEffect(
    () => () => {
      for (const url of recordings.current.values()) URL.revokeObjectURL(url);
      recordings.current.clear();
    },
    []
  );
  useLayoutEffect(() => {
    if (!audio) submitted.current.clear();
  }, [audio]);
  const path = `/conversations/${id}`;
  const [history, setHistory] = useState<History>();
  // Check the conversation's data version before restoring a draft from a previous visit.
  const restoring = saved?.dataVersion !== undefined && saved.dataVersion !== history?.dataVersion;
  const draft = restoring ? '' : (saved?.text ?? '');
  const replaced = restoring ? undefined : saved?.replaced;
  const input = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<UiKey>();
  function changeDraft(text: string, replaced?: string) {
    saveDraft(text ? { text, dataVersion: history?.dataVersion, retry: saved?.retry, replaced } : undefined);
    setError(undefined);
  }
  // A phrase from the guide only fills the message box. Sending stays the user's decision.
  function fill(text: string, restore = false) {
    if (sending || restoring) return;
    changeDraft(text, restore ? undefined : (saved?.replaced ?? draft));
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  }
  const [offline, setOffline] = useState(false);
  const load = useRef<() => void>(() => {});
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    let events: EventSource;
    let notificationCheck: { revision: number; timer: number } | undefined;
    let notified = -1;
    let version: number | undefined;
    let cursor = 0,
      reading = false,
      queued = false;
    const replies = new Map<string, Reply>();
    function subscribe() {
      const stream = new EventSource(`${chatApi}${path}/events`);
      events = stream;
      notified = -1;
      stream.addEventListener('change', event => {
        if (stream !== events || abort.signal.aborted) return;
        try {
          const revision = JSON.parse((event as MessageEvent<string>).data).revision;
          if (Number.isSafeInteger(revision)) {
            notified = revision;
            if (notificationCheck && notified >= notificationCheck.revision) {
              clearTimeout(notificationCheck.timer);
              notificationCheck = undefined;
            }
          }
        } catch {
          // A damaged notification cannot replace the authenticated history read.
        }
        void read();
      });
      stream.addEventListener('unavailable', () => {
        if (stream === events) reset();
      });
      stream.onerror = () => {
        if (stream !== events || abort.signal.aborted) return;
        stopVoice.current('offline');
        setOffline(true);
        void read();
      };
    }
    function checkSubscription(revision: number) {
      // A proxy can keep a dead upstream stream open. Allow several 400 ms notification
      // cycles to catch up with a known HTTP revision before replacing that stream.
      const caughtUp = () => notified >= revision && events.readyState !== EventSource.CLOSED;
      if (notificationCheck !== undefined || caughtUp()) return;
      const timer = window.setTimeout(() => {
        notificationCheck = undefined;
        if (abort.signal.aborted || caughtUp()) return;
        events.close();
        subscribe();
      }, 1500);
      notificationCheck = { revision, timer };
    }
    function reset() {
      if (abort.signal.aborted) return;
      clearTimeout(notificationCheck?.timer);
      events.close();
      abort.abort();
      setHistory(undefined);
      refresh();
    }
    async function read() {
      if (abort.signal.aborted) return;
      if (reading) {
        queued = true;
        return;
      }
      reading = true;
      try {
        do {
          queued = false;
          const page = await api<History>(`${path}/turns?after=${cursor}`, 'GET', undefined, abort.signal);
          if (abort.signal.aborted) return;
          if (version !== undefined && version !== page.dataVersion) {
            // Drop buffered audio as soon as the old transcript becomes invalid, even if reloading stalls.
            speech.stop();
            replies.clear();
            cursor = 0;
            version = page.dataVersion;
            setHistory(undefined);
            setError(undefined);
            stopVoice.current();
            setUnknownVoice(undefined);
            submitted.current.clear();
            queued = true;
            continue;
          }
          version = page.dataVersion;
          for (const reply of page.replies) replies.set(reply.reply_id, reply);
          cursor = page.cursor;
          if (page.more) {
            queued = true;
            continue;
          }
          const next = { ...page, replies: [...replies.values()] };
          setUnknownVoice(id =>
            id && [...next.pending, ...next.replies].some(t => t.client_message_id === id) ? undefined : id
          );
          setHistory(next);
          checkSubscription(page.revision);
          setOffline(false);
        } while (queued);
      } catch (e) {
        if (abort.signal.aborted) return;
        if (e instanceof RequestError && [401, 404, 410, 503].includes(e.status)) reset();
        else {
          stopVoice.current('offline');
          setOffline(true);
        }
      } finally {
        reading = false;
      }
    }
    load.current = read;
    subscribe();
    // Lost notifications must not strand a committed turn.
    const timer = setInterval(read, 4000);
    window.addEventListener('focus', read);
    void read();
    return () => {
      clearInterval(timer);
      clearTimeout(notificationCheck?.timer);
      window.removeEventListener('focus', read);
      events.close();
      abort.abort();
    };
  }, [path, refresh, stopVoice]);
  useEffect(() => {
    if (!history) return;
    if (speech.playing && !history.replies.some(r => r.reply_id === speech.playing)) speech.stop();
    // Give the committed transcript a paint before requesting speech. Never read historical replies on reconnect.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        for (const r of history.replies) {
          const sentAt = submitted.current.get(r.client_message_id);
          if (submitted.current.delete(r.client_message_id) && r.kind === 'normal' && audio)
            void speech.speak(r.reply_id, sentAt);
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [history, audio]);
  useLayoutEffect(() => {
    if (!history || !saved || (sending && !restoring)) return;
    const next = reconcileDraft(saved, history);
    if (next !== saved) saveDraft(next);
  }, [history, saved, sending, restoring, saveDraft]);
  const canSend = !sending && !!draft.trim() && (!localChat || model?.state === 'ready');
  function postTurn(message: ReturnType<typeof messageForDraft>, signal?: AbortSignal) {
    const body = model?.provider === 'openai' ? { ...message, externalModel: model.model } : message;
    if (audio) submitted.current.set(message.client_message_id, Date.now());
    return api(`${path}/turns`, 'POST', body, signal);
  }
  function rememberRecording(client: string, recording: Blob) {
    const previous = recordings.current.get(client);
    if (previous) URL.revokeObjectURL(previous);
    recordings.current.set(client, URL.createObjectURL(recording));
    refreshRecordings(value => value + 1);
  }
  function forgetRecording(client: string) {
    const url = recordings.current.get(client);
    if (!url) return;
    URL.revokeObjectURL(url);
    recordings.current.delete(client);
    refreshRecordings(value => value + 1);
  }
  async function submitVoice(text: string, recording: Blob, recordingSignal: AbortSignal) {
    // A dispatched turn survives mute and hangup. Never turn a lost acknowledgement into a draft or a retry.
    const message = messageForDraft({ text });
    rememberRecording(message.client_message_id, recording);
    const signal = controller.current?.signal;
    try {
      const timeout = AbortSignal.timeout(30000);
      const requestSignal = signal
        ? AbortSignal.any([timeout, signal, recordingSignal])
        : AbortSignal.any([timeout, recordingSignal]);
      await postTurn(message, requestSignal);
    } catch (error) {
      forgetRecording(message.client_message_id);
      if (!signal?.aborted) {
        if (error instanceof RequestError && error.status === 409) {
          submitted.current.delete(message.client_message_id);
          // A late rejection still needs a notice, but refreshing an old receiver would
          // unmount a new microphone session that may already be using another model.
          if (recordingSignal.aborted) setError('priorVoiceRejected');
          else {
            setError('modelConflict');
            models.recheck();
          }
        } else setUnknownVoice(message.client_message_id);
      }
      throw error;
    } finally {
      if (!signal?.aborted) load.current();
    }
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!canSend || !saved) return;
    const message = messageForDraft(saved);
    stopVoice.current();
    input.current?.focus({ preventScroll: true });
    saveDraft({ ...saved, retry: message });
    setSending(true);
    setError(undefined);
    const signal = controller.current?.signal;
    try {
      await postTurn(message, signal);
      if (signal?.aborted) return;
      saveDraft();
      load.current();
    } catch (e) {
      if (signal?.aborted) return;
      if (e instanceof RequestError && [401, 404, 410, 503].includes(e.status)) {
        refresh();
        return;
      }
      if (localChat && e instanceof RequestError && e.status === 409) {
        submitted.current.delete(message.client_message_id);
        saveDraft({ ...saved, retry: undefined });
        setError('modelConflict');
        models.recheck();
        return;
      }
      load.current();
    } finally {
      setSending(false);
    }
  }
  const alert = error ?? (!sending && saved?.retry?.input === draft ? 'submitUnknown' : undefined);
  async function resume(client: string) {
    try {
      await api(`${path}/turns/${client}/resume`, 'POST');
      setError(undefined);
    } catch {
      setError('retryUnknown');
    }
    load.current();
  }
  async function cancel(client: string) {
    try {
      await api(`${path}/turns/${client}`, 'DELETE');
      setError(undefined);
    } catch {
      setError('stopFailed');
    }
    load.current();
  }
  return (
    <>
      <div className="thread-body">
        <div className="thread-title">
          <img src="/momo.svg" width="25" alt="" />
          {agent ? (
            <button
              className="agent-name"
              onClick={edit}
              aria-label={uiText(language, 'editAgent', { name: agent.name })}
            >
              <b>{agent.name}</b>
              <Pencil size={14} />
            </button>
          ) : (
            'Momo'
          )}
          {localChat ? (
            <ModelPicker models={models} language={language} />
          ) : (
            <span>{uiText(language, 'simulated')}</span>
          )}
        </div>
        {offline && <p role="status">{uiText(language, 'recovering')}</p>}
        <MessageLog history={history} sending={sending} language={language}>
          {!history ? (
            <p>{uiText(language, 'reading')}</p>
          ) : (
            !history.replies.length &&
            !history.pending.length && (
              <div className="welcome">
                <MessageCircle size={36} />
                <h2>{uiText(language, 'emptyTitle')}</h2>
                <p>
                  {uiText(
                    language,
                    !localChat ? 'syntheticEmpty' : model?.provider === 'ollama' ? 'localEmpty' : 'assistant'
                  )}
                </p>
              </div>
            )
          )}
          {history?.replies.map(item => (
            <ReplyMessage
              key={item.reply_id}
              item={item}
              language={language}
              recordingUrl={recordings.current.get(item.client_message_id)}
              playing={speech.playing === item.reply_id}
              read={
                audio && item.kind === 'normal' && (!localChat || speech.playing === item.reply_id)
                  ? () => (speech.playing === item.reply_id ? speech.stop() : void speech.speak(item.reply_id))
                  : undefined
              }
            />
          ))}
          {history?.pending.map(item => (
            <PendingMessage
              key={item.client_message_id}
              item={item}
              local={localChat}
              language={language}
              resume={resume}
              cancel={cancel}
            />
          ))}
        </MessageLog>
        {alert && <p role="alert">{uiText(language, alert)}</p>}
        {unknownVoice && <p role="alert">{uiText(language, 'voiceUnknown')}</p>}
        {speech.failure && <p role="alert">{speech.failure}</p>}
        <form className="composer" onSubmit={send}>
          <textarea
            ref={input}
            aria-label={uiText(language, 'message')}
            aria-describedby="composer-hint"
            placeholder={
              localChat
                ? uiText(language, 'localPlaceholder', { name: agent?.name ?? 'Momo' })
                : uiText(language, 'syntheticPlaceholder')
            }
            value={draft}
            maxLength={maxLength}
            rows={1}
            readOnly={sending || restoring}
            onChange={e => changeDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                e.preventDefault();
                if (!e.repeat) e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="composer-tools">
            {voiceEnabled && history && !restoring && !sending && model?.state === 'ready' && (
              <VoiceInput
                key={`${model.provider}/${model.model}/${history.dataVersion}`}
                language={language}
                cancel={stopVoice}
                submit={submitVoice}
              />
            )}
            <button type="button" className="guide-toggle" aria-expanded={guide} onClick={() => setGuide(!guide)}>
              <Lightbulb size={16} />
              {uiText(language, 'phraseGuide')}
            </button>
            {replaced && !sending && (
              <button type="button" className="restore-draft" onClick={() => fill(replaced, true)}>
                {uiText(language, 'restoreDraft')}
              </button>
            )}
            <span id="composer-hint" className="composer-hint">
              {sending ? (
                <span role="status">{uiText(language, 'sending')}</span>
              ) : draft.length >= maxLength - 200 ? (
                <span className="character-count" data-full={draft.length === maxLength}>
                  {draft.length} / {maxLength}
                </span>
              ) : (
                <span className="keyboard-hint">{uiText(language, 'sendHint')}</span>
              )}
            </span>
            <button type="submit" className="btn primary" aria-label={uiText(language, 'send')} disabled={!canSend}>
              {sending ? <LoaderCircle size={19} className="chat-spinner" /> : <ArrowUp size={20} />}
            </button>
          </div>
        </form>
      </div>
      {guide && <PhraseGuide pick={fill} close={() => setGuide(false)} disabled={sending || restoring} />}
    </>
  );
}

export default function Chat() {
  const language = useUiLanguage();
  const models = useLocalModel();
  const [account, setAccount] = useState<Account | null>();
  const [revision, bump] = useState(0);
  const [error, setError] = useState<UiKey>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [audio, setAudio] = useState(false);
  const [speechRevision, refreshSpeech] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const stopVoice = useRef<StopVoice>(() => {});
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // Keep unsent text in this tab only. Account changes and data deletion clear it.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // Kept here, so the guide stays open across conversations and a visit to the memory page.
  const [guide, setGuide] = useState(false);
  const { thread } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    const previous = document.title;
    document.title = `${uiText(language, 'chat')} · Momo`;
    return () => {
      document.title = previous;
    };
  }, [language]);
  const reloadAccount = useRef(() => {
    stopVoice.current();
    setVoiceEnabled(false);
    setAudio(false);
    setEditing(false);
    setMenuOpen(false);
    setAccount(undefined);
    bump(i => i + 1);
  }).current;
  const refresh = useRef(() => {
    setDrafts({});
    reloadAccount();
  }).current;
  useEffect(() => {
    if (!menuOpen) return;
    function closeOutside(event: Event) {
      if (!sidebar.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      toggle.current?.focus();
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);
  useEffect(() => {
    const controller = new AbortController();
    api<Account>('/conversations', 'GET', undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setAccount(data);
        setError(undefined);
      })
      .catch(e => {
        if (controller.signal.aborted) return;
        setAccount(null);
        setDrafts({});
        if (!(e instanceof RequestError && e.status === 401)) setError('accountUnavailable');
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const bus = new BroadcastChannel(accountChannel);
    bus.onmessage = event => {
      if (event.data?.tab === tabId) return;
      if (event.data?.type === 'speech') {
        // Stop first, then read the current consent. Drafts and microphone sessions are independent.
        setAudio(false);
        refreshSpeech(version => version + 1);
        return;
      }
      if (event.data?.type === 'agent') {
        // Reload metadata without unmounting an open thread or discarding its draft.
        bump(i => i + 1);
        return;
      }
      setManage(false);
      setReceipt(undefined);
      refresh();
    };
    return () => bus.close();
  }, [refresh]);
  const current = thread ? account?.conversations.find(c => c.id === thread) : account?.conversations[0];
  const draftKey = `${account?.user}/${current?.id}`;
  function saveDraft(next?: Draft) {
    setDrafts(previous => {
      const updated = { ...previous };
      if (next) updated[draftKey] = next;
      else delete updated[draftKey];
      return updated;
    });
  }
  async function create() {
    if (creating) return;
    stopVoice.current();
    setCreating(true);
    setMenuOpen(false);
    try {
      const { id } = await api<{ id: string }>('/conversations', 'POST');
      setManage(false);
      navigate(`${chatPath}/${id}`);
      reloadAccount();
    } catch {
      setError('createConversationFailed');
    } finally {
      setCreating(false);
    }
  }
  async function remove() {
    if (!current || !confirm(uiText(language, 'removeConfirm'))) return;
    stopVoice.current();
    setMenuOpen(false);
    try {
      await api(`/conversations/${current.id}`, 'DELETE');
      saveDraft();
      navigate(chatPath);
      reloadAccount();
    } catch {
      setError('removeFailed');
    }
  }
  async function logout() {
    stopVoice.current();
    try {
      await api('/logout', 'POST');
      announceChange();
      setReceipt(undefined);
      setManage(false);
      navigate(chatPath);
      refresh();
    } catch {
      setError('logoutFailed');
    }
  }
  return (
    <main className="shell chat-page">
      {receipt && <Progress receipt={receipt} close={() => setReceipt(undefined)} />}
      {error && <p role="alert">{uiText(language, error)}</p>}
      {account === undefined ? (
        uiText(language, 'connecting')
      ) : !account ? (
        <Login refresh={refresh} models={models} language={language} />
      ) : (
        <div className="chat-frame" data-guide={guide && !manage && current ? 'open' : undefined}>
          <aside ref={sidebar} data-open={menuOpen || undefined}>
            <LanguagePicker language={language} />
            <button
              className="btn primary new-thread"
              onClick={create}
              disabled={creating}
              aria-label={uiText(language, 'newConversation')}
              title={uiText(language, 'newConversation')}
            >
              {creating ? <LoaderCircle size={18} className="chat-spinner" /> : <Plus size={18} />}
              <span>{uiText(language, 'newConversation')}</span>
            </button>
            <button
              className="menu-toggle"
              ref={toggle}
              aria-expanded={menuOpen}
              aria-controls="chat-menu"
              aria-label={uiText(language, 'chatMenu')}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
              <span>
                {current && !manage
                  ? uiText(language, 'shortConversation', {
                      number: account.conversations.length - account.conversations.indexOf(current)
                    })
                  : uiText(language, 'chatMenu')}
              </span>
            </button>
            <div className="chat-menu" id="chat-menu">
              <nav aria-label={uiText(language, 'conversations')}>
                {account.conversations.map((item, i) => (
                  <button
                    key={item.id}
                    aria-current={item.id === current?.id}
                    onClick={() => {
                      setMenuOpen(false);
                      setManage(false);
                      stopVoice.current();
                      navigate(`${chatPath}/${item.id}`);
                    }}
                  >
                    <MessageCircle size={16} />
                    {uiText(language, 'conversation', { number: account.conversations.length - i })}
                    {item.id !== current?.id && drafts[`${account.user}/${item.id}`] && (
                      <small>{uiText(language, 'draft')}</small>
                    )}
                  </button>
                ))}
              </nav>
              {(!localChat || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) && (
                <ChannelsPanel
                  key={speechRevision}
                  user={account.user}
                  onAudio={setAudio}
                  onInput={setVoiceEnabled}
                  reset={refresh}
                />
              )}
              {account.agent && (
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setEditing(true);
                  }}
                >
                  <Settings2 size={16} />
                  {uiText(language, 'agentSettings')}
                </button>
              )}
              <button
                onClick={() => {
                  setMenuOpen(false);
                  setManage(!manage);
                }}
              >
                <Brain size={16} />
                {manage ? uiText(language, 'backToChat') : uiText(language, 'memoryData')}
              </button>
              {current && (
                <button onClick={remove}>
                  <Trash2 size={16} />
                  {uiText(language, 'removeConversation')}
                </button>
              )}
              <button className="logout" onClick={logout}>
                <LogOut size={16} />
                <span>{uiText(language, 'logout', { user: account.user.replace(/^local:/, '') })}</span>
              </button>
            </div>
          </aside>
          {editing && account.agent && (
            <AgentPanel
              key={account.user}
              agent={account.agent}
              close={() => setEditing(false)}
              saved={agent => {
                setAccount({ ...account, agent });
                setEditing(false);
                announceChange('agent');
              }}
            />
          )}
          {manage ? (
            <MemoryPanel
              key={account.user}
              user={account.user}
              deleted={receipt => {
                announceChange();
                setReceipt(receipt);
                setManage(false);
                refresh();
              }}
            />
          ) : current ? (
            <Transcript
              key={draftKey}
              id={current.id}
              saved={drafts[draftKey]}
              saveDraft={saveDraft}
              refresh={refresh}
              audio={audio}
              voiceEnabled={voiceEnabled}
              stopVoice={stopVoice}
              models={models}
              agent={account.agent}
              edit={() => setEditing(true)}
              language={language}
              guide={guide}
              setGuide={setGuide}
            />
          ) : (
            <div className="welcome">
              <img src="/momo.svg" alt="" width="52" />
              <h2>{uiText(language, 'welcome', { name: account.agent?.name ?? 'Momo' })}</h2>
              {localChat ? (
                <>
                  <ModelPicker models={models} language={language} />
                  <p>{uiText(language, 'assistant')}</p>
                </>
              ) : (
                <p>{uiText(language, 'syntheticAssistant')}</p>
              )}
              <button className="btn primary" onClick={create} disabled={creating}>
                {uiText(language, 'startChat')}
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
