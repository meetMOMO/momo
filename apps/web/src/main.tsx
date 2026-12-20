import { lazy, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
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
        <span className="environment">{uiText(language, 'development')}</span>
        {Chat && (
          <a href="/local" className="ml-4 text-sm font-medium text-blue-600">
            {uiText(language, 'chat')}
          </a>
        )}
        <a href="/local/review" className="ml-4 text-sm font-medium text-blue-600">
          独立标注
        </a>
        <a
          className="external ml-auto flex items-center gap-2"
          href="https://www.cloudflare.com/"
          target="_blank"
          rel="noreferrer"
        >
          <svg width="28" height="20" viewBox="0 0 38 22" aria-hidden="true">
            <path
              fill="#fa7618"
              d="M1 20a6 6 0 0 1 6-7.4A4.3 4.3 0 0 1 12 7a10.3 10.3 0 0 1 19 3L28 17l-14 1 13 .6-.6 1.4Z"
            />
            <path fill="#ffad33" d="M32 10a8 8 0 0 1 5 10h-9l.5-1.5 6-.5-5-.8Z" />
          </svg>
          Cloudflare <ArrowUpRight size={16} />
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

function ReviewPage() {
  return (
    <main className="shell review-launcher" aria-labelledby="review-heading">
      <section className="hero-panel">
        <h1 id="review-heading">Momo 独立标注</h1>
        <p>打开评审工具，选择组织者分发给你的题卡。题卡只在本机处理，完成后下载 JSON 回件。</p>
        <a className="btn primary" href="/review/labels.html">
          打开独立标注工具
        </a>
      </section>
    </main>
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
      <Header />
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/local/review" element={<ReviewPage />} />
        {Chat &&
          ['/chat/:thread?', '/local/:thread?'].map(path => (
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

        <Route path="/cloudflare/*" element={<Dashboard />} />
        <Route
          path="*"
          element={
            <main className="shell">
              <a href="/">返回站点检测</a>
            </main>
          }
        />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>
);
