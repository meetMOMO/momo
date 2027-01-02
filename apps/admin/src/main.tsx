import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { api, failure, queries, useLoad, useMe } from './api';
import { roles } from './copy';
import { Ask, Notices, Page } from './ui';
import type { Case, Me } from './types';
import { anyUnsent, loggedIn, useStepRefused } from './unsent';
import { Accounts, Invitations } from './pages/accounts';
import { Audit } from './pages/audit';
import { Cases } from './pages/cases';
import { Chats } from './pages/chats';
import { Complaints } from './pages/complaints';
import { Handbook } from './pages/handbook';
import { Deletions, FeedbackCounts, SettingsPage, UsagePage } from './pages/reports';
import { Providers } from './pages/providers';
import { StatusPage } from './pages/status';
import './style.css';

// `ended`: somebody was logged in on this page a moment ago.
function Login({ ended }: { ended: boolean }) {
  const client = useQueryClient();
  const undone = useStepRefused();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api('/login', { name: form.get('name'), password: form.get('password') });
      await client.refetchQueries({ queryKey: ['/me'] }, { throwOnError: true });
    } catch (reason) {
      setError(
        failure(reason, {
          0: '连不上后台，请稍后再试。',
          401: '账号或口令不对。',
          503: '连不上后台，请稍后再试。',
          busy: '现在登录的人太多，请稍后再试。'
        })
      );
    }
    setBusy(false);
  }
  return (
    <main className="login">
      <h1>Momo 后台</h1>
      {ended && (
        <p role="status">
          登录已经结束，请重新登录。登录满 12 小时，或者 2
          小时没有看后台页面，就会结束。口令改过，或者账号被停用，也会结束。
          {undone && <strong>刚才点的那一步没有做，登录以后要再点一次。</strong>}
          {anyUnsent() && '写到一半的答复还在，用原来的账号登录就能接着写。'}
        </p>
      )}
      <form onSubmit={submit}>
        <label>
          账号
          <input name="name" required maxLength={64} autoComplete="username" autoCapitalize="none" autoFocus />
        </label>
        <label>
          口令
          <input name="password" type="password" required maxLength={128} autoComplete="current-password" />
        </label>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? '正在登录…' : '登录'}
        </button>
      </form>
      <p className="intro">
        后台账号由服务器管理员用命令开通，这里不能注册，也不能用聊天账号登录。忘了口令怎么办，看
        <Link to="/handbook">值班手册</Link>。
      </p>
    </main>
  );
}

function OwnPassword({ close }: { close: () => void }) {
  return (
    <Ask
      title="改自己的口令"
      confirm="改口令"
      close={close}
      said="口令改好了。其他地方的登录已经结束，这里不用重新登录。"
      errors={{
        400: '新口令要 12 到 128 位，不能和现在的一样，也不能是账号名，或者 123456789012 这种太常见的。',
        403: '现在的口令不对。'
      }}
      run={form => api('/password', { current: form.get('current'), next: form.get('next') })}
    >
      <label>
        现在的口令
        <input name="current" type="password" required maxLength={128} autoComplete="current-password" />
      </label>
      <label>
        新口令
        <input name="next" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
        <small>至少 12 位</small>
      </label>
    </Ask>
  );
}

