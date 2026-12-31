import { useState, type FormEvent } from 'react';
import { api, failure, useLoad } from '../api';
import { actions, auditDetail, auditTarget, named, when } from '../copy';
import type { Entry } from '../types';
import { Loaded, Page, Table } from '../ui';

// MOMO-US-501. The page can only read. Nobody can change an entry, not even through the database functions.
export function Audit() {
  const [filter, setFilter] = useState('');
  const first = useLoad<Entry[]>(`/audit?${filter}`);
  const [more, setMore] = useState<{ for: string; entries: Entry[]; end: boolean }>();
  const [error, setError] = useState('');
  const older = more?.for === filter ? more : undefined;
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = new URLSearchParams();
    for (const name of ['operator', 'account']) {
      const value = String(form.get(name) ?? '').trim();
      if (value) query.set(name, value);
    }
    const day = (name: string, plus: number) => {
      const value = String(form.get(name) ?? '');
      if (!value) return;
      const at = new Date(`${value}T00:00:00`);
      at.setDate(at.getDate() + plus);
      query.set(name, at.toISOString());
    };
    day('since', 0);
    day('until', 1);
    setFilter(query.toString());
    setMore(undefined);
    if (query.toString() === filter) void first.refetch();
  }
  async function next(shown: Entry[]) {
    const query = new URLSearchParams(filter);
    query.set('before', shown.at(-1)!.at);
    setError('');
    try {
      const page = await api<Entry[]>(`/audit?${query}`);
      setMore({ for: filter, entries: [...shown, ...page], end: page.length < 100 });
    } catch (reason) {
      setError(failure(reason, { 0: '取不到更早的记录。', 503: '取不到更早的记录。' }));
    }
  }
  return (
    <Page title="操作记录" intro="每次查看和修改都在这里，不能改，也不能删。这里没有聊天内容和口令。">
      <form className="filter" onSubmit={search}>
        <label>
          从
          <input type="date" name="since" />
        </label>
        <label>
          到
          <input type="date" name="until" />
        </label>
        <label>
          操作人
          <input name="operator" maxLength={64} autoComplete="off" />
        </label>
        <label>
          聊天账号
          <input name="account" maxLength={64} autoComplete="off" />
        </label>
        <button>查找</button>
      </form>
      <Loaded from={first}>
        {entries => {
          // The first page is read again now and then. Once older rows are below it, the list stays as it was.
          const shown = older?.entries ?? entries;
          return (
            <>
              <Table head={['时间', '操作人', '动作', '对象', '原因和细节']} empty="没有符合的记录。">
                {shown.map(entry => (
                  <tr key={entry.id}>
                    <td>{when(entry.at)}</td>
                    <td>{entry.operator_name}</td>
                    <td>{named(actions, entry.action)}</td>
                    <td className="text">{auditTarget(entry.target)}</td>
                    <td className="text">
                      {entry.reason}
                      <small>{auditDetail(entry.detail)}</small>
                    </td>
                  </tr>
                ))}
              </Table>
              {error && (
                <p className="alert" role="alert">
                  {error}
                </p>
              )}
              {(older ? !older.end : entries.length === 100) && (
                <button type="button" onClick={() => void next(shown)}>
                  更早的
                </button>
              )}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}
