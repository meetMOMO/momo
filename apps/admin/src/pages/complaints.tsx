import { useEffect, useState } from 'react';
import { api, nowKnown, useLoad } from '../api';
import { complaintCategories, complaintKinds, lookFirst, named, when } from '../copy';
import type { Complaint, Me } from '../types';
import { Ask, Loaded, Page, Table, Tag } from '../ui';
import { keep, keepOnly, unsent } from '../unsent';

const name = (item: Complaint) => `${item.source}/${item.id}`;

// Whoever answers has to know whether the person can get replies, and whether the answer changes that (MOMO-US-510).
const Consequence = ({ item: { stopped, suspended, locked, minor } }: { item: Complaint }) => (
  <>
    {stopped ? (
      <p>对方在聊天里说过自己未满 18 岁，现在收不到新的回复。答复时要决定是否恢复，拿不准就继续停止。</p>
    ) : (
      minor && <p>对方在聊天里说过自己未满 18 岁，现在收不到新的回复。答复这一条不会恢复，要等他对这次判断提出申诉。</p>
    )}
    {suspended && (
      <p className="alert">
        这个账号{(stopped || minor) && '还'}被工作人员停用了。答复不会启用它，只有管理员能启用，在那以前对方收不到回复。
      </p>
    )}
    {locked && (
      <p className="alert">
        这个账号{(stopped || minor || suspended) && '还'}
        被管理员锁定了。对方登不进，收不到回复，也看不到这条答复。答复不会解除锁定，只有管理员能解除。
      </p>
    )}
    <p>提交后就结案，不能修改，也不能再答复一次。</p>
  </>
);

// MOMO-US-505
export function Complaints({ me }: { me: Me }) {
  const queue = useLoad<Complaint[]>('/complaints', 15_000);
  const [asking, setAnswering] = useState<Complaint>();
  const listed = asking && queue.data?.find(item => name(item) === name(asking));
  const open = !!listed && !listed.answered_at;
  // An admin may stop or start the account while the answer is being written.
  const now = open ? listed : asking;
  const answering = asking && now && { ...asking, suspended: now.suspended, locked: now.locked, minor: now.minor };
  // One whose confirmation got lost, or that somebody else answered, cannot be gone on with.
  useEffect(() => {
    if (queue.data) keepOnly(queue.data.filter(item => !item.answered_at).map(name));
  }, [queue.data]);
  return (
    <Page
      title="投诉和申诉"
      intro="7 天内要答复，对未成年判断的申诉要在 3 天内。快到期的排在前面。标着「先看」的不要等。每条只能答复一次，对方在自己的投诉面板里看到。"
    >
      <Loaded from={queue}>
        {items => (
          <Table stack head={['截止', '账号', '类型', '说明', '答复']} empty="现在没有投诉和申诉。">
            {items.map(item => (
              <tr key={item.id} className={item.overdue || lookFirst(item) === 'leak' ? 'urgent' : ''}>
                <td>
                  {when(item.due_at)}
                  {item.overdue && <Tag tone="bad">已过期</Tag>}
                  <small>{when(item.created_at)} 提交</small>
                </td>
                <td>
                  {item.account}
                  {item.suspended && <Tag tone="warn">工作人员停用了这个账号</Tag>}
                  {item.locked && <Tag tone="warn">这个账号已经锁定</Tag>}
                  {item.minor && <small>说过自己未满 18 岁，停止了回复</small>}
                </td>
                <td>
                  {named(complaintKinds, item.kind)}
                  {lookFirst(item) === 'leak' && <Tag tone="bad">先看，可能是内容泄露</Tag>}
                  {lookFirst(item) === 'privacy' && <Tag tone="warn">隐私与数据，先看</Tag>}
                  <small>
                    {item.source === 'notice' ? '在安全提示上点的' : named(complaintCategories, item.category)}
                  </small>
                </td>
                <td className="text">
                  {item.text ?? (item.source === 'notice' ? '对方认为不该出现安全提示，没有写说明。' : '内容已删除。')}
                </td>
                <td className="text">
                  {item.answered_at ? (
                    <>
                      {item.answer ?? '内容已删除。'}
                      <small>
                        {item.answered_by ?? '—'} · {when(item.answered_at)}
                      </small>
                    </>
                  ) : (
                    <>
                      <button type="button" className="primary" onClick={() => setAnswering(item)}>
                        答复
                      </button>
                      {unsent(name(item)) && <small>写到一半，还没有提交</small>}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
      {answering && (
        <Ask
          title={`答复 ${answering.account}`}
          says={<Consequence item={answering} />}
          confirm="答复并结案"
          said="答复已保存，这一条结案了。"
          done={() => {
            keep(name(answering), '');
            setAnswering(undefined);
          }}
          close={() => setAnswering(undefined)}
          errors={{
            409: '这一条已经答复过了，原来的答复没有变。',
            ...(listed?.answered_at
              ? nowKnown(
                  listed.answered_by === me.name
                    ? '这一条已经由你答复，保存下来的答复在列表里。'
                    : '别人已经答复了这一条，原来的答复没有变。'
                )
              : {}),
            410: '对方已经撤回，或者删除了那条消息，答复没有保存。'
          }}
          run={form =>
            api(`/complaints/${answering.source}/${answering.id}/answer`, {
              answer: String(form.get('answer')).trim(),
              ...(answering.stopped ? { resume: form.get('resume') === 'yes' } : {})
            })
          }
        >
          {answering.stopped && (
            <label>
              处理结果
              <select name="resume" required defaultValue="">
                <option value="" disabled>
                  请选择
                </option>
                <option value="no">继续停止回复</option>
                <option value="yes">
                  {answering.locked
                    ? '是误会，但账号仍然锁定'
                    : answering.suspended
                      ? '是误会，但账号仍然停用'
                      : '是误会，恢复回复'}
                </option>
              </select>
            </label>
          )}
          <label>
            答复
            {/* Escape closes the window at once, and a login can end at any time. */}
            <textarea
              name="answer"
              required
              maxLength={2000}
              rows={6}
              defaultValue={unsent(name(answering))}
              onChange={event => keep(name(answering), open ? event.target.value : '')}
            />
          </label>
        </Ask>
      )}
    </Page>
  );
}
