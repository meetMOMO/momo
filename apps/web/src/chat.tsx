import { ChannelsPanel, announceChange, useSpeech, tabId } from './channels';
import { api, RequestError, localChat, chatApi, chatPath, accountChannel } from './chat-api';
import { MemoryPanel, Progress, type Receipt } from './memory-panel';
import { AgentPanel, type Agent } from './agent-panel';
import { ModelPicker, useLocalModel, type ModelSelection } from './model-picker';
import { LanguagePicker, uiText, useUiLanguage, type UiKey, type UiLanguage } from './i18n';
import { PhraseGuide } from './phrase-guide';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArrowUp,
  Brain,
  CircleStop,
  Lightbulb,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  Settings2,
  Trash2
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

function Transcript({
  id,
  refresh,
  audio,
  models,
  agent,
  edit,
  language,
  guide,
  setGuide
}: {
  id: string;
  refresh: () => void;
  audio: boolean;
  models: ModelSelection;
  agent?: Agent;
  edit: () => void;
  language: UiLanguage;
  guide: boolean;
  setGuide: (open: boolean) => void;
}) {
  const model = models.selected;
  const speech = useSpeech(audio);
  const submitted = useRef(new Set<string>());
  const path = `/conversations/${id}`;
  const [history, setHistory] = useState<History>();
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  // A phrase from the guide only fills the message box. Sending stays the user's decision.
  function fill(text: string) {
    setDraft(text);
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  }
  const [retry, setRetry] = useState<{ client_message_id: string; input: string }>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<UiKey>();
  const [offline, setOffline] = useState(false);
  const end = useRef<HTMLDivElement>(null);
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
      setDraft('');
      setRetry(undefined);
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
            replies.clear();
            cursor = 0;
            version = page.dataVersion;
            setHistory(undefined);
            setDraft('');
            setRetry(undefined);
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
          setHistory({ ...page, replies: [...replies.values()] });
          checkSubscription(page.revision);
          setOffline(false);
        } while (queued);
      } catch (e) {
        if (abort.signal.aborted) return;
        if (e instanceof RequestError && [401, 404, 410, 503].includes(e.status)) reset();
        else setOffline(true);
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
  }, [path, refresh]);
  useEffect(() => {
    if (!history) return;
    if (speech.playing && !history.replies.some(r => r.reply_id === speech.playing)) speech.stop();
    // Give the committed transcript a paint before requesting speech. Never read historical replies on reconnect.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        for (const r of history.replies)
          if (submitted.current.delete(r.client_message_id) && r.kind === 'normal' && audio)
            void speech.speak(r.reply_id);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [history, audio]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [history?.revision]);
  const canSend = !sending && !!draft.trim() && (!localChat || model?.state === 'ready');
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!canSend) return;
    const message = retry?.input === draft ? retry : { client_message_id: crypto.randomUUID(), input: draft };
    const body = model?.provider === 'openai' ? { ...message, externalModel: model.model } : message;
    submitted.current.add(message.client_message_id);
    setSending(true);
    setError(undefined);
    try {
      await api(`${path}/turns`, 'POST', body, controller.current?.signal);
      setDraft('');
      setRetry(undefined);
      load.current();
    } catch (e) {
      if (e instanceof RequestError && [401, 404, 410, 503].includes(e.status)) {
        refresh();
        return;
      }
      if (localChat && e instanceof RequestError && e.status === 409) {
        submitted.current.delete(message.client_message_id);
        setRetry(undefined);
        setError('modelConflict');
        models.recheck();
        return;
      }
      setRetry(message);
      setError('submitUnknown');
    } finally {
      setSending(false);
    }
  }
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
        <div className="messages" role="log" aria-live="polite">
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
                {!guide && (
                  <button type="button" className="guide-link" onClick={() => setGuide(true)}>
                    <Lightbulb size={16} />
                    {uiText(language, 'guideHint')}
                  </button>
                )}
              </div>
            )
          )}
          {history?.replies.map(item => (
            <article key={item.reply_id} data-reply-id={item.reply_id} data-reply-kind={item.kind}>
              <p className="mine">{item.input}</p>
              <p>{item.reply}</p>
              {audio && item.kind === 'normal' && (
                <button
                  onClick={() => (speech.playing === item.reply_id ? speech.stop() : void speech.speak(item.reply_id))}
                >
                  {speech.playing === item.reply_id ? uiText(language, 'stopReading') : uiText(language, 'readReply')}
                </button>
              )}
            </article>
          ))}
          {history?.pending.map(item => (
            <article key={item.client_message_id}>
              <p className="mine">{item.input}</p>
              {!localChat && item.state === 'paused' && (
                <button onClick={() => resume(item.client_message_id)}>{uiText(language, 'retryGenerate')}</button>
              )}
              <button onClick={() => cancel(item.client_message_id)}>
                <CircleStop size={16} />
                {localChat
                  ? item.state === 'paused'
                    ? uiText(language, 'paused')
                    : uiText(language, 'processing')
                  : item.state === 'paused'
                    ? uiText(language, 'paidPaused')
                    : uiText(language, 'handling')}{' '}
                · {uiText(language, 'stop')}
              </button>
            </article>
          ))}
          <div ref={end} />
        </div>
        {error && <p role="alert">{uiText(language, error)}</p>}
        {speech.failure && <p role="status">{speech.failure}</p>}
        <form className="composer" onSubmit={send}>
          <textarea
            ref={input}
            aria-label={uiText(language, 'message')}
            placeholder={
              localChat
                ? uiText(language, 'localPlaceholder', { name: agent?.name ?? 'Momo' })
                : uiText(language, 'syntheticPlaceholder')
            }
            value={draft}
            maxLength={2000}
            rows={2}
            disabled={sending}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button className="btn primary" aria-label={uiText(language, 'send')} disabled={!canSend}>
            <ArrowUp size={20} />
          </button>
        </form>
      </div>
      {guide && <PhraseGuide pick={fill} close={() => setGuide(false)} />}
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
  const [manage, setManage] = useState(false);
  const [editing, setEditing] = useState(false);
  // Kept here, so the guide stays open across conversations and a visit to the memory page.
  const [guide, setGuide] = useState(false);
  const { thread } = useParams();
  const navigate = useNavigate();
  const refresh = useRef(() => {
    setAudio(false);
    setEditing(false);
    setAccount(undefined);
    bump(i => i + 1);
  }).current;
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
        if (!(e instanceof RequestError && e.status === 401)) setError('accountUnavailable');
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const bus = new BroadcastChannel(accountChannel);
    bus.onmessage = event => {
      if (event.data?.tab === tabId) return;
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
  async function create() {
    try {
      const { id } = await api<{ id: string }>('/conversations', 'POST');
      setManage(false);
      navigate(`${chatPath}/${id}`);
      refresh();
    } catch {
      setError('createConversationFailed');
    }
  }
  async function remove() {
    if (!current || !confirm(uiText(language, 'removeConfirm'))) return;
    try {
      await api(`/conversations/${current.id}`, 'DELETE');
      navigate(chatPath);
      refresh();
    } catch {
      setError('removeFailed');
    }
  }
  async function logout() {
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
          <aside>
            <LanguagePicker language={language} />
            <button className="btn primary" onClick={create}>
              <Plus size={18} />
              {uiText(language, 'newConversation')}
            </button>
            <nav aria-label={uiText(language, 'conversations')}>
              {account.conversations.map((item, i) => (
                <button
                  key={item.id}
                  aria-current={item.id === current?.id}
                  onClick={() => {
                    setManage(false);
                    navigate(`${chatPath}/${item.id}`);
                  }}
                >
                  <MessageCircle size={16} />
                  {uiText(language, 'conversation', { number: account.conversations.length - i })}
                </button>
              ))}
            </nav>
            {!localChat && <ChannelsPanel user={account.user} onAudio={setAudio} reset={refresh} />}
            {account.agent && (
              <button onClick={() => setEditing(true)}>
                <Settings2 size={16} />
                {uiText(language, 'agentSettings')}
              </button>
            )}
            {current && (
              <button
                aria-expanded={guide && !manage}
                onClick={() => {
                  // From the memory page it returns to the chat with the guide open.
                  setGuide(!guide || manage);
                  setManage(false);
                }}
              >
                <Lightbulb size={16} />
                {uiText(language, 'phraseGuide')}
              </button>
            )}
            <button onClick={() => setManage(!manage)}>
              <Brain size={16} />
              {manage ? uiText(language, 'backToChat') : uiText(language, 'memoryData')}
            </button>
            {current && (
              <button onClick={remove}>
                <Trash2 size={16} />
                {uiText(language, 'removeConversation')}
              </button>
            )}
            <button onClick={logout}>
              <LogOut size={16} />
              {uiText(language, 'logout', { user: account.user.replace(/^local:/, '') })}
            </button>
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
              key={`${account.user}/${current.id}`}
              id={current.id}
              refresh={refresh}
              audio={audio}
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
              <button className="btn primary" onClick={create}>
                {uiText(language, 'startChat')}
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
