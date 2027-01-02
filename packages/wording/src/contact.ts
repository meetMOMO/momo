import { signupCopy } from './signup.js';
import type { UiLanguage } from './language.js';

// The emergency contact after signup (MOMO-US-404). What the fields are called and what is asked first are the words of
// the signup form, so that nobody agrees to something else here.
const asAtSignup = (language: UiLanguage) => {
  const { contact: title, contactName: name, contactPhone: phone, contactHint: hint } = signupCopy[language];
  return { title, name, phone, hint };
};
export const contactCopy = {
  'zh-CN': {
    ...asAtSignup('zh-CN'),
    open: '查看或更换',
    rule: '只能换成别人或者别的号码，不能留空。换了以后，值班的人看得到是什么时候换的，看不到以前是谁。',
    changed: '上次更换：{date}',
    check: 'Momo 用备份恢复过数据，这里可能变回了以前的联系人。请看看对不对，不对就改，再点「保存」。',
    told: '我已经告诉对方，并征得同意',
    save: '保存',
    saving: '正在保存…',
    saved: '紧急联系人已经保存。',
    close: '关闭',
    errors: {
      invalid: '没有保存，原来的联系人没有变。请检查姓名和电话，电话只写数字，可以带空格、短横线和开头的加号。',
      unavailable: '不确定保存成功没有。请检查连接，再点一次「保存」。',
      missed: '现在读不到紧急联系人。请检查连接，再打开一次。'
    },
    // On the chat page, and in the app above the conversations, until the person has looked at it.
    reminder: {
      text: 'Momo 用备份恢复过数据，你的紧急联系人可能变回了以前的。请核对一下。',
      open: '去核对',
      later: '以后再说'
    }
  },
  en: {
    ...asAtSignup('en'),
    open: 'View or replace',
    rule: 'You can name somebody else or another number, but not leave it empty. The person on duty then sees when it was replaced, but not who it was before.',
    changed: 'Last replaced: {date}',
    check:
      'Momo’s data was restored from a backup, so this may be an earlier contact again. Check it, correct it if it is wrong, and press “Save”.',
    told: 'I have told them and they agreed',
    save: 'Save',
    saving: 'Saving…',
    saved: 'The emergency contact was saved.',
    close: 'Close',
    errors: {
      invalid:
        'Not saved, the contact is still the one from before. Check the name and the phone number: digits only, with spaces, hyphens and a leading plus if you like.',
      unavailable: 'Not sure whether that was saved. Check the connection and press “Save” again.',
      missed: 'The emergency contact cannot be read right now. Check the connection and open it again.'
    },
    reminder: {
      text: 'Momo’s data was restored from a backup, so your emergency contact may be an earlier one again. Please check it.',
      open: 'Check it',
      later: 'Later'
    }
  }
};
