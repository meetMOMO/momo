import { useEffect, type FormEvent, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogTitle } from '@ui-sdk/react/dialog';
import { Toast, ToastClose, ToastRegion, ToastTitle, toast } from '@ui-sdk/react/toast';
import { failure, useStep } from './api';
import { when } from './copy';

export function Page({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Momo 后台`;
  }, [title]);
  return (
    <main>
      <h1>{title}</h1>
      {intro && <p className="intro">{intro}</p>}
      {children}
    </main>
  );
}

// What could not be fetched is said, and the last answer is taken off the page: old numbers would pass for good ones.
// Trying again after the first try failed says nothing new, so the page does not change back to reading.
export function Loaded<T>({ from, children }: { from: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (from.error || (from.data === undefined && from.errorUpdateCount > 0))
    return (
      <p className="alert" role="alert">
        取不到数据，现在的情况不清楚。
        {from.dataUpdatedAt > 0 && `上一次取到是 ${when(from.dataUpdatedAt)}。`}
        {from.error && failure(from.error, { 0: '', 502: '', 503: '', 504: '' })}{' '}
        <button type="button" className="link" onClick={() => void from.refetch()}>
          再试一次
        </button>
      </p>
    );
  if (from.data === undefined) return <p role="status">正在读取…</p>;
  return children(from.data);
}

// `stack` is for the lists somebody on duty opens on a phone: each row becomes a block, with its buttons in reach.
export function Table({
  head,
  children,
  empty,
  stack
}: {
  head: string[];
  children: ReactNode[];
  empty: string;
  stack?: boolean;
}) {
  if (!children.length) return <p className="empty">{empty}</p>;
  return (
    <div className={`scroll${stack ? ' stack' : ''}`} tabIndex={0} role="region" aria-label="表格">
      <table>
        <thead>
          <tr>
            {head.map(name => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Tag({ tone, children }: { tone?: 'bad' | 'good' | 'warn'; children: ReactNode }) {
  return <span className={`tag ${tone ?? ''}`}>{children}</span>;
}

// For what somebody checked by hand: a provider's terms, the number to call for help (MOMO-US-511 and 501). Half a year is a
// guess to start with. The laws and the offers changed faster than that in 2026. It only says so: a number with an old date
// is still given to whoever needs it.
const recheckAfterMs = 180 * 86_400_000;
export const Recheck = ({ checked }: { checked?: string | null }) =>
  checked && Date.now() - Date.parse(checked) > recheckAfterMs && <Tag tone="warn">过了半年，该重新核对了</Tag>;

// How something went, for a moment, over whatever is open. What a form has to say stays in the form.
export const notify = {
  done: (text: string) => void toast.success(text, { id: text }),
  failed: (text: string) => void toast.error(text, { id: text, duration: 8000 })
};
export const Notices = () => (
  <ToastRegion side="top" align="center" aria-label="通知" pendingAnnouncement="正在处理">
    {() => (
      <Toast>
        <ToastTitle />
        <ToastClose aria-label="关闭通知">×</ToastClose>
      </Toast>
    )}
  </ToastRegion>
);

// Open for as long as it is mounted. A press beside it closes nothing: most of these hold something half written.
function Window({
  title,
  locked,
  close,
  children
}: {
  title: string;
  locked: boolean;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      dismissible={!locked}
      closeOnOutsidePress={false}
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent className="window">
        <DialogTitle>{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

// Every step that changes something goes through here: what it does is said first, and why is asked where it is kept.
// `said` is what the page says once it is done.
export function Ask<T>({
  title,
  says,
  confirm,
  danger,
  run,
  said,
  done,
  close,
  errors,
  children
}: {
  title: string;
  says?: ReactNode;
  confirm: string;
  danger?: boolean;
  run: (form: FormData) => Promise<T>;
  said?: string;
  done?: (result: T) => void;
  close: () => void;
  errors?: Record<string, string>;
  children?: ReactNode;
}) {
  const step = useStep(async (form: FormData) => {
    const result = await run(form);
    if (said) notify.done(said);
    if (done) done(result);
    else close();
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!step.isPending) step.mutate(new FormData(event.currentTarget));
  }
  return (
    <Window title={title} locked={step.isPending} close={close}>
      <form onSubmit={submit}>
        {says && <div className="says">{says}</div>}
        <fieldset disabled={step.isPending}>{children}</fieldset>
        {step.error && (
          <p className="alert" role="alert">
            {failure(step.error, errors)}
          </p>
        )}
        <div className="buttons">
          <button type="button" disabled={step.isPending} onClick={close}>
            取消
          </button>
          <button className={danger ? 'danger' : 'primary'} disabled={step.isPending}>
            {step.isPending ? '正在处理…' : confirm}
          </button>
        </div>
      </form>
    </Window>
  );
}

export const Reason = ({ hint = '会写进操作记录。不要写聊天内容、口令和联系方式。' }: { hint?: string }) => (
  <label>
    原因
    <input name="reason" required minLength={2} maxLength={200} autoComplete="off" />
    <small>{hint}</small>
  </label>
);
export const reasonIn = (form: FormData) => String(form.get('reason') ?? '').trim();

// Something that is shown once and can never be looked up again.
export function Once({
  title,
  value,
  says,
  close
}: {
  title: string;
  value: string;
  says: ReactNode;
  close: () => void;
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      notify.done('已复制。');
    } catch {
      notify.failed('没能复制，请自己选中再复制。');
    }
  }
  return (
    <Window title={title} locked close={close}>
      <output className="secret">{value}</output>
      <div className="says">{says}</div>
      <div className="buttons">
        <button type="button" onClick={() => void copy()}>
          复制
        </button>
        <button type="button" className="primary" onClick={close}>
          已经记下，关闭
        </button>
      </div>
    </Window>
  );
}
