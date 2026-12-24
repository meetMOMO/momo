import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { failure, useStep } from './api';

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
export function Loaded<T>({ from, children }: { from: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (from.error)
    return (
      <p className="alert" role="alert">
        取不到数据，现在的情况不清楚。{failure(from.error, { 0: '', 503: '' })}{' '}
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

// Every step that changes something goes through here: what it does is said first, and why is asked where it is kept.
export function Ask<T>({
  title,
  says,
  confirm,
  danger,
  run,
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
  done?: (result: T) => void;
  close: () => void;
  errors?: Record<number, string>;
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const step = useStep(async (form: FormData) => {
    const result = await run(form);
    if (done) done(result);
    else close();
  });
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!step.isPending) step.mutate(new FormData(event.currentTarget));
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="ask-title"
      onCancel={event => {
        event.preventDefault();
        if (!step.isPending) close();
      }}
    >
      <form onSubmit={submit}>
        <h2 id="ask-title">{title}</h2>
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
    </dialog>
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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="once-title" onCancel={event => event.preventDefault()}>
      <h2 id="once-title">{title}</h2>
      <output className="secret">{value}</output>
      <div className="says">{says}</div>
      <div className="buttons">
        <button type="button" onClick={() => void navigator.clipboard?.writeText(value)}>
          复制
        </button>
        <button type="button" className="primary" onClick={close}>
          已经记下，关闭
        </button>
      </div>
    </dialog>
  );
}
