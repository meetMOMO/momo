import { useEffect, useState } from 'react';
import { Download, RefreshCw, Trash2, X } from 'lucide-react';
import { api, chatApi, chatPath, RequestError } from './chat-api';

const names = {
  city: '居住地',
  housing: '找房近况',
  name: '称呼',
  preference: '个人偏好',
  color: '喜欢的颜色',
  job: '求职近况',
  all: '全部数据'
};
type Key = keyof typeof names;
interface Fact {
  fact_key: Key;
  value: string | null;
  source_no: number;
  turn_id: string;
  conversation_id: string;
  state: string;
  active: boolean;
  overdue: boolean;
  valid_from: string;
  valid_until: string | null;
}
interface Settings {
  enabled: boolean;
  facts: Fact[];
}
interface Plan {
  key: Key;
  revision: string;
  turns: number[];
  extras: number[];
  fragments: { source: number; required: boolean; snippet: string }[];
  facts: number;
  files: number;
}
export interface Receipt {
  user: string;
  proof: string;
  id: string;
}
const stages = { online: '在线清理', external: '外部副本', backup: '备份轮换' };
interface Status {
  stages: { operation: keyof typeof stages; state: string; overdue: boolean }[];
  complete: boolean;
}

export function Progress({ receipt, close }: { receipt: Receipt; close: () => void }) {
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
    <section className="privacy-note" aria-label="删除进度">
      <button className="float-right" aria-label="关闭进度" onClick={close}>
        <X size={18} />
      </button>
      <strong>{result?.complete ? '删除已完成' : '已停止使用相关数据'}</strong>
      {result?.stages.map(stage => (
        <span key={stage.operation}>
          {stages[stage.operation]} · {stage.overdue ? '已超时' : stage.state === 'done' ? '已核验' : '待处理'}
        </span>
      ))}
      {failed && <span>进度暂时不可用</span>}
    </section>
  );
}

export function MemoryPanel({ user, deleted }: { user: string; deleted: (r: Receipt) => void }) {
  const [settings, setSettings] = useState<Settings>();
  const [plan, setPlan] = useState<Plan>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const [file, setFile] = useState<string>();
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const result = await api<Settings>('/memory', 'GET', undefined, abort.signal);
        if (!abort.signal.aborted) setSettings(result);
      } catch {
        if (!abort.signal.aborted) {
          setSettings(undefined);
          setError('无法访问记忆，请返回聊天确认登录状态。');
        }
      }
    }
    void load();
    const timer = setInterval(load, 3000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, [revision]);
  async function act(task: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await task();
      reload(x => x + 1);
    } catch (error) {
      setError(
        error instanceof RequestError && error.code === 'deletion_rolled_back'
          ? '删除未生效，原数据保持不变。请稍后重试。'
          : '未能确认操作结果，请刷新核对。删除范围若已变化，请重新预览。'
      );
    } finally {
      setBusy(false);
    }
  }
  function preview(key: Key, extras: number[] = []) {
    void act(async () => setPlan(await api<Plan>('/deletions/preview', 'POST', { key, extras })));
  }
  function confirm() {
    if (plan)
      void act(async () => {
        const result = await api<Receipt>('/deletions', 'POST', {
          key: plan.key,
          revision: plan.revision,
          extras: plan.extras
        });
        setSettings(undefined);
        setFile(undefined);
        deleted({ ...result, user });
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
    <section className="memory-panel">
      <h2>
        记忆与数据{' '}
        <button aria-label="刷新记忆" onClick={() => reload(n => n + 1)}>
          <RefreshCw size={16} />
        </button>
      </h2>
      <p>近期对话用于当前会话。开启长期记忆后，只有新消息中符合规则的事实才会跨会话使用。关闭后停止提取和引用。</p>
      {error && <p role="alert">{error}</p>}
      {settings && (
        <fieldset disabled={busy}>
          <label>
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={e => {
                const enabled = e.target.checked;
                void act(async () => {
                  await api('/memory', 'PUT', { enabled });
                  setPlan(undefined);
                  setFile(undefined);
                  setSettings(undefined);
                });
              }}
            />{' '}
            允许长期记忆
          </label>
          {settings.enabled && settings.facts.length === 0 && (
            <p>还没有已记录的事实。可以在聊天里说「我的名字是小雨」或「我最喜欢的颜色是紫色」。</p>
          )}
          {settings.enabled &&
            settings.facts.map(f => (
              <div className="fact-row" key={f.turn_id + f.fact_key}>
                <div>
                  <strong>
                    {names[f.fact_key]} · {f.value ?? '无当前值'}
                  </strong>
                  <p>
                    {f.overdue ? '待重新确认' : !f.active ? '历史记录' : f.state === 'pending' ? '待确认' : '当前'} ·
                    来源消息 #{f.source_no} · {new Date(f.valid_from).toLocaleDateString('zh-CN')}
                  </p>
                  <a href={`${chatPath}/${f.conversation_id}`}>查看来源会话</a>
                </div>
                <button onClick={() => preview(f.fact_key)}>忘记{names[f.fact_key]}</button>
              </div>
            ))}
          <p>要更正记录，可在对话中提供新事实，例如「我搬到杭州了」。</p>
          <div className="flex flex-wrap gap-3">
            <button className="btn secondary" onClick={requestExport}>
              <Download size={16} />
              创建导出
            </button>
            {file && (
              <a className="btn secondary" href={`${chatApi}/exports/${file}`} download>
                下载 JSON · 24 小时内有效
              </a>
            )}
            <button className="btn secondary" onClick={() => preview('all')}>
              <Trash2 size={16} />
              删除全部数据
            </button>
          </div>
          {plan && (
            <div className="privacy-note">
              <strong>确认删除{names[plan.key]}？</strong>
              <p>
                将清除 {plan.facts} 条事实、{plan.turns.length} 轮相关对话，撤销 {plan.files}{' '}
                个导出链接。混合消息会整条移除，已下载的文件无法收回。
              </p>
              <details>
                <summary>核对片段{plan.key !== 'all' && '或补选其他消息'}</summary>
                {plan.fragments.map(f => (
                  <label key={f.source} className="block break-all">
                    <input
                      type="checkbox"
                      checked={plan.turns.includes(f.source)}
                      disabled={f.required}
                      onChange={e =>
                        preview(
                          plan.key,
                          e.target.checked ? [...plan.extras, f.source] : plan.extras.filter(n => n !== f.source)
                        )
                      }
                    />{' '}
                    #{f.source} {f.snippet}
                  </label>
                ))}
              </details>
              {plan.key === 'all' && <p>这会停用当前账号并退出所有窗口，无法撤销。</p>}
              <button className="btn secondary" onClick={() => setPlan(undefined)}>
                取消
              </button>
              <button className="btn primary ml-3" onClick={confirm}>
                确认删除
              </button>
            </div>
          )}
        </fieldset>
      )}
    </section>
  );
}
