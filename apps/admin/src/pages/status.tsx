import { useState } from 'react';
import { api, useLoad } from '../api';
import {
  breaches,
  channels,
  count,
  faults,
  jobNames,
  jobStates,
  ms,
  named,
  noticeStates,
  steps,
  stopping,
  when
} from '../copy';
import type { Incident, Me, Status } from '../types';
import { Ask, Loaded, Page, Reason, reasonIn, Table, Tag } from '../ui';

type Asking =
  | { step: 'stop'; channel: keyof typeof channels }
  | { step: 'resume'; incident: Incident }
  | { step: 'replay'; job: Status['jobs'][number] }
  | { step: 'unknown' };

// MOMO-US-506. The numbers and their limits are the worker's own.
export function StatusPage({ me }: { me: Me }) {
  const status = useLoad<Status>('/status', 15_000);
  const [asking, setAsking] = useState<Asking>();
  const close = () => setAsking(undefined);
  return (
    <Page title="服务状态" intro="只有次数和耗时，没有账号和聊天内容。每 15 秒更新一次。">
      <Loaded from={status}>
        {({ at, alerts, unanswered, queue, screening, intent, latency, jobs, incidents, notices }) => (
          <>
            <p className="intro">更新于 {when(at)}</p>
            {alerts.length || incidents.length ? (
              <ul className="alert" aria-label="告警">
                {incidents.map(item => (
                  <li key={item.id}>{channels[item.channel]}已停用</li>
                ))}
                {breaches(alerts).map(text => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : (
              <p className="good">现在没有告警。</p>
            )}
            <h2>发给值班群的故障通知</h2>
            {notices?.paused_until && <p>暂停到 {when(notices.paused_until)}，到时间自己恢复。</p>}
            {notices ? (
              <Table stack head={['故障', '开始', '通知']} empty="没有故障。">
                {notices.faults.map(({ item, name, says, since, cleared_at, state }) => (
                  <tr key={item}>
                    <td className="text">
                      {name}
                      <small>{cleared_at ? `${when(cleared_at)} 恢复` : says}</small>
                    </td>
                    <td>{when(since)} 起</td>
                    <td>
                      {state === 'undelivered' ? (
                        <Tag tone="bad">{named(noticeStates, state)}</Tag>
                      ) : (
                        named(noticeStates, state)
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p>没有填值班群的地址，不会发。</p>
            )}
            <h2>通道</h2>
            <Table stack head={['通道', '状态', '']} empty="">
              {(['replies', 'speech', 'text'] as const).map(channel => {
                const incident = incidents.find(item => item.channel === channel);
                return (
                  <tr key={channel}>
                    <td>{channels[channel]}</td>
                    <td className="text">
                      {incident ? <Tag tone="bad">已停用</Tag> : <Tag tone="good">开放</Tag>}
                      {incident && (
                        <small>
                          {when(incident.at)} · {incident.cases.map(code => named(faults[channel], code)).join('、')}
                        </small>
                      )}
                    </td>
                    <td className="steps">
                      {!incident && (
                        <button type="button" className="danger" onClick={() => setAsking({ step: 'stop', channel })}>
                          停用{channels[channel]}
                        </button>
                      )}
                      {incident &&
                        (me.role === 'admin' ? (
                          <button type="button" onClick={() => setAsking({ step: 'resume', incident })}>
                            恢复{channels[channel]}
                          </button>
                        ) : (
                          '由管理员恢复'
                        ))}
                    </td>
                  </tr>
                );
              })}
            </Table>
            <h2>数字</h2>
            <dl className="numbers">
              <dt>等回复的消息</dt>
              <dd>
                {count(unanswered.waiting)}
                {unanswered.waiting > 0 && `，最久等了 ${ms(unanswered.oldest * 1000)}`}
              </dd>
              <dt>出错以后没能回复的消息（15 分钟）</dt>
              <dd>{count(unanswered.lost)}</dd>
              <dt>排队中的任务</dt>
              <dd>
                {count(queue.waiting)}
                {queue.waiting > 0 && `，最久等了 ${ms(queue.oldest * 1000)}`}
              </dd>
              <dt>失败的任务</dt>
              <dd>{count(queue.failed)}</dd>
              <dt>过了 1 分钟还没有人认领的危机个案</dt>
              <dd>{count(queue.escalations)}</dd>
              <dt>结果不明的外部调用</dt>
              <dd>
                {count(queue.unknown)}{' '}
                {queue.unknown > 0 && (
                  <button type="button" className="link" onClick={() => setAsking({ step: 'unknown' })}>
                    标为已处理
                  </button>
                )}
              </dd>
              <dt>输入检查（15 分钟）</dt>
              <dd>
                {count(screening.total)} 次，超时 {count(screening.timeout)}，出错 {count(screening.error)}，被对方拦截{' '}
                {count(screening.blocked)}，没有明确结果 {count(screening.indeterminate)}，额度用完{' '}
                {count(screening.budget)}
              </dd>
              <dt>意图识别（15 分钟）</dt>
              <dd>
                {count(intent.total)} 次，按规则 {count(intent.rule)}，用模型 {count(intent.model + intent.fallback)}
                ，超时 {count(intent.timeout)}，出错 {count(intent.error + intent.invalid)}
                {`，95% 在 ${ms(intent.p95Ms)}内`}
              </dd>
              <dt>回复耗时（15 分钟）</dt>
              <dd>
                {`${count(latency.count)} 条，一半在 ${ms(latency.p50Ms)}内，95% 在 ${ms(latency.p95Ms)}内`}
                {latency.count > 0 && (
                  <small>
                    各段 95%：
                    {Object.entries(latency.stagesP95)
                      .map(([stage, value]) => `${named(steps, stage)} ${ms(value)}`)
                      .join('，')}
                  </small>
                )}
              </dd>
            </dl>
            <h2>失败的任务和等着做的备份清理</h2>
            <Table stack head={['时间', '任务', '状态', '次数', '原因', '']} empty="没有。">
              {jobs.map(job => (
                <tr key={job.id}>
                  <td>{when(job.at)}</td>
                  <td>{named(jobNames, job.operation)}</td>
                  <td>{named(jobStates, job.state)}</td>
                  <td>{count(job.attempts)} 次</td>
                  <td className="text">
                    <code>{job.error ?? '—'}</code>
                  </td>
                  <td className="steps">
                    {job.replay ? (
                      <button type="button" onClick={() => setAsking({ step: 'replay', job })}>
                        重跑
                      </button>
                    ) : (
                      job.operation === 'backup' && '要用服务器命令处理'
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Loaded>
      {asking?.step === 'stop' && (
        <Ask
          title={`停用${channels[asking.channel]}`}
          says={stopping[asking.channel]}
          confirm={`停用${channels[asking.channel]}`}
          said={`${channels[asking.channel]}已停用。`}
          danger
          close={close}
          errors={{ 400: '至少选一项出了什么问题。', 409: '它已经停用了。' }}
          run={form =>
            api(`/channels/${asking.channel}/stop`, { faults: form.getAll('fault'), reason: reasonIn(form) })
          }
        >
          <p>出了什么问题？恢复时，选了的每一项都要重新测过。</p>
          <Faults channel={asking.channel} />
          <Reason />
        </Ask>
      )}
      {asking?.step === 'resume' && (
        <Ask
          title={`恢复${channels[asking.incident.channel]}`}
          says="恢复后用户马上可以继续用。每一项都重新测过、没有问题，才能恢复。"
          confirm="恢复"
          said={`${channels[asking.incident.channel]}已恢复。`}
          close={close}
          errors={{ 400: '构建号没填对，或者还有故障项没有确认测过，仍然停用。', 409: '它已经恢复了。' }}
          run={form =>
            api(`/incidents/${asking.incident.id}/resume`, {
              build: String(form.get('build')).trim(),
              passed: form.getAll('fault'),
              reason: reasonIn(form)
            })
          }
        >
          <p>已经重新测过、没有问题的：</p>
          <Faults channel={asking.incident.channel} only={asking.incident.cases} />
          <label>
            修好以后的构建号
            <input name="build" required maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9._\-]*" autoComplete="off" />
            <small>回退的话，填回退到的那个版本。「当前设置」里有正在运行的构建号。</small>
          </label>
          <Reason />
        </Ask>
      )}
      {asking?.step === 'replay' && (
        <Ask
          title={`重跑：${named(jobNames, asking.job.operation)}`}
          says="任务会回到排队，从头再试。原因没有解决的话，还会失败。"
          confirm="重跑"
          said="任务已回到排队。"
          close={close}
          errors={{ 409: '它已经不是失败状态了，没有重跑。' }}
          run={() => api(`/jobs/${asking.job.id}/replay`, {})}
        />
      )}
      {asking?.step === 'unknown' && (
        <Ask
          title="把结果不明的调用标为已处理"
          says="先到对方的控制台核对过账单再标。告警会消失，以后新出现的还会再报。费用页仍然单独列着它们。"
          confirm="标为已处理"
          said="已标为处理过。"
          close={close}
          run={() => api('/status/unknown', {})}
        />
      )}
    </Page>
  );
}

const Faults = ({ channel, only }: { channel: keyof typeof channels; only?: string[] }) =>
  (only ?? Object.keys(faults[channel])).map(code => (
    <label key={code} className="choice">
      <input type="checkbox" name="fault" value={code} />
      {named(faults[channel], code)}
    </label>
  ));
