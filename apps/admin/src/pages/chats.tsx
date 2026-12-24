import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api, Failed, failure, signedOut, useLoad, useStep } from '../api';
import {
  caseReason,
  clients,
  intents,
  intentSources,
  memoryKinds,
  modelText,
  ms,
  named,
  outcomes,
  screenText,
  steps,
  tones,
  turnKinds,
  turnStates,
  when
} from '../copy';
import type { Conversations, Memory, Turn } from '../types';
import { Loaded, Page, Reason, reasonIn } from '../ui';

// MOMO-US-503. What is on the screen came with a record that says who looked and why. The page keeps none of it: the
// ticket lives in this component, never in the address.
export function Chats() {
  const [query] = useSearchParams();
  const [view, setView] = useState<string>();
  const open = useStep(async (body: { account: string; reason: string }) => {
    setView((await api<{ view: string }>('/chats', body)).view);
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!open.isPending) open.mutate({ account: String(form.get('account')).trim(), reason: reasonIn(form) });
  }
  return (
    <Page
      title="查看聊天"
      intro="只在调试期间开放。每次查看都先写进操作记录，再显示内容，30 分钟后要重新写明原因。提示词和没发出的草稿从不保存，所以这里没有。"
    >
      {view ? (
        <Viewer view={view} close={() => setView(undefined)} />
      ) : (
        <form className="card" onSubmit={submit}>
          <label>
            账号
            <input
              name="account"
              required
              maxLength={64}
              autoComplete="off"
              defaultValue={query.get('account') ?? ''}
            />
          </label>
          <Reason hint="会写进操作记录，例如：用户反馈 12 月 20 日的回复答非所问。" />
          {open.error && (
            <p className="alert" role="alert">
              {failure(open.error, {
                403: '调试开关已关闭，不能查看聊天。',
                404: '没有这个账号，或者它已经删除全部数据。',
                409: '对方还没有同意现在的说明，不能查看。'
              })}
            </p>
          )}
          <button className="primary" disabled={open.isPending}>
            {open.isPending ? '正在打开…' : '查看'}
          </button>
        </form>
      )}
    </Page>
  );
}

function Viewer({ view, close }: { view: string; close: () => void }) {
  const list = useLoad<Conversations>(`/chats/${view}`);
  const [chosen, setChosen] = useState<string>();
  const [memory, setMemory] = useState(false);
  const ended = list.error instanceof Failed && [403, 409].includes(list.error.status);
  if (ended)
    return (
      <p className="alert" role="alert">
        这次查看已经结束。可能过了 30 分钟，也可能是调试开关关了，或者账号的情况变了。{' '}
        <button type="button" className="link" onClick={close}>
          重新写明原因
        </button>
      </p>
    );
  return (
    <Loaded from={list}>
      {({ account, conversations }) => (
        <>
          <div className="buttons">
            <strong>{account}</strong>
            <button type="button" aria-pressed={!memory} onClick={() => setMemory(false)}>
              对话
            </button>
            <button type="button" aria-pressed={memory} onClick={() => setMemory(true)}>
              记忆
            </button>
            <button type="button" onClick={close}>
              看完了
            </button>
          </div>
          {memory ? (
            <Remembered view={view} />
          ) : (
            <div className="chat">
              <ul aria-label="会话">
                {conversations.map(item => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={chosen === item.id}
                      disabled={!item.turns}
                      onClick={() => setChosen(item.id)}
                    >
                      {when(item.last ?? item.created_at)}
                      <small>
                        {item.turns} 轮 · {named(clients, item.client)}
                        {item.removed && ' · 已删除'}
                      </small>
                    </button>
                  </li>
                ))}
                {!conversations.length && <li className="empty">还没有会话。</li>}
              </ul>
              {chosen ? (
                <Turns key={chosen} view={view} conversation={chosen} />
              ) : (
                <p className="empty">选一个会话。</p>
              )}
            </div>
          )}
        </>
      )}
    </Loaded>
  );
}

