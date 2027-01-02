import type { UiLanguage, Wording } from './language.js';

// Wording for the account lifecycle (MOMO-US-014). Plain data, so a test can compare both languages field by field.
// A local account has a recovery code as well (MOMO-US-509). Without it and the password nobody gets in again.
type Copy = {
  expired: string;
  limited: string;
  forgot: { open: string; title: string; lines: string[]; close: string };
  password: {
    open: string;
    title: string;
    intro: string;
    current: string;
    next: string;
    confirm: string;
    submit: string;
    saving: string;
    cancel: string;
    done: string;
    // `unsure`: no clear answer came, so nobody here knows whether the password is the new one by now. The same again
    // settles it, and a login that is given up before that may be the last one.
    errors: {
      wrong: string;
      weak: string;
      invalid: string;
      mismatch: string;
      limited: string;
      unavailable: string;
      unsure: string;
    };
  };
};

const table: Record<UiLanguage, Copy> = {
  'zh-CN': {
    expired: '登录已过期或已在别处结束。请重新登录，输入框里的内容还在，登录后会回到原来的对话，不会重复发送。',
    limited: '尝试次数过多，请稍后再试。',
    forgot: {
      open: '忘了口令？',
      title: '忘了口令怎么办',
      lines: [
        '有恢复码的话，可以用它设新口令，原来的对话和记忆都还在。',
        '恢复码也丢了，这个账号就登录不了了。它的数据仍保存在本机，按保留规则处理，只是你自己打不开。口令只用来验证登录，不是对话和记忆的加密密钥。',
        '你可以用新的名字创建一个新账号，新账号看不到旧账号的任何内容。'
      ],
      close: '知道了'
    },
    password: {
      open: '修改口令',
      title: '修改口令',
      intro:
        '修改后，这个账号在其他窗口、手机和设备上的登录会立即失效，旧口令不能再用，小智设备要重新绑定。当前窗口保持登录。恢复码还能用。如果别人可能看到过它，也请换一个恢复码。',
      current: '当前口令',
      next: '新口令（至少 8 位）',
      confirm: '再输一次新口令',
      submit: '修改口令',
      saving: '正在修改…',
      cancel: '取消',
      done: '口令已修改，其他窗口的登录已失效。',
      errors: {
        wrong: '当前口令不对。',
        weak: '这个口令太常见，或者和账号名太像，容易被人猜到。请换一个。',
        invalid: '新口令至少 8 位，首尾空格不计入长度，且不能和当前口令相同。',
        mismatch: '两次输入的新口令不一致。',
        limited: '尝试次数过多，请稍后再试。',
        unavailable: '暂时无法修改，请检查连接后重试。',
        unsure: '没能确认口令改好没有。请检查连接，内容不用改，再试一次。确认以前先别退出登录，新旧口令都留着。'
      }
    }
  },
  en: {
    expired:
      'Your login has expired or ended elsewhere. Log in again. What you typed is still in the box, you will return to the same conversation, and nothing is sent twice.',
    limited: 'Too many attempts. Try again later.',
    forgot: {
      open: 'Forgot your password?',
      title: 'If you forgot your password',
      lines: [
        'If you have your recovery code, you can set a new password with it. Your conversations and memory stay.',
        'Without the code you cannot log in to this account again. Its data stays on this machine and is handled under the retention rules, but you cannot open it. The password only verifies your login. It is not the key that encrypts your conversations or memory.',
        'You can create a new account with another name. It cannot see anything from the old one.'
      ],
      close: 'Got it'
    },
    password: {
      open: 'Change password',
      title: 'Change password',
      intro:
        'After the change, logins of this account in other windows, phones and devices end at once and the old password stops working. A Xiaozhi device has to be linked again. This window stays logged in. Your recovery code still works. If somebody else may have seen it, get a new recovery code too.',
      current: 'Current password',
      next: 'New password (at least 8 characters)',
      confirm: 'New password again',
      submit: 'Change password',
      saving: 'Changing…',
      cancel: 'Cancel',
      done: 'Password changed. Logins in other windows have ended.',
      errors: {
        wrong: 'The current password is wrong.',
        weak: 'That password is too common or too close to the account name, so others could guess it. Choose another.',
        invalid:
          'The new password needs at least 8 characters (outer spaces do not count) and must differ from the current one.',
        mismatch: 'The two new passwords do not match.',
        limited: 'Too many attempts. Try again later.',
        unavailable: 'Could not change it. Check the connection and try again.',
        unsure:
          'We could not confirm whether your password was changed. Check the connection and try again without changing anything. Until that works, stay logged in and keep both passwords.'
      }
    }
  }
};

// Whether staff can still reset a password depends on the debug switch (MOMO-US-502, 508), so this promises only that
// somebody can be asked.
export const accountWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': {
      forgot: {
        lines: [
          '有恢复码的话，可以用它设新口令，原来的对话和记忆都还在。',
          '恢复码也丢了，可以联系邀请你的人。口令和恢复码都没有时，账号可能就找不回来了。'
        ]
      }
    },
    en: {
      forgot: {
        lines: [
          'If you have your recovery code, you can set a new password with it. Your conversations and memory stay.',
          'If you lost the code too, contact the person who invited you. Without the password and the code, the account may be gone for good.'
        ]
      }
    }
  }
};
