import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { api, RequestError } from './chat-api';

export interface Agent {
  name: string;
  description: string;
  style: string;
  version: number;
}

export function AgentPanel({
  agent,
  close,
  saved
}: {
  agent: Agent;
  close: () => void;
  saved: (agent: Agent) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(agent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stale = agent.version !== draft.version;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || stale) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Agent>('/agent', 'PUT', draft);
      if (dialog.current) saved(result);
    } catch (e) {
      if (e instanceof RequestError && e.status === 400)
        setError('名称请以文字或数字开头，可包含空格、点、短横线和下划线。');
      else if (e instanceof RequestError && e.status === 409) setError('资料已更新，请刷新页面后重新编辑。');
      else setError('未能保存。请检查连接和登录状态后重试。');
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
          <img src="/ember.svg" alt="" width="32" />
          <h2 id="agent-title">智能体设置</h2>
          <button type="button" aria-label="关闭设置" disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p>仅对当前账号生效。保存后，所有会话的新回复都会使用这份资料。</p>
        <fieldset disabled={busy}>
          <label>
            智能体名称
            <input
              required
              maxLength={24}
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            <span>
              角色介绍<small aria-hidden="true">{draft.description.length} / 300</small>
            </span>
            <textarea
              rows={3}
              placeholder="默认是留意生活细节、愿意慢慢聊的 AI 伙伴"
              maxLength={300}
              value={draft.description}
              onChange={e => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <label>
            <span>
              说话风格<small aria-hidden="true">{draft.style.length} / 120</small>
            </span>
            <textarea
              rows={2}
              placeholder="默认简短亲切，先倾听，需要时再给建议"
              maxLength={120}
              value={draft.style}
              onChange={e => setDraft({ ...draft, style: e.target.value })}
            />
          </label>
          {stale ? (
            <p role="alert">其他窗口更新了资料。请取消后重新打开设置。</p>
          ) : (
            error && <p role="alert">{error}</p>
          )}
          <div className="agent-actions">
            <button
              type="button"
              className="reset-agent"
              onClick={() => {
                setDraft({ name: 'Ember', description: '', style: '', version: draft.version });
                setError('');
              }}
            >
              <RotateCcw size={15} />
              恢复默认
            </button>
            <button type="button" className="btn secondary" onClick={close}>
              取消
            </button>
            <button className="btn primary" disabled={!draft.name.trim() || stale}>
              {busy ? '保存中…' : '保存设置'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
