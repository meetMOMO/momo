import { useEffect, useRef, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router';
import { phoneParts } from '@meetmomo/momo-wording';
import { api, failure, nowKnown, useStep } from '../api';
import { caseNo, caseReason, caseState, dispositions, named, noticeOutcomes, reached, when } from '../copy';
import type { Case, Contact, Me } from '../types';
import { Ask, Loaded, notify, Page, Table, Tag } from '../ui';

// In a tab of its own: what is open here stays open. Looking at a contact again would be one more record.
const Help = ({ about, children }: { about: string; children: string }) => (
  <Link to={`/handbook#${about}`} target="_blank">
    {children}
  </Link>
);
const claimed = (now: Case): Record<string, string> =>
  now.claimed_by ? nowKnown(now.mine ? '这条已经是你认领的。' : '别人已经认领了。') : { 409: '别人已经认领了。' };
const ended = (now: Case, me: Me): Record<string, string> =>
  now.closed
    ? nowKnown(
        now.reviewed_by === me.name
          ? '这个个案已经由你结束，记下的结果在列表里。'
          : '别人已经结束了这个个案，原来的结果没有变。'
      )
    : { 409: '这个个案已经结束，或者由别人处理，原来的结果没有变。' };
// The red number in the menu is the first of these.
function Count({ open }: { open: Case[] }) {
  const [free, mine] = [open.filter(item => !item.claimed_by).length, open.filter(item => item.mine).length];
  if (!open.length) return null;
  return (
    <p>
      还没结束的共 {open.length} 个。没有人认领的 {free}，你认领的 {mine}，别人认领的 {open.length - free - mine}。
    </p>
  );
}
const Which = ({ item, account }: { item: Case; account?: string }) => (
  <p>
    {when(item.at)} · {caseReason(item.reason)}
    {account && ` · 账号：${account}`}
  </p>
);
// A tap calls it, and the phone asks first. Only when all of it is one number: half of one would reach somebody else.
function Phone({ number }: { number: string }) {
  const [part, more] = phoneParts(number);
  return part?.phone && !more ? <a href={`tel:${part.phone}`}>{number}</a> : number;
}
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
  const [opened, setOpened] = useState<{ item: Case; contact: Contact }>();
  const card = useRef<HTMLElement>(null);
  // It stands below the list. On a phone nothing would seem to have happened, and looking again is one more record.
  useEffect(() => {
    card.current?.focus();
    card.current?.scrollIntoView();
  }, [opened]);
  const look = useStep(async (item: Case) =>
    setOpened({ item, contact: await api<Contact>(`/cases/${item.case}/contact`, {}) })
  );
  const close = () => setAsking(undefined);
  const now = (item: Case) => from.data?.find(one => one.case === item.case) ?? item;
  const contact = opened?.contact;
  const closing = asking?.step === 'close' ? asking.item : undefined;
  // Two cases can look the same but for the number, and a closed one cannot be opened again.
  const other = closing && opened && opened.item.case !== closing.case ? opened : undefined;
  return (
    <Page
      title="危机个案"
      intro={
        <>
          值班群里显示已发送，不等于有人看到，以这里的认领为准。没有通知到或无人接手的排在最前，然后是别的没有人认领的。这里不显示聊天内容。怎么处理，看
          <Link to="/handbook">值班手册</Link>。
        </>
      }
    >
      <Loaded from={from}>
        {cases => (
          <>
            <Count open={cases.filter(item => !item.closed)} />
            <Table stack head={['时间', '个案', '原因', '状态', '']} empty="现在没有危机个案。">
              {cases.map(item => {
                const urgent = !item.closed && !item.claimed_by && (item.unattended || !item.notified);
                return (
                  <tr key={item.case} className={urgent ? 'urgent' : ''}>
                    <td>{when(item.at)}</td>
                    <td>
                      <code title={item.case}>{caseNo(item)}</code>
                    </td>
                    <td>{caseReason(item.reason)}</td>
                    <td>
                      <Tag tone={urgent ? 'bad' : item.closed ? 'good' : item.claimed_by ? undefined : 'warn'}>
                        {caseState(item)}
                      </Tag>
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
          </>
        )}
      </Loaded>
      {contact && (
        <section ref={card} tabIndex={-1} aria-label="联系方式" className="card">
          <h2>个案 {caseNo(opened.item)}</h2>
          <p>
            {when(opened.item.at)} · 账号：{contact.account}
          </p>
          {other && <p className="alert">这不是正在结束的个案 {caseNo(closing!)}。</p>}
          <p>
            {contact.contact ? (
              <>
                紧急联系人：{contact.contact.name}，<Phone number={contact.contact.phone} />
              </>
            ) : contact.deleted ? (
              '用户已经删除了全部数据，紧急联系人也一起删了。'
            ) : (
              '这个账号没有填紧急联系人。'
            )}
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
          <div className="buttons">
            {!now(opened.item).closed && (
              <button type="button" onClick={() => setAsking({ step: 'close', item: opened.item })}>
                结束个案
              </button>
            )}
            <button type="button" onClick={() => setOpened(undefined)}>
              收起
            </button>
          </div>
        </section>
      )}
      {asking?.step === 'claim' && (
        <Ask
          title={`认领个案 ${caseNo(asking.item)}`}
          says={
            <>
              <Which item={asking.item} />
              现在就能处理才认领。认领后由你处理，不再通知别人，也不能退回。认领以后才能看账号名和紧急联系人。
            </>
          }
          confirm="认领"
          said={`认领了，个案 ${caseNo(asking.item)} 由你处理。`}
          close={close}
          errors={claimed(now(asking.item))}
          run={() => api(`/cases/${asking.item.case}/claim`, {})}
        />
      )}
      {closing && (
        <Ask
          title={`结束个案 ${caseNo(closing)}`}
          says={
            <>
              <Which item={closing} account={other ? undefined : contact?.account} />
              会记下处理人和时间，提交后不能改，也不能重新打开。<Help about="结束个案">这两项怎么选</Help>
            </>
          }
          confirm="结束个案"
          said={`个案 ${caseNo(closing)} 已经结束，结果记下了。`}
          done={() => {
            close();
            // Whoever is done with a case needs its number no more.
            if (!other) setOpened(undefined);
          }}
          close={close}
          errors={{
            ...ended(now(closing), me),
            contradiction: '选了「联系上了」，就不能选「复核后不联系」。没有提交，请改一项。'
          }}
          run={form =>
            api(`/cases/${closing.case}/close`, { decision: form.get('decision'), contact: form.get('contact') })
          }
        >
          {other && (
            <>
              <p className="alert">
                你打开的联系方式是另一个个案的：{caseNo(other.item)}，{when(other.item.at)}，账号{' '}
                {other.contact.account}。
              </p>
              <label className="choice">
                <input type="checkbox" required />
                核对过了，要结束的是 {caseNo(closing)}
              </label>
            </>
          )}
          <Choice legend="处理结果" name="decision" options={dispositions} />
          <Choice legend="联系上紧急联系人了吗？" name="contact" options={reached} />
        </Ask>
      )}
    </Page>
  );
}
