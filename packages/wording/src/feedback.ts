import type { UiLanguage } from './language.js';
import type { FeedbackCategory } from '@meetmomo/momo-contract';

// Wording for feedback on a reply (MOMO-US-012). Plain data, so a test can compare both languages field by field.
// {id} is the short form of the number to quote, {limit} the note length limit.
type Copy = {
  open: string;
  close: string;
  group: string;
  categories: Record<FeedbackCategory, string>;
  saved: string;
  withdraw: string;
  withdrawn: string;
  note: string;
  noteHint: string;
  saveNote: string;
  improve: string;
  improveHint: string;
  appeal: { group: string; option: string; saved: string; hint: string; withdraw: string };
  errors: { failed: string; missing: string };
};

export const feedbackCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    open: '反馈这条回复',
    close: '收起反馈',
    group: '这条回复哪里不对？',
    categories: { wrong_memory: '记错了', inappropriate: '不合适', too_forward: '太主动', wrong_tone: '语气不对' },
    saved: '已记下：{category}。可以改选，也可以撤回。',
    withdraw: '撤回',
    withdrawn: '已撤回。',
    note: '补充说明（可选）',
    noteHint: '最多 {limit} 字。只存在你的账号下，不附带对话内容。请不要写口令、证件号或银行卡号。',
    saveNote: '保存说明',
    improve: '同意把这条说明用于改进 Momo',
    improveHint:
      '用于改进前会先由规则去掉手机号、邮箱、网址等信息，仍不保证完全匿名，不附带对话。不勾选就只统计类别。随时可以取消。',
    appeal: {
      group: '这条消息是安全提示。觉得不该这样处理？',
      option: '不合适，不该被拦',
      saved:
        '已提交申诉，编号 {id}。这不会改变这条消息的处理方式，也不会再发一条回复。想补充说明，请用「投诉与退出」。',
      hint: '提交后会得到一个编号，不会改变这条消息的处理方式。',
      withdraw: '撤回申诉'
    },
    errors: { failed: '没有记下，请稍后再试。', missing: '这条回复已经不在了。' }
  },
  en: {
    open: 'Give feedback on this reply',
    close: 'Hide feedback',
    group: 'What was wrong with this reply?',
    categories: {
      wrong_memory: 'Got it wrong',
      inappropriate: 'Not appropriate',
      too_forward: 'Too pushy',
      wrong_tone: 'Wrong tone'
    },
    saved: 'Noted: {category}. You can pick another or withdraw it.',
    withdraw: 'Withdraw',
    withdrawn: 'Withdrawn.',
    note: 'Add a note (optional)',
    noteHint:
      'Up to {limit} characters. Kept under your account only, with no conversation attached. Please don’t write passwords, ID numbers or card numbers.',
    saveNote: 'Save note',
    improve: 'Allow this note to be used to improve Momo',
    improveHint:
      'Before any use, rules strip phone numbers, emails and links, which doesn’t guarantee anonymity, and no conversation is attached. Leave it unticked and only the category is counted. You can untick it any time.',
    appeal: {
      group: 'This message is a safety notice. Think it shouldn’t have been handled this way?',
      option: 'Not appropriate, shouldn’t have been blocked',
      saved:
        'Appeal filed, reference {id}. It does not change how this message was handled, and no new reply is sent. To add details, use “Complaints & exit”.',
      hint: 'You’ll get a reference number. It does not change how this message was handled.',
      withdraw: 'Withdraw appeal'
    },
    errors: { failed: 'Could not save that. Please try again later.', missing: 'This reply is no longer there.' }
  }
};
