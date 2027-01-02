import type { RegisterError } from '@meetmomo/momo-contract';
import type { UiLanguage } from './language.js';

// Signup by invitation on a server (MOMO-US-404) and the notice every account agrees to. Whoever changes `notice` also
// changes `signupNoticeVersion` in the contract package, so that everyone is asked again (MOMO-US-503). The line about
// counselling and crises is what D-31 wants people told. What staff can do follows the debug switch, which may change
// after somebody agreed, and a server that lets anyone in asks for no emergency contact (D-41). So that line has to be
// true either way, and the signup form says next to it how things stand now. Both are drafts until the safety and privacy
// leads have read them.
type Copy = {
  open: string;
  title: string;
  intro: string;
  back: string;
  invitation: string;
  account: string;
  accountHint: string;
  password: string;
  passwordHint: string;
  birthDate: string;
  birthDateHint: string;
  contact: string;
  contactName: string;
  contactPhone: string;
  contactHint: string;
  notice: { title: string; lines: string[]; agree: string };
  submit: string;
  sending: string;
  errors: Record<RegisterError | 'taken' | 'weak' | 'invalid' | 'limited' | 'unavailable', string>;
  // What reads differently while anyone may sign up without an invitation (D-41).
  anyone: { open: string; title: string; intro: string; errors: { taken: string; invalid: string } };
};

export const signupCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    open: '有邀请码，注册新账号',
    title: '用邀请码注册',
    intro: 'Momo 只向收到邀请的成年人开放。',
    back: '已有账号，去登录',
    invitation: '邀请码',
    account: '账号名',
    accountHint: '字母、数字、下划线或短横线，最多 32 个',
    password: '口令',
    passwordHint: '至少 8 位，请妥善保存',
    birthDate: '出生日期',
    birthDateHint: '只用来确认你满 18 周岁。我们只留下年份。',
    contact: '紧急联系人',
    contactName: '姓名或称呼',
    contactPhone: '电话',
    contactHint: '你有危险时，工作人员可能会联系这个人。请先告诉对方，并征得同意。',
    notice: {
      title: '注册前请先知道',
      lines: [
        '和你聊天的是 AI，不是真人。',
        'Momo 不能代替心理咨询或治疗。正在经历危机的话，请先不要参加。',
        '你的聊天内容会发给阿里云，用来生成回复。打开朗读后，要读的文字会发给 MiniMax 或阿里云。',
        'Momo 还在调试时，工作人员可能会查看你的聊天和记忆，也可能重置你的口令。现在能不能看，聊天页上一直写着，以后也可能会变。如果你填了紧急联系人，出现危机时值班的人可以查到。以上每次都会留下记录。',
        '你可以随时导出或删除自己的数据。'
      ],
      agree: '我已满 18 周岁，看过并同意上面的说明'
    },
    submit: '注册',
    sending: '正在注册…',
    errors: {
      closed: '现在没有开放注册。',
      invitation: '这个邀请码不能用。',
      adults_only: 'Momo 只向年满 18 周岁的成年人开放。你填的内容没有保存。',
      notice_changed: '说明刚刚更新过。请刷新页面，看过新的说明再注册。',
      taken: '这个账号名已经用过了，请换一个。邀请码还能用。',
      weak: '这个口令太常见，或者和账号名太像，容易被人猜到。请换一个。',
      invalid: '请检查填写的内容：账号名格式、口令至少 8 位、出生日期和联系电话。',
      limited: '尝试次数过多，请过一会儿再试。',
      unavailable: '暂时无法注册，请检查连接后重试。'
    },
    anyone: {
      open: '没有账号，注册一个',
      title: '注册新账号',
      intro: '设一个账号名和口令就能开始。Momo 只向成年人开放。',
      errors: {
        taken: '这个账号名已经用过了，请换一个。',
        invalid: '请检查填写的内容：账号名格式，口令至少 8 位。'
      }
    }
  },
  en: {
    open: 'I have an invitation code',
    title: 'Sign up with an invitation',
    intro: 'Momo is open only to adults who were invited.',
    back: 'I already have an account',
    invitation: 'Invitation code',
    account: 'Account name',
    accountHint: 'Letters, numbers, underscores or hyphens, up to 32',
    password: 'Password',
    passwordHint: 'At least 8 characters. Keep it safe.',
    birthDate: 'Date of birth',
    birthDateHint: 'Only used to check that you are 18 or older. We keep just the year.',
    contact: 'Emergency contact',
    contactName: 'Name',
    contactPhone: 'Phone number',
    contactHint: 'If you are in danger, staff may contact this person. Please tell them first and get their consent.',
    notice: {
      title: 'Before you sign up',
      lines: [
        'You will be chatting with an AI, not a person.',
        'Momo is not a substitute for counseling or treatment. If you are going through a crisis, please don’t join for now.',
        'What you write is sent to Alibaba Cloud to generate replies. If you turn on reading aloud, the text to be read is sent to MiniMax or Alibaba Cloud.',
        'While Momo is being debugged, staff may view your conversations and memory, and may reset your password. The chat page always says whether they can view them right now, and that may change later. If you gave an emergency contact, the person on duty can look it up in a crisis. Each of these is recorded every time.',
        'You can export or delete your data at any time.'
      ],
      agree: 'I am 18 or older, and I have read and agree to the above'
    },
    submit: 'Sign up',
    sending: 'Signing up…',
    errors: {
      closed: 'Signup is not open right now.',
      invitation: 'This invitation code cannot be used.',
      adults_only: 'Momo is only open to adults aged 18 or older. Nothing you entered was saved.',
      notice_changed: 'The notice has just been updated. Reload the page and read the new one before signing up.',
      taken: 'That account name has been used. Choose another. Your invitation code still works.',
      weak: 'That password is too common or too close to the account name, so others could guess it. Choose another.',
      invalid:
        'Check what you entered: the account name format, a password of at least 8 characters, the date of birth and the phone number.',
      limited: 'Too many attempts. Try again later.',
      unavailable: 'Could not sign up. Check the connection and try again.'
    },
    anyone: {
      open: 'New here? Create an account',
      title: 'Create an account',
      intro: 'An account name and a password are all you need. Momo is open only to adults.',
      errors: {
        taken: 'That account name has been used. Choose another.',
        invalid: 'Check what you entered: the account name format and a password of at least 8 characters.'
      }
    }
  }
};
