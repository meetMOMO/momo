import type { VoiceEnd, VoiceProblem } from '@meetmomo/momo-contract/voice';
import { devicesCopy, phoneNames, protectionWording, uiWording, type UiLanguage } from '@meetmomo/momo-wording';

// What only the app says (MOMO-US-611, 612). Everything the page says too lives in packages/wording.
export type AppCopy = {
  failures: Record<
    | 'offline'
    | 'busy'
    | 'device'
    | 'refused'
    | 'signed_out'
    | 'wrong_password'
    | 'not_found'
    | 'changed'
    | 'removed'
    | 'too_long'
    | 'too_many'
    | 'limit_reached'
    | 'app_outdated'
    | 'new_password_needed'
    | 'notice_needed',
    string
  >;
  outdated: { title: string; text: string };
  broken: { title: string; text: string };
  unsent: string;
  // No clear answer to a change, so it may have been made.
  unconfirmed: string;
  // Above a note that was written on the web page.
  feedbackNote: string;
  retry: string;
  remove: string;
  receivers: {
    title: string;
    reply: (service: string) => string;
    input: (service: string) => string;
    speech: (service: string) => string;
    more: string;
  };
  loginIntro: string;
  // Logged out on the phone, while the server gave no answer or not the one that counts.
  untold: string;
  // Where a temporary password is taken.
  openPage: string;
  // What reads differently from the page's signup (MOMO-US-615).
  signup: {
    outdated: string;
    noticeChanged: string;
    birthDate: string;
    apple: { title: string; intro: string; invalid: string; refused: string };
  };
  // A server whose interface for phones has no emergency contact yet (MOMO-US-404). `noPage`: whoever came with Apple has no
  // password for the web page.
  contact: { absent: string; page: string; noPage: string };
  // An account that came with Apple.
  apple: {
    failures: Record<'signup_needed' | 'apple_refused' | 'apple_unavailable', string>;
    account: (name: string) => string;
    deletion: { ask: string; unconfirmed: string; without: string };
    byHand: string;
  };
  // The page about the Apple Watch (MOMO-US-609). What is wrong with the watch has codes of its own, so that nobody looks
  // for it on the phone.
  watch: {
    title: string;
    missing: { title: string; text: string };
    signedOut: { title: string; text: string };
    signedIn: { title: string; text: string };
    other: { title: (name: string) => string; text: string };
    away: string;
    signIn: string;
    replace: string;
    signOut: string;
    confirm: string;
    failures: Record<
      | 'watch_away'
      | 'watch_silent'
      | 'watch_offline'
      | 'watch_other_server'
      | 'watch_app_outdated'
      | 'watch_too_many'
      | 'watch_server_outdated'
      | 'watch_failed',
      string
    >;
  };
  reconnecting: string;
  removed: string;
  settings: string;
  back: string;
  from: (name: string) => string;
  version: (version: string) => string;
  clientName: Record<'ios' | 'android', string>;
  systemSettings: string;
  microphone: { label: string; on: string; off: string; ask: string };
  // The same switch as on the page and the watch. Of the phone it only reaches the calls.
  speech: { label: string; hint: (receiver?: string) => string };
  // The page for the name, the introduction, the style and the voice. `changed`: saved somewhere else meanwhile. `gone`:
  // the service does not offer the voice, or does not answer. `silent`: the voice was changed, and reading aloud went off.
  agent: { changed: string; restart: string; voices: string; sample: string; gone: string; silent: string };
  // Bluetooth on this phone, for the round display (MOMO-US-627). `oldAndroid`: why the system asks for the location.
  // `failed`: the system did not search, which Android does after a few searches in a row.
  display: { unsupported: string; failed: string; oldAndroid: string; location: string };
  deleteAll: string;
  deleted: { title: string; text: string; again: string };
  exportWait: string;
  exportShare: string;
  confirm: string;
  call: {
    start: string;
    title: string;
    intro: (receiver?: string) => string[];
    agree: string;
    unavailable: string;
    denied: string;
    phases: Record<'connecting' | 'listening' | 'thinking' | 'speaking' | 'reconnecting' | 'paused', string>;
    speakerOff: string;
    you: string;
    enough: string;
    pause: string;
    resume: string;
    hangUp: string;
    again: string;
    close: string;
    // Nobody knows whether something was said while the connection was gone, so it does not say so.
    sayAgain: string;
    problems: Record<VoiceProblem | 'lost' | 'unsure', string>;
    ends: Record<VoiceEnd | 'offline' | 'microphone', string>;
  };
};

