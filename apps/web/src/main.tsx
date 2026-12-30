import './no-eval';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock3,
  Copy,
  FileJson,
  Globe,
  LoaderCircle,
  Moon,
  RefreshCw,
  Route as RouteIcon,
  Server,
  ShieldCheck,
  Sun
} from 'lucide-react';
import { checks, measure } from './checks';
import { uiText, useUiLanguage } from './i18n';
import './style.css';

const Chat = import.meta.env.DEV ? lazy(() => import('./chat')) : null;
// Only the development server has the chat. A production build (Pages) shows the site checks at every address, because
// a redirect to a chat route that does not exist there would leave the page blank.
const home = Chat ? <Navigate to="/local/68534f74-6b2a-40bd-a0d9-5c865f7d7a1d" replace /> : <Dashboard />;
const icons = { site: Globe, asset: FileJson, route: RouteIcon, headers: ShieldCheck, local: Server };
const client = new QueryClient();

function Header() {
  const language = useUiLanguage();
  const [dark, setDark] = useState(false);
  return (
    <header>
      <div className="shell flex items-center justify-between">
        <a className="brand flex items-center" href="/">
          <img src="/momo.svg" alt="" width="30" height="34" />
          Momo
        </a>
        <span className="environment">{language === 'en' ? 'Development' : '开发环境'}</span>
        {Chat && (
          <a href="/local" className="ml-4 text-sm font-medium text-blue-600">
            {uiText(language, 'chat')}
          </a>
        )}
        <a href="/review/labels.html" className="ml-4 text-sm font-medium text-blue-600">
          标注
        </a>
        <button
          className="theme btn btn-ghost btn-circle"
          aria-label={uiText(language, dark ? 'lightMode' : 'darkMode')}
          onClick={() => {
            document.documentElement.classList.toggle('dark', !dark);
            setDark(!dark);
          }}
        >
          {dark ? <Sun size={19} /> : <Moon size={19} />}
        </button>
      </div>
    </header>
  );
}

function ChatLoading() {
  const language = useUiLanguage();
  return <main className="shell">{uiText(language, 'connecting')}</main>;
}

function ReviewRedirect() {
  useEffect(() => {
    window.location.replace('/review/labels.html');
  }, []);
  return null;
}

function AppRoutes() {
  const location = useLocation();
  const isChatRoute =
    Chat &&
    (location.pathname === '/local' ||
      (location.pathname.startsWith('/local/') && location.pathname !== '/local/review') ||
      location.pathname === '/chat' ||
      location.pathname.startsWith('/chat/'));
  return (
    <>
      {!isChatRoute && <Header />}
      <Routes>
        <Route path="/" element={home} />
        <Route path="/local/review" element={<ReviewRedirect />} />
        <Route path="/local" element={home} />
        {Chat &&
          ['/chat', '/chat/:thread', '/local/:thread'].map(path => (
            <Route
              key={path}
              path={path}
              element={
                <Suspense fallback={<ChatLoading />}>
                  <Chat />
                </Suspense>
              }
            />
          ))}

        {Chat && (
          <Route
            path="/local/pet"
            element={
              <Suspense fallback={<ChatLoading />}>
                <Chat atPet />
              </Suspense>
            }
          />
        )}
        <Route path="/cloudflare/*" element={<Dashboard />} />
        <Route path="*" element={home} />
      </Routes>
    </>
  );
}

function Dashboard() {
  const { data, isFetching, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['site-checks'],
    queryFn: () => Promise.all(checks.map(measure)),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always'
  });
  const [copyState, setCopyState] = useState('复制报告');
  const passed = data?.filter(r => r.passed).length ?? 0;
  const success = passed === checks.length;
  const time = new Date(dataUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false });
  const status = isFetching ? '正在检测' : success ? '全部检测通过' : `${checks.length - passed} 项未通过`;

  async function copyReport() {
    if (!data) return;
    const lines = checks.map((check, i) => {
      const result = data[i]!;
      return `${check.name} · ${check.request} · ${result.passed ? '通过' : '失败'} · ${result.duration} ms · ${result.detail}`;
    });
    try {
      await navigator.clipboard.writeText([location.host, new Date(dataUpdatedAt).toISOString(), ...lines].join('\n'));
      setCopyState('已复制');
    } catch {
      setCopyState('复制失败');
    }
    setTimeout(() => setCopyState('复制报告'), 2200);
  }

  return (
    <main className="shell">
      <section className="hero-panel" aria-labelledby="heading">
        <div role="status" className={`summary ${isFetching ? 'busy' : success ? 'ok' : 'failed'}`}>
          <span />
          {status}
        </div>
        <h1 id="heading">Cloudflare Pages</h1>
        <div className="host flex items-center gap-2">
          <Globe size={16} />
          {location.host}
        </div>
        <div className="actions flex gap-3">
          <button className="btn primary" disabled={isFetching} onClick={() => void refetch()}>
            <RefreshCw className={isFetching ? 'animate-spin' : ''} size={16} />
            {isFetching ? '检测中' : '重新检测'}
          </button>
          <button className="btn secondary" disabled={isFetching} onClick={copyReport}>
            {copyState === '已复制' ? <Check size={16} /> : <Copy size={16} />}
            <span aria-live="polite">{copyState}</span>
          </button>
        </div>
      </section>
      <section className="results" aria-labelledby="details-title">
        <div className="result-heading flex items-center justify-between">
          <h2 id="details-title">
            检测详情{' '}
            <span className="badge">
              {isFetching ? '…' : passed} / {checks.length}
            </span>
          </h2>
          <span className="updated flex items-center gap-2">
            <Clock3 size={15} /> {isFetching ? '检测中' : `上次检测 ${time}`}
          </span>
        </div>
        {checks.map((check, index) => {
          const Icon = icons[check.id];
          const result = isFetching ? undefined : data?.[index];
          return (
            <details key={check.id}>
              <summary>
                <span className={`icon ${check.id}`}>
                  <Icon size={21} />
                </span>
                <span className="name">{check.name}</span>
                <code>{check.request}</code>
                <span className="duration">{result ? `${result.duration} ms` : '—'}</span>
                <span className={`outcome ${!result ? 'busy' : result.passed ? 'ok' : 'failed'}`}>
                  {!result ? (
                    <LoaderCircle size={16} className="animate-spin" />
                  ) : result.passed ? (
                    <CircleCheck size={16} />
                  ) : (
                    <CircleX size={16} />
                  )}
                  {result ? (result.passed ? '通过' : '失败') : '检测中'}
                </span>
                <ChevronDown className="chevron" size={17} />
              </summary>
              <p>{result?.detail ?? '等待检测结果'}</p>
            </details>
          );
        })}
      </section>
      <footer className="flex items-center justify-center gap-2">
        <ShieldCheck size={15} />
        {import.meta.env.DEV ? '站点检测仅使用合成数据' : '仅检测当前站点的静态资源与配置'}
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </QueryClientProvider>
);
