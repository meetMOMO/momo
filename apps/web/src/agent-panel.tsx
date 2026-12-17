import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { api, RequestError } from './chat-api';
import { useUiLanguage } from './i18n';
import type { AgentProfile } from '@meetmomo/momo-contract';

const copy = {
  'zh-CN': {
    title: '智能体设置',
    close: '关闭设置',
    description: '仅对当前账号生效。保存后，所有会话的新回复都会使用这份资料。',
    name: '智能体名称',
    role: '角色介绍',
    rolePlaceholder: '默认是留意生活细节、愿意慢慢聊的 AI 伙伴',
    style: '说话风格',
    stylePlaceholder: '默认简短亲切，先倾听，需要时再给建议',
    stale: '其他窗口更新了资料。请取消后重新打开设置。',
    errors: {
      invalidName: '名称请以文字或数字开头，可包含空格、点、短横线和下划线。',
      stale: '资料已更新，请刷新页面后重新编辑。',
      save: '未能保存。请检查连接和登录状态后重试。'
    },
    reset: '恢复默认',
    cancel: '取消',
    saving: '保存中…',
    save: '保存设置'
  },
  en: {
    title: 'Agent settings',
    close: 'Close settings',
    description:
      'This applies to the current account. After saving, new replies in all conversations will use this profile.',
    name: 'Agent name',
    role: 'Role description',
    rolePlaceholder: 'A thoughtful AI companion who notices life details and takes time to listen',
    style: 'Speaking style',
    stylePlaceholder: 'Brief and warm by default, listening first and offering advice when useful',
    stale: 'Another window updated the profile. Cancel and reopen settings.',
    errors: {
      invalidName: 'The name must start with a letter or number and may include spaces, dots, hyphens and underscores.',
      stale: 'The profile was updated. Refresh the page and edit it again.',
      save: 'Could not save. Check the connection and sign-in status, then try again.'
    },
    reset: 'Restore defaults',
    cancel: 'Cancel',
    saving: 'Saving…',
    save: 'Save settings'
  }
} as const;
type ErrorCode = keyof (typeof copy)['zh-CN']['errors'];

// The profile the API returns, from the shared HTTP contract.
export type Agent = AgentProfile;

export function AgentPanel({
  agent,
  close,
  saved
}: {
  agent: Agent;
  close: () => void;
  saved: (agent: Agent) => void;
}) {
  const language = useUiLanguage();
  const text = copy[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(agent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode>();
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
      ref={dialog}
      aria-labelledby="agent-title"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={save}>
        <div className="agent-heading">
          <img src="/momo.svg" alt="" width="32" />
          <h2 id="agent-title">{text.title}</h2>
          <button type="button" aria-label={text.close} disabled={busy} onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p>{text.description}</p>
        <fieldset disabled={busy}>
          <label>
            {text.name}
            <input
              required
              maxLength={24}
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            <span>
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
          <label>
            <span>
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
          {stale ? <p role="alert">{text.stale}</p> : error && <p role="alert">{text.errors[error]}</p>}
          <div className="agent-actions">
            <button
              type="button"
              className="reset-agent"
              onClick={() => {
                setDraft({ name: 'Momo', description: '', style: '', version: draft.version });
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
