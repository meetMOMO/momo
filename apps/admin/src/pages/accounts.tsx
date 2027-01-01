import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, useLoad } from '../api';
import { count, refusals, when } from '../copy';
import type { Accounts as List, Invitation, InvitationRegions, Me } from '../types';
import { Ask, Loaded, Once, Page, Reason, reasonIn, Table, Tag } from '../ui';

type Step = 'suspend' | 'unsuspend' | 'disable' | 'enable' | 'logout' | 'password';
// Nobody has seen the password that was made, and the old one is gone all the same.
const lost =
  '没有得到答复，可能已经重置了。那样的话旧口令已经失效，新的临时口令也看不到了。再重置一次会生成一个新的，前一个就不能用了。';
// A new password shows a window of its own, so that step says nothing more.
const steps: Record<Step, { title: string; says: string; confirm: string; said?: string }> = {
  suspend: {
    title: '停用 ',
    says: '马上停止回复，也不再主动开口。对方照常能登录、看以前的聊天、导出、删除和申诉，说到危机时照样给求助信息。',
    confirm: '停用',
    said: '已停用，不再回复。'
  },
  unsuspend: {
    title: '启用 ',
    says: '恢复回复，原来的对话和记忆都还在。',
    confirm: '启用',
    said: '已启用，恢复回复。'
  },
  disable: {
    title: '锁定 ',
    says: '只在账号可能被别人登录时用。马上退出全部登录，口令对也登不进，用 Apple 也一样，排队中的消息不再回复。对话和记忆都留着。锁定期间，本人也不能导出、删除或申诉，核实身份后请尽快解除。只想让 Momo 别回复，请改用「停用」。',
    confirm: '锁定',
    said: '已锁定，全部登录已经结束。'
  },
  enable: {
    title: '解除锁定 ',
    says: '对方可以重新登录，原来的对话和记忆都还在。',
    confirm: '解除锁定',
    said: '已解除锁定。'
  },
  logout: {
    title: '结束全部登录：',
    says: '每个窗口、手机和设备都要重新登录，登录的办法不变。',
    confirm: '结束全部登录',
    said: '全部登录已经结束。'
  },
  password: {
    title: '重置口令：',
    says: '旧口令马上失效，全部登录结束。会生成一个临时口令，只显示一次，也只能用一次，对方登录后要先设新口令。请先确认来找你的人就是账号本人。',
    confirm: '重置口令'
  }
};
const page = 50;