function Shell({ me }: { me: Me }) {
  const [changing, setChanging] = useState(false);
  useEffect(() => loggedIn(me.name), [me.name]);
  // Who sets up the services sees nobody's cases, contacts or chats (MOMO-US-511).
  const duty = me.role !== 'ops';
  const cases = useLoad<Case[]>('/cases', 15_000, duty);
  const open = cases.data?.filter(item => !item.closed) ?? [];
  const waiting = open.filter(item => !item.claimed_by).length;
  const admin = me.role === 'admin';
  const ops = me.role !== 'duty';
  const links: [string, string, boolean][] = [
    ['/cases', '危机个案', duty],
    ['/complaints', '投诉和申诉', duty],
    ['/status', '服务状态', true],
    ['/handbook', '值班手册', true],
    ['/providers', '区域和供应商', ops],
    ['/accounts', '账号', admin],
    ['/invitations', '邀请', admin],
    ['/chats', '查看聊天', admin && me.debug],
    ['/usage', '用量和费用', ops],
    ['/feedback', '回复反馈', admin],
    ['/deletions', '删除进度', admin],
    ['/settings', '当前设置', ops],
    ['/audit', '操作记录', admin]
  ];
  async function leave() {
    await api('/logout', {}).catch(() => undefined);
    // A fresh page keeps nothing of what was open.
    window.location.assign(import.meta.env.BASE_URL);
  }
  return (
    <div className="shell">
      <nav aria-label="后台">
        <strong>Momo 后台</strong>
        {links
          .filter(([, , shown]) => shown)
          .map(([to, name]) => (
            <NavLink key={to} to={to}>
              {name}
              {/* In red what nobody has taken. An old number would pass for a good one. */}
              {to === '/cases' && (cases.error || open.length > 0) && (
                <span>
                  {(cases.error || waiting > 0) && <span className="badge">{cases.error ? '?' : waiting}</span>}
                  {!cases.error && ` 共 ${open.length}`}
                </span>
              )}
            </NavLink>
          ))}
        <div className="who">
          <span>
            {me.name} · {roles[me.role]}
          </span>
          <span>调试开关：{me.debug ? '开' : '关'}</span>
          <button type="button" onClick={() => setChanging(true)}>
            改口令
          </button>
          <button type="button" onClick={() => void leave()}>
            退出
          </button>
        </div>
      </nav>
      <Routes>
        <Route path="/" element={<Navigate to={duty ? '/cases' : '/providers'} replace />} />
        {duty && (
          <>
            <Route path="/cases" element={<Cases from={cases} me={me} />} />
            <Route path="/complaints" element={<Complaints me={me} />} />
          </>
        )}
        <Route path="/status" element={<StatusPage me={me} />} />
        <Route path="/handbook" element={<Handbook />} />
        {ops && (
          <>
            <Route path="/providers" element={<Providers />} />
            <Route path="/usage" element={<UsagePage />} />
            <Route path="/settings" element={<SettingsPage me={me} />} />
          </>
        )}
        {admin && (
          <>
            <Route path="/accounts" element={<Accounts me={me} />} />
            <Route path="/invitations" element={<Invitations me={me} />} />
            {me.debug && <Route path="/chats" element={<Chats />} />}
            <Route path="/feedback" element={<FeedbackCounts />} />
            <Route path="/deletions" element={<Deletions />} />
            <Route path="/audit" element={<Audit />} />
          </>
        )}
        <Route
          path="*"
          element={
            <Page title="没有这一页">
              <p>地址不对，或者这个账号不能看。</p>
            </Page>
          }
        />
      </Routes>
      {changing && <OwnPassword close={() => setChanging(false)} />}
    </div>
  );
}

function App() {
  const me = useMe();
  const reading = useLocation().pathname === '/handbook';
  const [ended, setEnded] = useState(false);
  if (me.data && !ended) setEnded(true);
  // Another tab may log in as somebody else. They do not get to see what is open here, or what was being written.
  if (me.data) return <Shell key={me.data.name} me={me.data} />;
  // It also says what to do when the console does not answer or a password is forgotten. It came with the page, and
  // everybody may read it.
  if (reading) return <Handbook alone />;
  if (me.data === null) return <Login ended={ended} />;
  return (
    <main className="login">
      <h1>Momo 后台</h1>
      {me.error ? (
        <p className="alert" role="alert">
          连不上后台。
          <button type="button" className="link" onClick={() => void me.refetch()}>
            再试一次
          </button>{' '}
          <Link to="/handbook">看值班手册</Link>
        </p>
      ) : (
        <p role="status">正在连接…</p>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queries}>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
    <Notices />
  </QueryClientProvider>
);
