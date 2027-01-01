import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  accountWording,
  devicesCopy,
  onServer,
  protectionWording,
  serviceNames,
  uiWording,
  watchNotice
} from '../../packages/wording/dist/index.js';
import { stopAppeals } from '../../packages/contract/dist/index.js';
import { appCopy } from '../mobile/src/copy.ts';

// What the watch says (MOMO-US-606). The page and the phone say most of it too, so it is written down once, in
// packages/wording and the phone's copy, and put into a file the watch can read. `node apps/watch/wording.mjs` writes
// it, and a test of the phone app fails while the file is older than its sources.
const own = {
  'zh-CN': {
    account: '账号',
    password: '口令',
    login: '登录',
    loginFromPhone: '在 iPhone 上打开 Momo，到「{settings} › Apple Watch」里点登录。也可以在下面输入账号和口令。',
    loginIntro: '用已有的账号登录。手表不保存聊天内容。',
    say: '说点什么',
    elsewhere: '第一次用时，请先在手机或网页上看完说明，选好 Momo 能记住什么。也可以先不记，直接聊。',
    skip: '先不记，直接聊',
    agree: '说明更新了。请先在手机或网页上看过并同意，再回来聊。',
    appeal: '判断错了可以申诉，请到手机或网页上提交。',
    recheck: '我弄好了',
    resume: '重新生成',
    speak: '念出来',
    quiet: '别念了',
    logout: '退出登录',
    device: '手表上出了点问题，没有成功。请关掉 App 重新打开，再试一次。'
  },
  en: {
    account: 'Account',
    password: 'Password',
    login: 'Log in',
    loginFromPhone:
      'On your iPhone, open Momo and log in the watch under {settings} › Apple Watch. Or type your account below.',
    loginIntro: 'Log in with the account you have. The watch keeps no conversation.',
    say: 'Say something',
    elsewhere:
      'Before the first chat, read the explanation on your phone or the web page and choose what Momo may remember. Or chat now and have nothing remembered.',
    skip: 'Chat, remember nothing',
    agree: 'The notice has changed. Read it and agree on your phone or the web page, then come back.',
    appeal: 'If that is wrong, you can appeal on your phone or the web page.',
    recheck: 'Done, check again',
    resume: 'Generate again',
    speak: 'Read aloud',
    quiet: 'Stop reading',
    logout: 'Log out',
    device: 'Something went wrong on the watch. Close the app, open it again and try once more.'
  }
};

export function watchWording() {
  const languages = Object.keys(own).map(language => {
    const { device, loginFromPhone, ...words } = own[language];
    const [phone, ui] = [appCopy[language], onServer(uiWording)[language]];
    const protection = onServer(protectionWording)[language];
    const { more, reply, speech, title } = phone.receivers;
    return [
      language,
      {
        ...words,
        // The way to it, as the phone's own pages call it (MOMO-US-609).
        loginFromPhone: loginFromPhone.replace('{settings}', phone.settings),
        // The line that is always there, by whether staff can read along. Until the server has said so, the first one.
        notice: { unknown: protection.notice, staff: watchNotice(language, true), cases: watchNotice(language, false) },
        // There is no notice to agree to on the watch.
        failures: { ...phone.failures, device, notice_needed: words.agree },
        outdated: phone.outdated,
        expired: onServer(accountWording)[language].expired,
        receivers: { title, reply: reply('{service}'), speech: speech('{service}'), more },
        services: serviceNames[language],
        clients: devicesCopy[language].clients,
        from: phone.from('{name}'),
        rest: protection.rest,
        // Why no replies are written (MOMO-US-013, 510), and whether that can be appealed.
        stopped: Object.fromEntries(
          Object.entries(stopAppeals).map(([why, about]) => [why, { text: protection.stopped[why], appeal: !!about }])
        ),
        unsaved: ui.unsavedNotice,
        unsent: phone.unsent,
        reconnecting: phone.reconnecting,
        removed: phone.removed,
        settings: phone.settings,
        retry: phone.retry,
        version: phone.version('{version}'),
        conversations: ui.conversations,
        newConversation: ui.newConversation,
        empty: ui.emptyTitle,
        sending: ui.sending,
        processing: ui.processing,
        paused: ui.paused,
        stop: ui.stop
      }
    ];
  });
  return `${JSON.stringify(Object.fromEntries(languages), undefined, 2)}\n`;
}
export const wordingFile = join(import.meta.dirname, 'Core/Sources/MomoCore/Resources/wording.json');
export const written = () => readFileSync(wordingFile, 'utf8');
if (import.meta.main) writeFileSync(wordingFile, watchWording());
