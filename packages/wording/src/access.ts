import type { UiLanguage } from './language.js';

// Who can read a chat along on a server (MOMO-US-503). The words follow the debug switch, so `protection.notice` says
// only what is true either way until the server has answered.
export const watchCopy: Record<UiLanguage, { staff: string; cases: string }> = {
  'zh-CN': {
    staff: '你正在和 AI 聊天，对面不是真人。调试期间工作人员可以看到聊天内容，但不会实时回复你。',
    cases:
      '你正在和 AI 聊天，对面不是真人。工作人员看不到聊天内容。出现危机或收到投诉时会有人处理，但这里不是实时人工服务。'
  },
  en: {
    staff:
      'You’re chatting with an AI, not a person. While Momo is being debugged, staff can see this chat, but they won’t reply to you in real time.',
    cases:
      'You’re chatting with an AI, not a person. Staff can’t see this chat. Someone handles crises and complaints, but this is not a live human service.'
  }
};
export const watchNotice = (language: UiLanguage, staff: boolean) => watchCopy[language][staff ? 'staff' : 'cases'];

// Agreeing to a newer notice (MOMO-US-503): nothing is answered before that, so `agree.intro` also says where to turn, in
// the words of `helpLine` in the core package. Then a password somebody else chose (502) and the recovery code (509).
export type CodeMissed = 'unseen' | 'used';
type Copy = {
  agree: { title: string; intro: string; submit: string; sending: string; failed: string; needed: string };
  fresh: { title: string; intro: string; done: string };
  code: {
    title: string;
    lines: string[];
    label: string;
    kept: string;
    done: string;
    open: string;
    // No answer came about the code. `unseen`: they may have none yet. `used`: the one they have may be used up.
    missed: Record<CodeMissed, string> & { close: string };
    again: { title: string; intro: string; password: string; submit: string; sending: string };
    errors: { wrong: string; limited: string; unavailable: string };
  };
  recover: {
    open: string;
    title: string;
    intro: string;
    account: string;
    code: string;
    submit: string;
    sending: string;
    back: string;
    done: string;
    errors: { wrong: string; invalid: string; limited: string; unavailable: string };
  };
};

export const accessCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    agree: {
      title: '说明更新了，请先看一下',
      intro:
        '看过并同意后才能继续聊天。以前的对话还在，你也可以随时查看、导出或删除自己的数据。如果你正遇到难处，请告诉你信任的人。有眼前的危险时，请立即联系当地紧急服务。',
      submit: '同意并继续聊天',
      sending: '正在保存…',
      failed: '没有保存成功，请检查连接后重试。',
      needed: '消息没发出去。请先看过上面的说明并同意，再发一次。'
    },
    fresh: {
      title: '请先设一个新口令',
      intro: '你是用临时口令登录的，它已经失效了。设好新口令才能继续。',
      done: '新口令已设好。'
    },
    code: {
      title: '请保存你的恢复码',
      lines: [
        '忘了口令时，可以用账号名和这个恢复码设新口令。',
        '它只显示这一次。请抄下来，放在只有你能看到的地方。',
        '口令和恢复码都丢了，账号就找不回来了，我们也帮不了你。'
      ],
      label: '恢复码',
      kept: '我已经保存好了',
      done: '继续',
      open: '换一个恢复码',
      missed: {
        unseen: '这次没能显示恢复码。手上还没有的话，请换一个，忘了口令时要用它。',
        used: '设新口令时用过的那个恢复码可能已经失效，新的没能显示。请换一个，忘了口令时要用它。',
        close: '知道了'
      },
      again: {
        title: '换一个恢复码',
        intro: '会给你一个新的恢复码，原来的立即失效。',
        password: '当前口令',
        submit: '换一个',
        sending: '正在处理…'
      },
      errors: {
        wrong: '当前口令不对。',
        limited: '尝试次数过多，请过一会儿再试。',
        unavailable: '没收到答复，原来的恢复码可能已经失效。请检查连接后再换一次。'
      }
    },
    recover: {
      open: '我有恢复码，设新口令',
      title: '用恢复码设新口令',
      intro: '设好以后，这个账号在别处的登录都会结束，恢复码也会换成新的。',
      account: '账号名',
      code: '恢复码',
      submit: '设新口令',
      sending: '正在设置…',
      back: '返回登录',
      done: '新口令已设好，请用它登录。',
      errors: {
        wrong: '账号名或恢复码不对。',
        invalid: '请检查填写的内容。新口令至少 8 位，首尾空格不计入长度。',
        limited: '尝试次数过多，请过一会儿再试。',
        unavailable: '现在设不了，请检查连接后重试。'
      }
    }
  },
  en: {
    agree: {
      title: 'The notice has changed. Please read it first',
      intro:
        'You can go on chatting once you have read and agreed to it. Your earlier conversations are still here, and you can view, export or delete your data at any time. If something is hard right now, please tell someone you trust. In immediate danger, contact local emergency services now.',
      submit: 'Agree and continue',
      sending: 'Saving…',
      failed: 'Could not save. Check the connection and try again.',
      needed: 'Your message was not sent. Read the notice above and agree to it, then send it again.'
    },
    fresh: {
      title: 'Choose a new password first',
      intro: 'You logged in with a temporary password, which has now stopped working. Choose a new one to continue.',
      done: 'Your new password is set.'
    },
    code: {
      title: 'Save your recovery code',
      lines: [
        'If you forget your password, you can set a new one with your account name and this code.',
        'It is shown only this once. Write it down and keep it where only you can see it.',
        'If you lose both the password and the code, the account cannot be recovered, and we cannot help you.'
      ],
      label: 'Recovery code',
      kept: 'I have saved it',
      done: 'Continue',
      open: 'Get a new recovery code',
      missed: {
        unseen:
          'Your recovery code could not be shown this time. If you don’t have one yet, get a new one. You need it if you forget your password.',
        used: 'The recovery code you used to set a new password may have stopped working, and the new one could not be shown. Get a new one. You need it if you forget your password.',
        close: 'Got it'
      },
      again: {
        title: 'Get a new recovery code',
        intro: 'You will get a new code, and the one you have stops working at once.',
        password: 'Current password',
        submit: 'Get a new code',
        sending: 'Working…'
      },
      errors: {
        wrong: 'The current password is wrong.',
        limited: 'Too many attempts. Try again later.',
        unavailable:
          'No answer came, and the code you have may have stopped working. Check the connection and try again.'
      }
    },
    recover: {
      open: 'I have a recovery code',
      title: 'Set a new password with your recovery code',
      intro: 'Afterwards this account is logged out everywhere else, and you get a new recovery code.',
      account: 'Account name',
      code: 'Recovery code',
      submit: 'Set the new password',
      sending: 'Setting…',
      back: 'Back to login',
      done: 'Your new password is set. Log in with it.',
      errors: {
        wrong: 'The account name or the recovery code is wrong.',
        invalid: 'Check what you entered. The new password needs at least 8 characters, not counting outer spaces.',
        limited: 'Too many attempts. Try again later.',
        unavailable: 'Could not do that now. Check the connection and try again.'
      }
    }
  }
};
