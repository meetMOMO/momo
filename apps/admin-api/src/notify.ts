import type { Config } from './config.js';

// Messages to the group of whoever is on duty: about a crisis case (MOMO-US-504) or another reply model (MOMO-US-512)
// here, about the service itself (MOMO-US-412) in faults.ts, about a complaint (MOMO-US-505) in complaints.ts. Never an
// account, a contact or anything anyone wrote.
export const notifyKinds = ['feishu', 'dingtalk', 'wecom'] as const;
export type NotifyKind = (typeof notifyKinds)[number];
export type Notice = { case: string; reason: string; at: Date | string; duty?: string };
export type Notify = (notice: Notice, signal: AbortSignal) => Promise<void>;
// Rejects when the group did not get it.
export type Send = (text: string, signal: AbortSignal) => Promise<void>;

export const time = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'medium'
});
// That there is a case, whose turn it is, and where to look.
export function noticeText({ case: id, reason, at, duty }: Notice, origin?: string) {
  return [
    'Momo 值班通知：有一条危机个案要处理',
    ...(duty ? [`值班：${duty}`] : []),
    `个案：${id}`,
    `原因：${reason}`,
    `时间：${time.format(new Date(at))}`,
    ...(origin ? [`后台：${origin}/admin/cases`] : [])
  ].join('\n');
}
// Names and models from the console only. Why it was changed stays in the audit, because somebody typed that.
export type Switch = { changes: { region: string; from: string; to: string }[]; who: string; at: Date };
export const switchText = ({ changes, who, at }: Switch, origin?: string) =>
  [
    'Momo 值班通知：换了回复模型',
    ...changes.flatMap(({ region, from, to }) => [`区域：${region}`, `原来：${from}`, `现在：${to}`]),
    `操作人：${who}`,
    `时间：${time.format(at)}`,
    ...(origin ? [`后台：${origin}/admin/providers`] : [])
  ].join('\n');

const bodies: Record<NotifyKind, (text: string) => object> = {
  feishu: text => ({ msg_type: 'text', content: { text } }),
  dingtalk: text => ({ msgtype: 'text', text: { content: text } }),
  wecom: text => ({ msgtype: 'text', text: { content: text } })
};

// These services answer 200 to a message they threw away, and say so in the body.
export function groupSender({ kind, url }: NonNullable<Config['oncall']['notify']>): Send {
  return async (text, signal) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodies[kind](text)),
      redirect: 'error',
      signal
    });
    const answer = (await response.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    const code = answer?.errcode ?? answer?.code ?? answer?.StatusCode;
    if (!response.ok || code !== 0) throw new Error('notice not taken');
  };
}
export const caseNotifier =
  (send: Send, origin?: string): Notify =>
  (notice, signal) =>
    send(noticeText(notice, origin), signal);
