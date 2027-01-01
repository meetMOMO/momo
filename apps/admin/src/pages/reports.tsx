import { useState } from 'react';
import { useLoad } from '../api';
import { count, feedbackCategories, jobStates, modelText, named, steps, when } from '../copy';
import type { Deletion, Feedback, Me, Settings, Usage } from '../types';
import { Loaded, Page, Recheck, Table, Tag } from '../ui';

// MOMO-US-507. These pages only read.
function Period({ days, choose, options }: { days: number; choose: (days: number) => void; options: number[] }) {
  return (
    <div className="buttons" role="group" aria-label="时间范围">
      {options.map(option => (
        <button key={option} type="button" aria-pressed={option === days} onClick={() => choose(option)}>
          {option} 天
        </button>
      ))}
    </div>
  );
}
const yuan = (value: number) => `¥${value.toFixed(value < 1 ? 4 : 2)}`;

export function UsagePage() {
  const [days, setDays] = useState(30);
  const usage = useLoad<Usage>(`/usage?days=${days}`);
  return (
    <Page title="用量和费用" intro="用量是对方返回的数，费用按你填的单价算，只供参考，以对方账单为准。按北京时间分天。">
      <Period days={days} choose={setDays} options={[7, 30, 90]} />
      <Loaded from={usage}>
        {({ priced, rows }) => {
          const known = rows.filter(row => row.cost !== null);
          const lost = rows.reduce((sum, row) => sum + row.unknown, 0);
          return (
            <>
              {priced ? (
                <p>
                  已知费用合计 <strong>{yuan(known.reduce((sum, row) => sum + (row.cost ?? 0), 0))}</strong>
                  {known.length < rows.length && '，有的模型没填单价，没有算进来'}
                </p>
              ) : (
                <p className="intro">还没填单价，只显示用量。单价在服务器的 .env 里填 MOMO_ADMIN_PRICES。</p>
              )}
              {lost > 0 && (
                <p className="alert">
                  有 {count(lost)} 次调用不知道结果，可能已经扣费，没有算进用量和费用。请到对方的控制台核对。
                </p>
              )}
              <Table head={['日期', '模型', '次数', '用量', '费用', '结果不明']} empty="这段时间没有外部调用。">
                {rows.map(row => (
                  <tr key={`${row.day}${row.model}${row.speech}`}>
                    <td>{row.day}</td>
                    <td className="text">
                      {modelText(row.model)}
                      {row.speech && '（朗读）'}
                    </td>
                    <td>{count(row.calls)}</td>
                    <td>
                      {row.speech
                        ? `${count(row.characters)} 字符`
                        : `输入 ${count(row.input_tokens)}，输出 ${count(row.output_tokens)} token`}
                      {row.uncounted > 0 && <small>{count(row.uncounted)} 次对方没有返回用量</small>}
                    </td>
                    <td>{row.cost === null ? '—' : yuan(row.cost)}</td>
                    <td>{row.unknown ? <Tag tone="warn">{count(row.unknown)} 次</Tag> : '—'}</td>
                  </tr>
                ))}
              </Table>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

export function FeedbackCounts() {
  const [days, setDays] = useState(7);
  const feedback = useLoad<Feedback>(`/feedback?days=${days}`);
  const kinds = Object.keys(feedbackCategories);
  return (
    <Page title="回复反馈" intro="只有次数，没有账号名、聊天原文和用户写的说明。回复数是分母，不含求助和安全提示。">
      <Period days={days} choose={setDays} options={[7, 30, 90]} />
      <Loaded from={feedback}>
        {data => (
          <Table
            head={[
              '构建',
              '模型',
              '人格',
              '规则',
              '回复数',
              ...kinds.map(kind => feedbackCategories[kind]!),
              '提示数',
              '申诉'
            ]}
            empty="这段时间没有回复。"
          >
            {data.versions.length
              ? [
                  ...data.versions.map(row => (
                    <tr key={[row.build, row.model, row.persona, row.policy].join()}>
                      <td>{row.build}</td>
                      <td className="text">{row.model}</td>
                      <td>{row.persona}</td>
                      <td>{row.policy}</td>
                      <td>{count(row.delivered)}</td>
                      {kinds.map(kind => (
                        <td key={kind}>{count(row.categories[kind] ?? 0)}</td>
                      ))}
                      <td>{count(row.notices)}</td>
                      <td>{count(row.appeals)}</td>
                    </tr>
                  )),
                  <tr key="total" className="total">
                    <td colSpan={4}>合计</td>
                    <td>{count(data.delivered)}</td>
                    {kinds.map(kind => (
                      <td key={kind}>{count(data.categories[kind] ?? 0)}</td>
                    ))}
                    <td>{count(data.notices)}</td>
                    <td>{count(data.appeals)}</td>
                  </tr>
                ]
              : []}
          </Table>
        )}
      </Loaded>
    </Page>
  );
}

export function Deletions() {
  const list = useLoad<Deletion[]>('/deletions');
  return (
    <Page title="删除进度" intro="在线数据要在 24 小时内删完。备份那一步要用服务器命令核对，这里不能点成完成。">
      <Loaded from={list}>
        {items => (
          <Table head={['申请时间', '编号', '范围', '在线', '外部', '备份']} empty="还没有人删除过数据。">
            {items.map(item => (
              <tr key={item.id} className={item.overdue ? 'urgent' : ''}>
                <td>{when(item.at)}</td>
                <td>
                  <code title={item.id}>{item.id.slice(0, 8)}</code>
                </td>
                <td>{item.everything ? '全部数据' : '一部分'}</td>
                <td>
                  {named(jobStates, item.stages.online)} {item.overdue && <Tag tone="bad">已超时</Tag>}
                </td>
                <td>{named(jobStates, item.stages.external)}</td>
                <td>{item.stages.backup === 'done' ? '已完成' : item.stages.backup ? '等服务器命令核对' : '—'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
    </Page>
  );
}

const services = { api: '聊天服务', worker: '后台任务' };
const regions: Record<string, string> = { CN: '中国大陆', US: '美国', UK: '英国' };
export function SettingsPage({ me }: { me: Me }) {
  const settings = useLoad<Settings>('/settings');
  return (
    <Page
      title="当前设置"
      intro="这是各个服务启动时自己报上来的，没有密钥和口令。这些要改服务器上的 .env，再重新部署。各个区域另外选的供应商在「区域和供应商」里。"
    >
      <section className="card">
        <h2>开关</h2>
        <p>
          调试开关：{me.debug ? '开' : '关'}。
          {me.debug ? '工作人员可以看聊天、重置口令。' : '工作人员看不到聊天，也不能重置口令。'}
        </p>
        <p>
          {me.anyone ? '注册' : '邀请注册'}：{me.registration ? '开' : '关'}。
          {me.anyone && '不用邀请码，谁都可以注册，只用于调试。'}
        </p>
        <p className="intro">两个开关都只能在服务器上用命令改，每次改动都进操作记录。</p>
      </section>
      <Loaded from={settings}>
        {data =>
          (['api', 'worker'] as const).map(service => {
            const report = data[service];
            return (
              <section key={service} className="card">
                <h2>{services[service]}</h2>
                {!report ? (
                  <p>
                    <Tag tone="warn">未上报</Tag> 它还没有启动过，或者启动时连不上数据库。
                  </p>
                ) : (
                  <dl>
                    <dt>上报时间</dt>
                    <dd>{when(report.at)}</dd>
                    <dt>构建</dt>
                    <dd>{report.settings.build ?? '—'}</dd>
                    {Object.entries(report.settings.steps).map(([step, value]) => (
                      <Step key={step} name={named(steps, step)} value={value} />
                    ))}
                    <dt>试用没评估过的模型</dt>
                    <dd>{report.settings.trial ? '是，只限虚构账号' : '否'}</dd>
                    {service === 'api' && (
                      <>
                        <dt>小智设备</dt>
                        <dd>{report.settings.devices === 'off' ? '没有打开' : (report.settings.devices ?? '—')}</dd>
                        <dt>用 Apple 登录</dt>
                        <dd>{report.settings.apple ? '开' : '没有打开'}</dd>
                        <dt>求助电话</dt>
                        <dd>
                          {named(regions, report.settings.region)}
                          {report.settings.support_checked
                            ? `，${report.settings.support_checked} 核对过`
                            : '，没有登记'}{' '}
                          <Recheck checked={report.settings.support_checked} />
                        </dd>
                        <dt>值班表</dt>
                        <dd>{report.settings.oncall_plan ? '已配好' : '没有，危机个案不会通知到人'}</dd>
                      </>
                    )}
                  </dl>
                )}
              </section>
            );
          })
        }
      </Loaded>
    </Page>
  );
}
function Step({ name, value }: { name: string; value: { model?: string; address?: string } | null }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{value ? [value.model, value.address].filter(Boolean).join(' · ') : '没有打开'}</dd>
    </>
  );
}