function Turns({ view, conversation }: { view: string; conversation: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [state, setState] = useState<'reading' | 'more' | 'end' | { error: unknown }>('reading');
  const next = useStep(async (before: number | undefined) => {
    const query = new URLSearchParams({ conversation, ...(before ? { before: String(before) } : {}) });
    try {
      const page = await api<Turn[]>(`/chats/${view}/turns?${query}`);
      setTurns(shown => (before ? [...shown, ...page] : page));
      setState(page.length < 30 ? 'end' : 'more');
    } catch (error) {
      // What was there stays only while the ticket is good.
      setTurns([]);
      setState({ error });
      if (signedOut(error)) throw error;
    }
  });
  const { mutate } = next;
  useEffect(() => mutate(undefined), [mutate]);
  if (typeof state === 'object')
    return (
      <p className="alert" role="alert">
        取不到内容。
        {failure(state.error, {
          0: '',
          403: '这次查看已经结束，请重新写明原因。',
          409: '这个账号现在不能看了。',
          503: ''
        })}
      </p>
    );
  return (
    <div>
      {[...turns].reverse().map(turn => (
        <TurnCard key={turn.no} turn={turn} />
      ))}
      {state === 'reading' && <p role="status">正在读取…</p>}
      {state === 'more' && (
        <button type="button" disabled={next.isPending} onClick={() => mutate(turns.at(-1)!.no)}>
          更早的
        </button>
      )}
    </div>
  );
}

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </>
);
function TurnCard({ turn }: { turn: Turn }) {
  if (turn.removed)
    return (
      <article className="card">
        <p className="empty">
          第 {turn.no} 轮 · {when(turn.at)} · 已删除
        </p>
      </article>
    );
  const { attempts, ...stages } = turn.timings ?? {};
  const failed = turn.kind === 'fault' || turn.calls.some(call => call.outcome !== 'success');
  return (
    <article className="card">
      <p className="intro">
        第 {turn.no} 轮 · {when(turn.at)} · {named(turnStates, turn.state)}
        {turn.state === 'committed' && ` · ${named(turnKinds, turn.kind)}`}
      </p>
      <p className="said">
        <strong>用户</strong>
        {turn.input}
      </p>
      <p className="said">
        <strong>Momo</strong>
        {turn.reply ?? '没有回复'}
      </p>
      <details>
        <summary>处理经过{failed && '（有出错的步骤）'}</summary>
        <dl>
          <Fact name="输入检查">{screenText(turn)}</Fact>
          <Fact name="意图">
            {named(intents, turn.intent)}
            {turn.intent && `（${named(intentSources, turn.intent_source)}），${ms(turn.intent_ms)}`}
            {turn.intent_conflict && `。模型原来的判断是${named(intents, turn.intent_conflict)}`}
          </Fact>
          <Fact name="各段耗时">
            {Object.entries(stages)
              .map(([stage, value]) => `${named(steps, stage)} ${ms(value)}`)
              .join('，') || '—'}
          </Fact>
          <Fact name="尝试次数">{attempts ?? '—'}</Fact>
          <Fact name="语气">{named(tones, turn.tone)}</Fact>
          <Fact name="回复模型">{turn.model ?? '—'}</Fact>
          <Fact name="构建">{turn.build ?? '—'}</Fact>
          <Fact name="人格和规则">
            {turn.persona ?? '—'} / {turn.policy ?? '—'}
          </Fact>
          {turn.case_reason && <Fact name="危机个案">{caseReason(turn.case_reason)}</Fact>}
          <Fact name="调用">
            {turn.calls.length ? (
              <ol>
                {turn.calls.map((call, index) => (
                  <li key={index}>
                    {named(steps, call.step)} · {modelText(call.model)} · {named(outcomes, call.outcome)}
                    {call.input_tokens !== null &&
                      ` · 输入 ${call.input_tokens}，输出 ${call.output_tokens ?? 0} token`}
                    {call.characters !== null && ` · ${call.characters} 字符`}
                  </li>
                ))}
              </ol>
            ) : (
              '没有调用模型'
            )}
          </Fact>
        </dl>
        {failed && <p className="intro">没通过审核的草稿和发给模型的提示词从不保存，这里只有结果。</p>}
      </details>
    </article>
  );
}

const plain = (value: unknown): string =>
  value === null || value === undefined
    ? ''
    : Array.isArray(value)
      ? value.map(plain).join('、')
      : typeof value === 'object'
        ? Object.values(value).map(plain).filter(Boolean).join('，')
        : String(value);
function Remembered({ view }: { view: string }) {
  const memory = useLoad<Memory>(`/chats/${view}/memory`);
  return (
    <Loaded from={memory}>
      {({ enabled, items, people }) => (
        <section className="card">
          <p>长期记忆：{enabled ? '开' : '关'}</p>
          {(['confirmed', 'pending'] as const).map(state => {
            const shown = items.filter(item => item.state === state);
            return (
              <div key={state}>
                <h2>{state === 'confirmed' ? '已确认' : '待确认'}</h2>
                {shown.length ? (
                  <ul>
                    {shown.map((item, index) => (
                      <li key={index}>
                        {named(memoryKinds, item.kind)}：{item.value ?? plain(item.proposal)}
                        <small>
                          {when(item.at)}
                          {item.source !== null && ` · 来自第 ${item.source} 轮`}
                        </small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty">没有。</p>
                )}
              </div>
            );
          })}
          <h2>身边的人</h2>
          {people.length ? (
            <ul>
              {people.map((person, index) => (
                <li key={index}>
                  {[person.name, person.relation, plain(person.aliases), plain(person.profile)]
                    .filter(Boolean)
                    .join(' · ')}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">没有。</p>
          )}
        </section>
      )}
    </Loaded>
  );
}
