import { forBuild, type Wording } from './server-build';

type UiLanguage = 'zh-CN' | 'en';

// Wording for the account lifecycle (MOMO-US-014). Plain data, so a test can compare both languages field by field.
// The "forgot password" outcome is the product owner's decision and is still pending. Until it is made, the page
// says a local account cannot be recovered and what that means for its data. Changing the decision means changing
// `forgot` here and nothing else: there is no recovery request on the server.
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
    errors: { wrong: string; invalid: string; mismatch: string; limited: string; unavailable: string };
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
        '本机账号的口令无法找回，也没有重置口令的入口，没有口令你就无法再登录这个账号。口令只用来验证登录，不是对话和记忆的加密密钥。',
        '这个账号的数据仍保存在本机，按保留规则处理，只是你自己打不开了。你可以用新的名字创建一个新账号，新账号看不到旧账号的任何内容。',
        '旧账号的数据会一直保留，目前没有不输入口令就能清除它的办法，也没有自助找回。是否提供其他办法由产品负责人决定。'
      ],
      close: '知道了'
    },
    password: {
      open: '修改口令',
      title: '修改口令',
      intro:
        '修改后，这个账号在其他窗口、手机和设备上的登录会立即失效，旧口令不能再用，小智设备要重新绑定。当前窗口保持登录。',
      current: '当前口令',
      next: '新口令（至少 8 位）',
      confirm: '再输一次新口令',
      submit: '修改口令',
      saving: '正在修改…',
      cancel: '取消',
      done: '口令已修改，其他窗口的登录已失效。',
      errors: {
        wrong: '当前口令不对。',
        invalid: '新口令至少 8 位，首尾空格不计入长度，且不能和当前口令相同。',
        mismatch: '两次输入的新口令不一致。',
        limited: '尝试次数过多，请稍后再试。',
        unavailable: '暂时无法修改，请检查连接后重试。'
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
        'A local account password cannot be recovered, and there is no reset. Without it you cannot log in to this account again. The password only verifies your login. It is not the key that encrypts your conversations or memory.',
        'The data stays on this machine and is handled under the retention rules, but you cannot open it. You can create a new account with another name. It cannot see anything from the old one.',
        'The old account’s data is kept, and there is currently no way to clear it without the password, and no self-service recovery. Whether another way is offered is the product owner’s decision.'
      ],
      close: 'Got it'
    },
    password: {
      open: 'Change password',
      title: 'Change password',
      intro:
        'After the change, logins of this account in other windows, phones and devices end at once and the old password stops working. A Xiaozhi device has to be linked again. This window stays logged in.',
      current: 'Current password',
      next: 'New password (at least 8 characters)',
      confirm: 'New password again',
      submit: 'Change password',
      saving: 'Changing…',
      cancel: 'Cancel',
      done: 'Password changed. Logins in other windows have ended.',
      errors: {
        wrong: 'The current password is wrong.',
        invalid:
          'The new password needs at least 8 characters (outer spaces do not count) and must differ from the current one.',
        mismatch: 'The two new passwords do not match.',
        limited: 'Too many attempts. Try again later.',
        unavailable: 'Could not change it. Check the connection and try again.'
      }
    }
  }
};

// On a server nobody can recover or reset a password yet: whoever opened the account can only open another one. Story 502
// adds the reset, and this wording changes with it.
export const accountWording: Wording<typeof table> = {
  table,
  server: {
    'zh-CN': {
      forgot: {
        lines: [
          '现在还不能找回口令，也不能重设。',
          '可以请帮你开账号的人再开一个新账号。新账号看不到原来的对话和记忆，原来的内容还留在服务器上。'
        ]
      }
    },
    en: {
      forgot: {
        lines: [
          'A password cannot be recovered or reset yet.',
          'The person who opened your account can open a new one for you. It cannot see your earlier conversations and memory, which stay on the server.'
        ]
      }
    }
  }
};
export const accountCopy = forBuild(accountWording);
