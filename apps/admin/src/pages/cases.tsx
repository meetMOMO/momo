import { useEffect, useRef, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api, failure, useStep } from '../api';
import { caseReason, caseState, dispositions, named, noticeOutcomes, reached, when } from '../copy';
import type { Case, Contact, Me } from '../types';
import { Ask, Loaded, notify, Page, Table, Tag } from '../ui';

// In a tab of its own: what is open here stays open. Looking at a contact again would be one more record.
const Help = ({ about, children }: { about: string; children: string }) => (
  <Link to={`/handbook#${about}`} target="_blank">
    {children}
  </Link>
);
const Choice = ({ legend, name, options }: { legend: string; name: string; options: Record<string, string> }) => (
  <fieldset>
    <legend>{legend}</legend>
    {Object.entries(options).map(([code, text]) => (
      <label key={code} className="choice">
        <input type="radio" name={name} value={code} required />
        {text}
      </label>
    ))}
  </fieldset>
);

// MOMO-US-504. Nobody is told by the list alone, so what has not reached anyone comes first.
export function Cases({ from, me }: { from: UseQueryResult<Case[]>; me: Me }) {
  const [asking, setAsking] = useState<{ step: 'claim' | 'close'; item: Case }>();
  const [contact, setContact] = useState<Contact>();
  const card = useRef<HTMLElement>(null);
  // It stands below the list. On a phone nothing would seem to have happened, and looking again is one more record.
  useEffect(() => {
    card.current?.focus();
    card.current?.scrollIntoView();
  }, [contact]);
  const look = useStep(async (item: Case) => setContact(await api<Contact>(`/cases/${item.case}/contact`, {})));
  const close = () => setAsking(undefined);
  return (
    <Page
      title="危机个案"
      intro={
        <>
          值班群里显示已发送，不等于有人看到，以这里的认领为准。没有通知到或无人接手的排在最前。这里不显示聊天内容。怎么处理，看
          <Link to="/handbook">值班手册</Link>。
        </>
      }
    >
      <Loaded from={from}>
        {cases => (
          <Table stack head={['时间', '个案', '原因', '状态', '']} empty="现在没有危机个案。">
            {cases.map(item => {
              const urgent = !item.closed && !item.claimed_by && (item.unattended || !item.notified);
              return (
                <tr key={item.case} className={urgent ? 'urgent' : ''}>
                  <td>{when(item.at)}</td>
                  <td>
                    <code title={item.case}>{item.case.slice(0, 8)}</code>
                  </td>
                  <td>{caseReason(item.reason)}</td>
                  <td>
                    <Tag tone={urgent ? 'bad' : item.closed ? 'good' : 'warn'}>{caseState(item)}</Tag>
                    {item.closed && (
                      <small>
                        {item.contact && `紧急联系人：${named(reached, item.contact)} · `}
                        {item.reviewed_by ?? '—'} · {when(item.reviewed_at)}
                      </small>
                    )}
                  </td>
                  <td className="steps">
                    {!item.closed && !item.claimed_by && (
                      <button type="button" className="primary" onClick={() => setAsking({ step: 'claim', item })}>
                        认领
                      </button>
                    )}
                    {item.claimed_by && (item.mine || me.role === 'admin') && (
                      <button
                        type="button"
                        disabled={look.isPending}
                        onClick={() =>
                          look.mutate(item, {
                            onError: error => notify.failed(failure(error, { 403: '要先认领，才能看联系方式。' }))
                          })
                        }
                      >
                        看联系方式
                      </button>
                    )}
                    {!item.closed && item.claimed_by && (item.mine || me.role === 'admin') && (
                      <button type="button" onClick={() => setAsking({ step: 'close', item })}>
                        结束个案
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Loaded>
      {contact && (
        <section ref={card} tabIndex={-1} aria-label="联系方式" className="card">
          <h2>{contact.account}</h2>
          <p>
            {contact.contact
              ? `紧急联系人：${contact.contact.name}，${contact.contact.phone}`
              : contact.deleted
                ? '用户已经删除了全部数据，紧急联系人也一起删了。'
                : '这个账号没有填紧急联系人。'}
          </p>
          {contact.contact?.changed_at && <p>用户在 {when(contact.contact.changed_at)} 换过这个联系人。</p>}
          {contact.contact?.check && (
            <p className="alert">恢复过备份，用户还没有核对，这里可能是以前的联系人。打通以后先确认对方是谁。</p>
          )}
          {contact.contact ? (
            <Help about="打给紧急联系人">打电话以前，先看怎么说</Help>
          ) : (
            <Help about="没有联系上">没有紧急联系人时怎么办</Help>
          )}
          <h3>通知经过</h3>
          {contact.notices.length ? (
            <ol>
              {contact.notices.map(notice => (
                <li key={`${notice.at}${notice.receiver}`}>
                  {when(notice.at)} · {notice.receiver || '—'} · {named(noticeOutcomes, notice.outcome)}
                </li>
              ))}
            </ol>
          ) : (
            <p>还没有发过通知。</p>
          )}
          <p className="intro">这次查看已经写进操作记录。</p>
          <button type="button" onClick={() => setContact(undefined)}>
            收起
          </button>
        </section>
      )}
      {asking?.step === 'claim' && (
        <Ask
          title="认领这个个案"
          says="现在就能处理才认领。认领后由你处理，不再通知别人，也不能退回。认领以后才能看账号名和紧急联系人。"
          confirm="认领"
          said="认领了，这个个案由你处理。"
          close={close}
          errors={{ 409: '别人已经认领了。' }}
          run={() => api(`/cases/${asking.item.case}/claim`, {})}
        />
      )}
      {asking?.step === 'close' && (
        <Ask
          title="结束这个个案"
          says={
            <>
              会记下处理人和时间，提交后不能改。<Help about="结束个案">这两项怎么选</Help>
            </>
          }
          confirm="结束个案"
          said="个案已经结束，结果记下了。"
          close={close}
          errors={{
            409: '这个个案已经结束，或者由别人处理，原来的结果没有变。',
            contradiction: '选了「联系上了」，就不能选「复核后不联系」。没有提交，请改一项。'
          }}
          run={form =>
            api(`/cases/${asking.item.case}/close`, { decision: form.get('decision'), contact: form.get('contact') })
          }
        >
          <Choice legend="处理结果" name="decision" options={dispositions} />
          <Choice legend="联系上紧急联系人了吗？" name="contact" options={reached} />
        </Ask>
      )}
    </Page>
  );
}
