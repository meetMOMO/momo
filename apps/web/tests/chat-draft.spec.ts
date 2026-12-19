import { expect, test } from 'vitest';
import type { History } from '@meetmomo/momo-contract';
import { messageForDraft, reconcileDraft } from '../src/chat-draft.ts';

const history: History = { replies: [], pending: [], dataVersion: 1, revision: 0, cursor: 0, more: false };
const retry = { input: '待确认的消息', client_message_id: crypto.randomUUID() };
const draft = { text: retry.input, dataVersion: 1, retry };
const pending = [{ ...retry, state: 'processing' }];

test('提交未确认时原文重发沿用编号，改写后是新消息', () => {
  expect(reconcileDraft(draft, history)).toBe(draft);
  expect(messageForDraft(draft)).toEqual(retry);
  expect(messageForDraft({ ...draft, text: '新消息' }).client_message_id).not.toBe(retry.client_message_id);
});

test('返回会话时按消息编号核对，已接收或已回复的消息不再作为草稿', () => {
  expect(reconcileDraft(draft, { ...history, pending })).toBeUndefined();
  expect(
    reconcileDraft(draft, {
      ...history,
      replies: [{ ...retry, reply_id: 'answer', reply: '收到', kind: 'normal' }]
    })
  ).toBeUndefined();
  expect(
    reconcileDraft(draft, {
      ...history,
      pending: [{ ...pending[0], client_message_id: 'other' }]
    })
  ).toBe(draft);
});

test('迟到的确认保留新输入，已发送的原文不能再通过指南恢复', () => {
  const edited = { ...draft, text: '例句', replaced: draft.text };
  expect(reconcileDraft(edited, { ...history, pending })).toEqual({ text: '例句', dataVersion: 1 });
});

test('首次读到会话时绑定数据版本，版本变更后丢弃草稿和可恢复的原文', () => {
  const early = { text: '例句', replaced: '原草稿' };
  const saved = reconcileDraft(early, history);
  expect(saved).toEqual({ ...early, dataVersion: 1 });
  expect(reconcileDraft(saved!, { ...history, dataVersion: 2 })).toBeUndefined();
});