export const appCopy: Record<UiLanguage, AppCopy> = {
  'zh-CN': {
    failures: {
      offline: '连不上服务器。请检查网络，再试一次。',
      busy: '服务器正忙，过一会儿再试。',
      device: '这台手机上出了点问题，没有成功。请关掉 App 重新打开，再试一次。',
      refused: '没有成功。请更新 App，或者在网页上操作。',
      signed_out: '登录已经失效，请重新登录。',
      wrong_password: '账号或口令不对。',
      not_found: '没有找到，可能已经删除了。',
      changed: '别处刚改过，请核对以后再试。',
      removed: '这条消息已经删除，不能再发。',
      too_long: '内容太长了，请缩短一点。',
      too_many: '太频繁了，过 15 分钟再试。',
      limit_reached: '今天的次数用完了，请明天再来。',
      app_outdated: '这个版本太旧了，请更新。',
      new_password_needed: '这是临时口令。请先用浏览器打开 Momo 的网页登录，设好新口令，再回来登录。',
      notice_needed: '说明更新了。请回到会话列表，看过新的说明并同意，再继续聊天。'
    },
    outdated: {
      title: '请更新 App',
      text: '这个版本已经不能用了。请安装新版，你的对话和记忆都在服务器上，不会丢。给你发安装包的人有新版本。'
    },
    broken: {
      title: '这一页出了点问题',
      text: '你的对话和记忆都在服务器上，不会丢。请再试一次，还不行就关掉 App 重新打开。'
    },
    unsent: '没发出去，字还在下面。再点一次发送，不会发成两条。',
    unconfirmed: '没能确认结果，可能已经成功，也可能没有。请看一下现在的内容，没有变就再试一次。',
    feedbackNote: '你写的说明',
    retry: '再试一次',
    remove: phoneNames['zh-CN'].remove,
    receivers: {
      title: '你的内容会发给谁',
      reply: service => `${service}：写回复。你的消息、最近几轮对话和用得上的记忆会发给它。`,
      input: service => `${service}：把你说的话转成文字。只在你通话时，录音会发给它。`,
      speech: service => `${service}：把回复念出来。只在你打开朗读以后，回复的文字会发给它。`,
      more: '外部服务会按自己的规则保留收到的内容，Momo 删不掉那一份。'
    },
    loginIntro: '账号、对话和记忆都存在 Momo 的服务器上，这台手机不保存聊天内容。',
    untold: `这台手机已经退出，但服务器没有确认，那边的这次登录可能还在。可以在别的设备上，或者重新登录以后，到「${devicesCopy['zh-CN'].title}」里停用它。`,
    openPage: '用浏览器打开 Momo 的网页',
    signup: {
      outdated: '要注册新账号，请先更新 App。',
      noticeChanged: '说明刚刚更新过。请更新 App，看过新的说明并同意。',
      birthDate: '年月日共 8 位数字，例如 1990-05-06。',
      apple: {
        title: '通过 Apple 注册',
        intro: 'Apple 已经确认是你，不用再设账号名和口令。我们没有要你的姓名和邮箱。Momo 只向成年人开放。',
        invalid: '请检查填写的内容：出生日期和联系电话。',
        refused: 'Apple 的确认已经过期。请再点一次注册，Apple 会重新问你。'
      }
    },
    contact: {
      absent: '这台服务器还不能让手机查看或更换紧急联系人。',
      page: `请用浏览器打开 Momo 的网页，登录后到「${protectionWording.table['zh-CN'].entry}」里查看或更换。`,
      noPage: '网页要用口令登录，你的账号没有口令，要等服务器更新以后再来这里。'
    },
    apple: {
      failures: {
        signup_needed: '这个 Apple 账户还没有注册过 Momo，现在也没有开放注册。',
        apple_refused: '没能用 Apple 登录。请再试一次，还不行就联系给你开通 Momo 的人。',
        apple_unavailable: 'Apple 那边没有成功。请确认这台手机已经登录 Apple 账户，再试一次。'
      },
      account: name => `你通过 Apple 登录，没有口令。联系工作人员时，请报这个账号名：${name}`,
      deletion: {
        ask: '点确认后，Apple 会请你再确认一次，用来停止 Momo 使用你的 Apple 账户。',
        unconfirmed: 'Apple 那一步没有完成，所以还什么都没有删。可以再试一次，也可以不经过 Apple 直接删除。',
        without: '不经过 Apple，直接删除'
      },
      byHand:
        'Apple 那边还留着你用过 Momo 的记录，这里取消不了。请打开系统的「设置」，点最上面你的姓名，再点「通过 Apple 登录」，选 Momo，然后点「删除」。'
    },
    watch: {
      title: 'Apple Watch',
      missing: {
        title: '手表上还没有 Momo',
        text: '打开 iPhone 上的「Watch」App，往下找到 Momo，点「安装」。装好以后回到这里。'
      },
      signedOut: {
        title: '手表还没登录',
        text: '用这台手机上的账号登录手表，不用在手表上输口令。登录以后，手机不在身边手表也能用。'
      },
      signedIn: {
        title: '手表已登录',
        text: '手机不在身边也能用。手表不在旁边时也可以在这里退出，它下次联网就会回到登录页。'
      },
      other: {
        title: name => `手表上登录的是另一个账号：${name}`,
        text: '换成这台手机上的账号，手表上原来的登录会先退出。那个账号的对话都在服务器上，不会丢。'
      },
      away: '在手表上打开 Momo，让屏幕亮着，这里的按钮就能点了。',
      signIn: '登录手表',
      replace: '换成这个账号',
      signOut: '退出手表上的登录',
      confirm: '确认退出',
      failures: {
        watch_away: '没有连上手表。请让手表靠近手机，在手表上打开 Momo，再试一次。',
        watch_silent:
          '手表没有回答，可能还在处理。请在手表上打开 Momo，再看这一页上写的是不是你要的账号。不是就再试一次。',
        watch_offline: '手表连不上服务器。请检查手表的网络，再试一次。',
        watch_other_server: '手表和手机上的 Momo 连的不是同一台服务器，不能一起用。请把两边都更新到同一个版本。',
        watch_app_outdated: '手表上的 Momo 太旧了。请等手表更新完，再试一次。',
        watch_too_many: '试的次数太多了。请过 15 分钟再试。有口令的账号，也可以直接在手表上登录。',
        watch_server_outdated:
          '这台服务器还不能让手机帮手表登录。有口令的账号可以直接在手表上登录，通过 Apple 注册的要等服务器更新。',
        watch_failed: '手表没有登录成功。请关掉手表上的 Momo 重新打开，再试一次。'
      }
    },
    reconnecting: '网络断了，正在重连…',
    removed: '这个会话已经删除。',
    settings: phoneNames['zh-CN'].settings,
    back: '返回',
    from: name => `从${name}开始`,
    version: version => `版本 ${version}`,
    clientName: { ios: 'iPhone', android: '安卓手机' },
    systemSettings: '打开系统设置',
    microphone: {
      label: '麦克风（系统权限）',
      on: '系统已允许。只在通话时使用。',
      off: '系统没有允许，现在不能通话。要在系统设置里打开。',
      ask: '还没有问过。第一次通话时系统会问你。'
    },
    speech: {
      label: '把回复念出来',
      hint: receiver =>
        `在手机上只管通话，打字聊天不会念。网页、手表和小智设备也用这个开关。${receiver ? `打开后，回复的文字会发给 ${receiver} 变成声音。` : ''}关掉后只显示文字。`
    },
    agent: {
      changed: '别处刚改过这些，现在不能直接保存。你写的还在，想留下就先复制。',
      restart: '换成现在保存的',
      voices: '都是 AI 合成的声音。',
      sample: `想先听一听，可以在网页的「${uiWording.table['zh-CN'].agentSettings}」里试听。`,
      gone: '这个音色现在用不了，还是用原来的。可以选别的，或者过一会儿再试。',
      silent: '音色换好了，但朗读现在关着。想听，就到「设置」里重新打开「把回复念出来」。'
    },
    display: {
      unsupported: '这台手机不能用蓝牙设置圆屏。',
      failed: '手机这次没有开始搜索。请等半分钟再搜。',
      oldAndroid: '在安卓 11 和更早的手机上，系统把搜索蓝牙算作「位置」权限，所以会这样问。Momo 不读取你的位置。',
      location: '这台手机要先打开系统的定位开关，才搜得到圆屏。Momo 不读取你的位置，设置完可以关掉。'
    },
    deleteAll: phoneNames['zh-CN'].deleteAll,
    deleted: {
      title: '正在删除',
      text: '这台手机上的内容已经清空，其他手机、网页和小智设备也已经断开。下面是删除的进度，凭证存在这台手机里，随时可以回来看。',
      again: '回到登录'
    },
    exportWait: '正在准备，通常要几秒到一分钟…',
    exportShare: '保存或分享',
    confirm: '确认',
    call: {
      start: '通话',
      title: '和 Momo 通话',
      intro: receiver => [
        receiver
          ? `你说的话会录下来，发给${receiver}转成文字，也可能听出你的语气，用来回得更合适。录音和语气都不保存。`
          : '你说的话会录下来，由 Momo 自己的服务转成文字，也可能听出你的语气，用来回得更合适。录音和语气都不保存。',
        '说完停一下就会自动发送，不用按按钮。',
        '接通以后麦克风一直开着，锁屏和切到别的 App 时也是，直到你挂断。',
        '对面是 AI，不是真人。'
      ],
      agree: '同意并接通',
      unavailable: '这台服务器现在不能通话，请打字聊天。',
      denied: '系统没有允许使用麦克风，所以不能通话，打字不受影响。想打开，请到系统设置里允许。',
      phases: {
        connecting: '正在接通…',
        listening: '在听',
        thinking: '在想',
        speaking: '在说',
        reconnecting: '网络不好，正在重连…',
        paused: '已暂停，没有在录音'
      },
      speakerOff: '没有打开朗读，回复只显示文字。',
      you: '你说',
      enough: '别念了',
      pause: '暂停',
      resume: '继续',
      hangUp: '挂断',
      again: '重新接通',
      close: '回到聊天',
      sayAgain: '刚才断开了一下。要是没有收到回答，请再说一次。',
      problems: {
        no_speech: '没有听清，请再说一次。',
        too_long: '一口气说太长了，请分开说。',
        text_too_long: '这段话太长，请分开说。',
        too_fast: '请等我回答完再说。',
        transcription_failed: '没能听出来，请再说一次。',
        transcription_limit: '今天能听的次数用完了，请明天再来，或者打字。',
        not_sent: '这句没发出去，请再说一次。',
        notice_needed: '说明更新了，这句没发出去。请挂断，回到会话列表，看过新的说明并同意。',
        no_reply: '这句已经收到，但没能回答。请到聊天里看。',
        speech_off: '没有打开朗读，请看文字。',
        speech_limit: '今天朗读的额度用完了，请看文字。',
        speech_failed: '声音中断了，请看文字。',
        lost: '断线前那句没发出去，请再说一次。',
        unsure: '不确定最后一句发出去没有，请到聊天里看。'
      },
      ends: {
        hangup: '已挂断。',
        elsewhere: '在另一台设备上接通了，这边已经挂断。',
        idle: '好一会儿没有人说话，已经挂断。',
        call_ended: '断开太久，通话已经结束。',
        flood: '声音出了问题，通话已经结束。',
        shutdown: '服务正在更新，过一会儿再接通。',
        recording_unavailable: '这台服务器现在不能通话，请打字聊天。',
        recording_consent: '转文字的服务换了，请重新看说明再接通。',
        not_found: '这个会话已经删除。',
        invalid_request: '没能接通。请更新 App 再试。',
        signed_out: '登录已经失效，请重新登录。',
        app_outdated: '这个版本太旧了，请更新。',
        too_many: '接通太频繁，请一分钟后再试。',
        busy: '现在太忙，过一会儿再接通。',
        offline: '连不上服务器。请检查网络，再接通一次。',
        microphone: '麦克风用不了。可能有别的 App 在用，或者系统没有允许。'
      }
    }
  },
  en: {
    failures: {
      offline: 'Cannot reach the server. Check your connection and try again.',
      busy: 'The server is busy. Try again in a while.',
      device: 'Something went wrong on this phone. Close the app, open it again and try once more.',
      refused: 'That did not work. Update the app, or do it on the page.',
      signed_out: 'Your login has ended. Please log in again.',
      wrong_password: 'The account or the password is wrong.',
      not_found: 'Not found. It may have been deleted.',
      changed: 'This was just changed somewhere else. Check it and try again.',
      removed: 'This message was deleted and cannot be sent again.',
      too_long: 'This is too long. Please shorten it.',
      too_many: 'Too many attempts. Try again in 15 minutes.',
      limit_reached: 'That is all for today. Please come back tomorrow.',
      app_outdated: 'This version is too old. Please update.',
      new_password_needed:
        'This is a temporary password. Open Momo in a browser, log in there and choose a new password, then come back.',
      notice_needed:
        'The notice has changed. Go back to the conversations, read the new one and agree to it before you go on.'
    },
    outdated: {
      title: 'Please update the app',
      text: 'This version no longer works. Install the new one. Your conversations and memory are on the server and stay there. Whoever sent you the app has the new version.'
    },
    broken: {
      title: 'Something went wrong on this page',
      text: 'Your conversations and memory are safe on the server. Try again. If it happens again, close the app and open it once more.'
    },
    unsent: 'Not sent. Your text is still below. Tap Send again, it will not be sent twice.',
    unconfirmed:
      'The result could not be confirmed. It may have worked, or not. Look at what is there now, and try again if nothing has changed.',
    feedbackNote: 'Your note',
    retry: 'Try again',
    remove: phoneNames.en.remove,
    receivers: {
      title: 'Who gets what you write and say',
      reply: service =>
        `${service} writes the replies. It receives your messages, the last few turns and any memory that applies.`,
      input: service => `${service} turns what you say into text. It receives recordings, and only during your calls.`,
      speech: service =>
        `${service} reads replies aloud. It receives the text of replies, and only once you turn reading aloud on.`,
      more: 'Outside services keep what they receive under their own rules, and Momo cannot delete that copy.'
    },
    loginIntro: 'Your account, conversations and memory are on Momo’s server. This phone keeps none of the chat.',
    untold: `This phone is logged out, but the server did not confirm it, so this login may still be active there. You can stop it under “${devicesCopy.en.title}” on another device, or after you log in again.`,
    openPage: 'Open Momo in the browser',
    signup: {
      outdated: 'To create a new account, please update the app first.',
      noticeChanged: 'The notice has just been updated. Update the app, then read the new one and agree to it.',
      // Followed by why it is asked.
      birthDate: 'Eight digits: year, month, day. For example 1990-05-06. ',
      apple: {
        title: 'Sign up with Apple',
        intro:
          'Apple has confirmed that it is you, so there is no account name or password to choose. We did not ask for your name or email address. Momo is open only to adults.',
        invalid: 'Check what you entered: the date of birth and the phone number.',
        refused: 'Apple’s confirmation has expired. Tap Sign up again and Apple will ask you once more.'
      }
    },
    contact: {
      absent: 'This server cannot show or replace your emergency contact on the phone yet.',
      page: `Open Momo in the browser, log in there and look under “${protectionWording.table.en.entry}”.`,
      noPage:
        'The web page needs a password and your account has none, so this has to wait until the server is updated.'
    },
    apple: {
      failures: {
        signup_needed: 'This Apple Account has not signed up for Momo, and signup is not open right now.',
        apple_refused: 'Could not sign in with Apple. Try again. If it keeps failing, ask whoever gave you Momo.',
        apple_unavailable:
          'That did not work with Apple. Check that this phone is signed in to an Apple Account, then try again.'
      },
      account: name =>
        `You sign in with Apple, so there is no password. If you contact staff, give them this account name: ${name}`,
      deletion: {
        ask: 'After you confirm, Apple asks you once more. That stops Momo from using your Apple Account.',
        unconfirmed:
          'The step with Apple was not completed, so nothing has been deleted yet. Try again, or delete without Apple.',
        without: 'Delete without Apple'
      },
      byHand:
        'Apple still lists Momo as an app you used, and that cannot be undone from here. Open the Settings app, tap your name at the top, tap Sign in with Apple, choose Momo and tap Delete.'
    },
    watch: {
      title: 'Apple Watch',
      missing: {
        title: 'Momo is not on your watch yet',
        text: 'Open the Watch app on this iPhone, scroll down to Momo and tap Install. Then come back here.'
      },
      signedOut: {
        title: 'Your watch is not logged in',
        text: 'Log in the watch with the account on this phone. No password is typed on the watch, and afterwards it works without the phone nearby.'
      },
      signedIn: {
        title: 'Your watch is logged in',
        text: 'It works without the phone nearby. You can log it out from here even when it is somewhere else. It then goes back to the login page the next time it is online.'
      },
      other: {
        title: name => `Your watch is logged in to another account: ${name}`,
        text: 'If you switch to the account on this phone, the watch logs out of the other one first. Its conversations are on the server and stay there.'
      },
      away: 'Open Momo on your watch and keep the screen on. Then you can tap the button here.',
      signIn: 'Log in the watch',
      replace: 'Switch to this account',
      signOut: 'Log out the watch',
      confirm: 'Confirm logout',
      failures: {
        watch_away: 'Could not reach the watch. Keep it near the phone, open Momo on it and try again.',
        watch_silent:
          'The watch did not answer. It may still be working on it. Open Momo on the watch, then check on this page which account it is logged in to. If that is not what you wanted, try again.',
        watch_offline: 'The watch cannot reach the server. Check its connection and try again.',
        watch_other_server:
          'Momo on the watch and Momo on the phone use different servers, so they cannot work together. Update both to the same version.',
        watch_app_outdated: 'Momo on the watch is too old. Wait for the watch to update and try again.',
        watch_too_many:
          'Too many tries. Wait 15 minutes. An account that has a password can also log in on the watch itself.',
        watch_server_outdated:
          'This server cannot log in the watch from the phone yet. An account with a password can log in on the watch itself. One made with Apple has to wait until the server is updated.',
        watch_failed: 'The watch could not log in. Close Momo on the watch, open it again and try once more.'
      }
    },
    reconnecting: 'Connection lost. Reconnecting…',
    removed: 'This conversation was deleted.',
    settings: phoneNames.en.settings,
    back: 'Back',
    from: name => `Started on ${name}`,
    version: version => `Version ${version}`,
    clientName: { ios: 'iPhone', android: 'Android phone' },
    systemSettings: 'Open system settings',
    microphone: {
      label: 'Microphone (system permission)',
      on: 'Allowed by the system. Used during calls only.',
      off: 'Not allowed by the system, so calls do not work. Turn it on in the system settings.',
      ask: 'Not asked yet. The system asks on your first call.'
    },
    speech: {
      label: 'Read replies aloud',
      hint: receiver =>
        `On the phone this is for voice calls. Replies in a typed chat are not read. The web page, the watch and Xiaozhi devices use the same switch.${receiver ? ` When on, the text of replies is sent to ${receiver} to be turned into sound.` : ''} When off, replies are only shown.`
    },
    agent: {
      changed:
        'This was just changed somewhere else, so it cannot be saved as it is. Your text is still here. Copy it if you want to keep it.',
      restart: 'Show what is saved now',
      voices: 'All voices are AI-generated.',
      sample: `To listen to them first, open “${uiWording.table.en.agentSettings}” on the web page.`,
      gone: 'This voice cannot be used right now, so the one from before stays. Pick another one, or try again later.',
      silent:
        'The voice was changed, but reading aloud is now off. To hear replies, turn on “Read replies aloud” again in “Settings”.'
    },
    display: {
      unsupported: 'This phone cannot set up a round display over Bluetooth.',
      failed: 'The phone did not start searching. Wait half a minute and search again.',
      oldAndroid:
        'Android 11 and older count a search over Bluetooth as location, so that is what the system asks for. Momo does not read your location.',
      location:
        'On this phone, location has to be switched on in the system before a display can be found. Momo does not read your location, and you can switch it off again afterwards.'
    },
    deleteAll: phoneNames.en.deleteAll,
    deleted: {
      title: 'Deleting',
      text: 'This phone has been cleared, and other phones, pages and devices are disconnected. Below is how far the deletion is. The receipt is kept on this phone, so you can come back to it.',
      again: 'Back to login'
    },
    exportWait: 'Preparing. This usually takes between a few seconds and a minute…',
    exportShare: 'Save or share',
    confirm: 'Confirm',
    call: {
      start: 'Call',
      title: 'Talk with Momo',
      intro: receiver => [
        receiver
          ? `What you say is recorded and sent to ${receiver} to be turned into text. It may also tell your tone of voice, for a more fitting reply. The recording and the tone are not kept.`
          : 'What you say is recorded and turned into text by Momo’s own service. It may also tell your tone of voice, for a more fitting reply. The recording and the tone are not kept.',
        'Pause after a sentence and it is sent by itself. There is no button to press.',
        'The microphone stays on until you hang up, also while the phone is locked or you use another app.',
        'You are talking to an AI, not a person.'
      ],
      agree: 'Agree and call',
      unavailable: 'This server cannot take calls now. Please type instead.',
      denied:
        'The system does not allow the microphone, so calls do not work. Typing still does. To change this, allow it in the system settings.',
      phases: {
        connecting: 'Connecting…',
        listening: 'Listening',
        thinking: 'Thinking',
        speaking: 'Speaking',
        reconnecting: 'Bad connection. Reconnecting…',
        paused: 'Paused, not recording'
      },
      speakerOff: 'Reading aloud is off, so replies are only shown.',
      you: 'You said',
      enough: 'Stop reading',
      pause: 'Pause',
      resume: 'Continue',
      hangUp: 'Hang up',
      again: 'Call again',
      close: 'Back to the chat',
      sayAgain: 'The connection dropped for a moment. If you got no answer, please say it again.',
      problems: {
        no_speech: 'I did not catch that. Please say it again.',
        too_long: 'That was very long. Please say it in parts.',
        text_too_long: 'That was too long. Please say it in parts.',
        too_fast: 'Please wait until I have answered.',
        transcription_failed: 'I could not make that out. Please say it again.',
        transcription_limit: 'No more listening today. Come back tomorrow, or type.',
        not_sent: 'That was not sent. Please say it again.',
        notice_needed:
          'The notice has changed, and that was not sent. Hang up, go back to the conversations, read the new one and agree to it.',
        no_reply: 'I got that but could not answer. See the chat.',
        speech_off: 'Reading aloud is off. Please read the text.',
        speech_limit: 'No more reading aloud today. Please read the text.',
        speech_failed: 'The sound stopped early. Please read the text.',
        lost: 'What you said before the connection broke was not sent. Please say it again.',
        unsure: 'It is not certain that your last sentence was sent. See the chat.'
      },
      ends: {
        hangup: 'You hung up.',
        elsewhere: 'Connected on another device, so this call has ended.',
        idle: 'Nobody spoke for a while, so the call has ended.',
        call_ended: 'The connection was gone for too long. The call has ended.',
        flood: 'Something is wrong with the sound. The call has ended.',
        shutdown: 'Momo is being updated. Call again in a while.',
        recording_unavailable: 'This server cannot take calls now. Please type instead.',
        recording_consent: 'Another service turns speech into text now. Read the notes again before you call.',
        not_found: 'This conversation was deleted.',
        invalid_request: 'Could not connect. Update the app and try again.',
        signed_out: 'Your login has ended. Please log in again.',
        app_outdated: 'This version is too old. Please update.',
        too_many: 'Too many calls. Try again in a minute.',
        busy: 'Too busy right now. Call again in a while.',
        offline: 'Cannot reach the server. Check your connection and call again.',
        microphone: 'The microphone does not work. Another app may be using it, or the system does not allow it.'
      }
    }
  }
};
