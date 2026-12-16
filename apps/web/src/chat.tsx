import { ChannelsPanel, announceChange, useSpeech, tabId } from './channels';
import { api, RequestError } from './chat-api';
import { MemoryPanel, Progress, type Receipt } from './memory-panel';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowUp, CircleStop, LogOut, MessageCircle, Plus, Trash2 } from 'lucide-react';
import './chat.css';

interface Reply {
  reply_id: string;
  client_message_id: string;
  input: string;
  reply: string;
  kind: string;
}
interface Pending {
  client_message_id: string;
  input: string;
  state: string;
}
interface History {
  replies: Reply[];
  pending: Pending[];
  cursor: number;
  dataVersion: number;
  revision: number;
  more: boolean;
}
interface Account {
  user: string;
  conversations: { id: string; created_at: string }[];
}
function Login({ refresh }: { refresh: () => void }) {
  const [error, setError] = useState('');
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await api('/login', 'POST', { user: data.get('user'), password: data.get('password') });
      announceChange();
      refresh();
    } catch {
      setError('未能登录，请核对测试账号、口令和本地服务。');
    }
  }
  return (
    <form className="login-panel" onSubmit={login}>
      <img src="/ember.svg" alt="" width="46" />
      <h1>与 Ember 聊聊</h1>
      <p>这是 AI 对话测试环境。请使用合成数据，避免输入个人信息。</p>
      <label>
        测试账号
        <select name="user">
          <option value="synthetic-a">synthetic-a</option>
          <option value="synthetic-b">synthetic-b</option>
        </select>
      </label>
      <label>
        测试口令
        <input type="password" name="password" required autoComplete="current-password" />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary">登录</button>
    </form>
  );
}

function Transcript({ id, refresh, audio }: { id: string; refresh: () => void; audio: boolean }) {
  const speech = useSpeech(audio);
  const submitted = useRef(new Set<string>());
  const path = `/conversations/${id}`;
  const [history, setHistory] = useState<History>();
  const [draft, setDraft] = useState('');
  const [retry, setRetry] = useState<{ client_message_id: string; input: string }>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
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
      const stream = new EventSource(`/api/chat${path}/events`);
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
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || sending) return;
    const body = retry?.input === draft ? retry : { client_message_id: crypto.randomUUID(), input: draft };
    submitted.current.add(body.client_message_id);
    setSending(true);
    setError('');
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
      setRetry(body);
      setError('暂未确认提交结果。重发同一条消息会沿用原编号。');
    } finally {
      setSending(false);
    }
  }
  async function resume(client: string) {
    try {
      await api(`${path}/turns/${client}/resume`, 'POST');
      setError('');
    } catch {
      setError('未能确认上次调用免费或仍可重试。请稍后核对，也可以停止这条消息。');
    }
    load.current();
  }
  async function cancel(client: string) {
    try {
      await api(`${path}/turns/${client}`, 'DELETE');
    } catch {
      setError('无法停止，请查看最新状态。');
    }
    load.current();
  }
  return (
    <div className="thread-body">
      <div className="thread-title">
        <img src="/ember.svg" width="25" alt="" />
        Ember <span>AI 助手 · 模拟服务</span>
      </div>
      {offline && <p role="status">连接中断，正在恢复…</p>}
      <div className="messages" role="log" aria-live="polite">
        {!history ? (
          <p>正在读取会话…</p>
        ) : (
          !history.replies.length &&
          !history.pending.length && (
            <div className="welcome">
              <MessageCircle size={36} />
              <h2>今天想聊点什么？</h2>
              <p>输入合成样本，测试跨窗口对话与恢复。</p>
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
                {speech.playing === item.reply_id ? '停止朗读' : '朗读回复'}
              </button>
            )}
          </article>
        ))}
        {history?.pending.map(item => (
          <article key={item.client_message_id}>
            <p className="mine">{item.input}</p>
            {item.state === 'paused' && (
              <button onClick={() => resume(item.client_message_id)}>核对后重新生成（可能收费）</button>
            )}
            <button onClick={() => cancel(item.client_message_id)}>
              <CircleStop size={16} />
              {item.state === 'paused' ? '费用待核对，已暂停' : '正在处理'} · 停止
            </button>
          </article>
        ))}
        <div ref={end} />
      </div>
      {error && <p role="alert">{error}</p>}
      {speech.failure && <p role="status">{speech.failure}</p>}
      <form className="composer" onSubmit={send}>
        <textarea
          aria-label="消息"
          placeholder="输入合成消息…"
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
        <button className="btn primary" aria-label="发送" disabled={sending || !draft.trim()}>
          <ArrowUp size={20} />
        </button>
      </form>
    </div>
  );
}

