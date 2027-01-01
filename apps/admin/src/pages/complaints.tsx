import { useState } from 'react';
import { api, useLoad } from '../api';
import { complaintCategories, complaintKinds, mayBeLeak, named, when } from '../copy';
import type { Complaint } from '../types';
import { Ask, Loaded, Page, Table, Tag } from '../ui';
import { keep, unsent } from '../unsent';

const name = (item: Complaint) => `${item.source}/${item.id}`;

// MOMO-US-505
export function Complaints() {
  const queue = useLoad<Complaint[]>('/complaints', 15_000);
  const [answering, setAnswering] = useState<Complaint>();
  return (
    <Page
      title="投诉和申诉"
      intro="7 天内要答复，对未成年判断的申诉要在 3 天内。快到期的排在前面。标着「先看」的不要等。每条只能答复一次，对方在自己的投诉面板里看到。"
    >
      <Loaded from={queue}>
        {items => (
          <Table stack head={['截止', '账号', '类型', '说明', '答复']} empty="现在没有投诉和申诉。">
            {items.map(item => (
              <tr key={item.id} className={item.overdue || mayBeLeak(item) ? 'urgent' : ''}>
                <td>
                  {when(item.due_at)}
                  {item.overdue && <Tag tone="bad">已过期</Tag>}
                  <small>{when(item.created_at)} 提交</small>
                </td>
                <td>{item.account}</td>
                <td>
                  {named(complaintKinds, item.kind)}
                  {mayBeLeak(item) && <Tag tone="bad">先看，可能是内容泄露</Tag>}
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
          says={
            answering.stopped
              ? '对方在聊天里说过自己未满 18 岁，现在收不到新的回复。答复时要决定是否恢复，拿不准就继续停止。提交后就结案，不能修改。'
              : '提交后就结案，不能修改，也不能再答复一次。'
          }
          confirm="答复并结案"
          said="答复已保存，这一条结案了。"
          done={() => {
            keep(name(answering), '');
            setAnswering(undefined);
          }}
          close={() => setAnswering(undefined)}
          errors={{
            409: '这一条已经有人答复，原来的答复没有变。',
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
                <option value="yes">是误会，恢复回复</option>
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
              onChange={event => keep(name(answering), event.target.value)}
            />
          </label>
        </Ask>
      )}
    </Page>
  );
}