// MOMO-US-502
export function Accounts({ me }: { me: Me }) {
  const [search, setSearch] = useState('');
  const [skip, setSkip] = useState(0);
  const list = useLoad<List>(`/accounts?${new URLSearchParams({ search, skip: String(skip) })}`);
  const [asking, setAsking] = useState<{ step: Step; account: string }>();
  const [temporary, setTemporary] = useState<{ account: string; password: string }>();
  const close = () => setAsking(undefined);
  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSkip(0);
    setSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim());
  }
  return (
    <Page title="账号" intro="这里没有聊天内容。删除数据要由用户自己做，这里不能代办。">
      <form className="filter" onSubmit={find}>
        <label>
          账号名里有
          <input name="search" maxLength={64} autoComplete="off" />
        </label>
        <button>查找</button>
      </form>
      <Loaded from={list}>
        {({ total, accounts }) => (
          <>
            <Table head={['账号', '创建', '最后发言', '状态', '登录', '']} empty="没有符合的账号。">
              {accounts.map(item => (
                <tr key={item.account}>
                  <td>{item.account}</td>
                  <td>{item.created_at ? when(item.created_at) : '未知'}</td>
                  <td>{when(item.last_input)}</td>
                  <td>
                    {item.deleted ? (
                      <Tag>已删除</Tag>
                    ) : item.disabled ? (
                      <Tag tone="bad">已锁定，登不进</Tag>
                    ) : item.suspended ? (
                      <Tag tone="bad">已停用，停止回复</Tag>
                    ) : item.minor ? (
                      <Tag tone="bad">自述未成年，已停止回复</Tag>
                    ) : (
                      <Tag tone="good">正常</Tag>
                    )}
                    {!item.deleted && !item.agreed && <small>还没同意现在的说明</small>}
                    {!item.deleted && item.temporary && (
                      <small>有一个临时口令还没有用过。要是重置时没有显示出来，就再重置一次，前一个会作废</small>
                    )}
                    {!item.deleted && item.apple && <small>用 Apple 登录，没有口令</small>}
                  </td>
                  <td>{item.deleted ? '—' : count(item.logins)}</td>
                  <td className="steps">
                    {!item.deleted && (
                      <>
                        {me.debug && item.agreed && (
                          <Link to={`/chats?${new URLSearchParams({ account: item.account })}`}>查看聊天</Link>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setAsking({ step: item.suspended ? 'unsuspend' : 'suspend', account: item.account })
                          }
                        >
                          {item.suspended ? '启用' : '停用'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAsking({ step: item.disabled ? 'enable' : 'disable', account: item.account })
                          }
                        >
                          {item.disabled ? '解除锁定' : '锁定'}
                        </button>
                        <button type="button" onClick={() => setAsking({ step: 'logout', account: item.account })}>
                          结束登录
                        </button>
                        {me.debug && item.agreed && !item.apple && (
                          <button type="button" onClick={() => setAsking({ step: 'password', account: item.account })}>
                            重置口令
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            <div className="buttons">
              <span>共 {count(total)} 个</span>
              <button type="button" disabled={!skip} onClick={() => setSkip(skip - page)}>
                上一页
              </button>
              <button type="button" disabled={skip + page >= total} onClick={() => setSkip(skip + page)}>
                下一页
              </button>
            </div>
          </>
        )}
      </Loaded>
      <p className="intro">
        {me.debug
          ? '重置口令和查看聊天只在调试开关打开时有，而且对方要同意过现在的说明。'
          : '调试开关已关闭，不能重置口令，也不能查看聊天。忘了口令的用户可以用自己的恢复码找回。'}
        用 Apple 登录的账号没有口令，登不进要找 Apple。
      </p>
      {asking && (
        <Ask
          title={`${steps[asking.step].title}${asking.account}`}
          says={steps[asking.step].says}
          confirm={steps[asking.step].confirm}
          said={steps[asking.step].said}
          danger={asking.step !== 'enable' && asking.step !== 'unsuspend'}
          close={close}
          errors={
            asking.step === 'password'
              ? {
                  ...Object.fromEntries([0, 502, 504].map(status => [status, lost])),
                  409: '对方还没有同意现在的说明，不能重置。',
                  no_password: '这个账号用 Apple 登录，没有口令可以重置。'
                }
              : {}
          }
          run={form =>
            api<{ password: string } | undefined>(`/accounts/${encodeURIComponent(asking.account)}/${asking.step}`, {
              reason: reasonIn(form)
            })
          }
          done={result => {
            if (result) setTemporary({ account: asking.account, password: result.password });
            close();
          }}
        >
          <Reason />
        </Ask>
      )}
      {temporary && (
        <Once
          title={`${temporary.account} 的临时口令`}
          value={temporary.password}
          says="关闭以后再也看不到。请用可靠的办法告诉账号本人，不要发在群里。"
          close={() => setTemporary(undefined)}
        />
      )}
    </Page>
  );
}

const states = { open: '可用', revoked: '已作废', expired: '已过期', spent: '已用完' };
export function Invitations({ me }: { me: Me }) {
  const list = useLoad<Invitation[]>('/invitations');
  const regions = useLoad<InvitationRegions>('/invitations/regions').data;
  const [making, setMaking] = useState(false);
  const [code, setCode] = useState('');
  const [ending, setEnding] = useState<Invitation>();
  return (
    <Page
      title="邀请"
      intro={
        me.anyone
          ? `现在注册不用邀请码，发出的邀请码用不上。${me.registration ? '注册已打开，谁都可以注册。' : '注册还没打开。'}要改回邀请制，去掉 .env 里的 MOMO_SIGNUP=open，再部署一次。`
          : me.registration
            ? '邀请注册已打开，拿到邀请码的人可以注册。'
            : '邀请注册还没打开，发出的邀请码暂时不能用。打开要在服务器上运行 ./momo.sh signup open。'
      }
    >
      <button type="button" className="primary" onClick={() => setMaking(true)}>
        发一个邀请码
      </button>
      <Loaded from={list}>
        {items => (
          <Table head={['编号', '谁发的', '到期', '用了', '状态', '用过的账号', '']} empty="还没有发过邀请码。">
            {items.map(item => (
              <tr key={item.id}>
                <td>
                  <code title={item.id}>{item.id.slice(0, 8)}</code>
                </td>
                <td>
                  {item.issuer}
                  {regions?.given[item.id] && <small>区域 {regions.given[item.id]}</small>}
                </td>
                <td>{when(item.expires_at)}</td>
                <td>
                  {item.used} / {item.uses}
                </td>
                <td>
                  <Tag tone={item.state === 'open' ? 'good' : undefined}>{states[item.state]}</Tag>
                </td>
                <td className="text">{item.accounts.join('、') || '—'}</td>
                <td className="steps">
                  {item.state === 'open' && (
                    <button type="button" onClick={() => setEnding(item)}>
                      作废
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
      {making && (
        <Ask
          title="发一个邀请码"
          says="邀请码只完整显示一次。只发给已经满 18 岁、答应来内测的人。"
          confirm="生成"
          close={() => setMaking(false)}
          errors={refusals}
          run={form =>
            api<{ code: string }>('/invitations', {
              uses: Number(form.get('uses')),
              days: Number(form.get('days')),
              region: String(form.get('region') ?? '') || undefined
            })
          }
          done={result => {
            setCode(result.code);
            setMaking(false);
          }}
        >
          <label>
            几个人可以用
            <input name="uses" type="number" required min={1} max={100} defaultValue={1} />
          </label>
          <label>
            几天后过期
            <input name="days" type="number" required min={1} max={90} defaultValue={7} />
          </label>
          {!!regions?.open.length && (
            <label>
              注册到哪个区域
              <select name="region">
                <option value="">服务器自己的区域</option>
                {regions.open.map(({ code, name }) => (
                  <option key={code} value={code}>
                    {name}（{code}）
                  </option>
                ))}
              </select>
              <small>注册以后不能自己改。回复、朗读和求助电话都跟着区域走。</small>
            </label>
          )}
        </Ask>
      )}
      {code && (
        <Once title="邀请码" value={code} says="关闭以后再也看不到，忘了只能作废重发。" close={() => setCode('')} />
      )}
      {ending && (
        <Ask
          title="作废邀请码"
          says="作废后不能再用它注册，已经注册的账号不受影响。"
          confirm="作废"
          said="邀请码已作废。"
          danger
          close={() => setEnding(undefined)}
          errors={{ 409: '它已经作废了。' }}
          run={() => api(`/invitations/${ending.id}/revoke`, {})}
        />
      )}
    </Page>
  );
}