export default function Chat() {
  const [account, setAccount] = useState<Account | null>();
  const [revision, bump] = useState(0);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt>();
  const [audio, setAudio] = useState(false);
  const [manage, setManage] = useState(false);
  const { thread } = useParams();
  const navigate = useNavigate();
  const refresh = useRef(() => {
    setAudio(false);
    setAccount(undefined);
    bump(i => i + 1);
  }).current;
  useEffect(() => {
    const controller = new AbortController();
    api<Account>('/conversations', 'GET', undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setAccount(data);
        setError('');
      })
      .catch(e => {
        if (controller.signal.aborted) return;
        setAccount(null);
        if (!(e instanceof RequestError && e.status === 401)) setError('本地服务暂不可用。');
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const bus = new BroadcastChannel('ember-account');
    bus.onmessage = event => {
      if (event.data === tabId) return;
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
      navigate(`/chat/${id}`);
      refresh();
    } catch {
      setError('无法创建会话，请重新登录。');
    }
  }
  async function remove() {
    if (!current || !confirm('撤销本会话访问并移除消息？所有窗口都将无法再读取这段会话。')) return;
    try {
      await api(`/conversations/${current.id}`, 'DELETE');
      navigate('/chat');
      refresh();
    } catch {
      setError('会话移除失败，请重试。');
    }
  }
  async function logout() {
    try {
      await api('/logout', 'POST');
      announceChange();
      setReceipt(undefined);
      setManage(false);
      navigate('/chat');
      refresh();
    } catch {
      setError('退出失败，请检查连接。');
    }
  }
  return (
    <main className="shell chat-page">
      {receipt && <Progress receipt={receipt} close={() => setReceipt(undefined)} />}
      {error && <p role="alert">{error}</p>}
      {account === undefined ? (
        '正在连接…'
      ) : !account ? (
        <Login refresh={refresh} />
      ) : (
        <div className="chat-frame">
          <aside>
            <button className="btn primary" onClick={create}>
              <Plus size={18} />
              新建会话
            </button>
            <nav aria-label="会话列表">
              {account.conversations.map((item, i) => (
                <button
                  key={item.id}
                  aria-current={item.id === current?.id}
                  onClick={() => {
                    setManage(false);
                    navigate(`/chat/${item.id}`);
                  }}
                >
                  <MessageCircle size={16} />
                  会话 {account.conversations.length - i}
                </button>
              ))}
            </nav>
            <ChannelsPanel user={account.user} onAudio={setAudio} reset={refresh} />
            <button onClick={() => setManage(!manage)}>{manage ? '返回对话' : '记忆与数据'}</button>
            {current && (
              <button onClick={remove}>
                <Trash2 size={16} />
                移除本会话
              </button>
            )}
            <button onClick={logout}>
              <LogOut size={16} />
              退出 {account.user}
            </button>
          </aside>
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
            <Transcript key={`${account.user}/${current.id}`} id={current.id} refresh={refresh} audio={audio} />
          ) : (
            <div className="welcome">
              <img src="/ember.svg" alt="" width="52" />
              <h2>你好，我是 Ember</h2>
              <p>这是本地 AI 模拟环境，请勿输入真实个人信息。</p>
              <button className="btn primary" onClick={create}>
                开始聊天
              </button>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
