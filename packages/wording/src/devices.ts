import type { UiLanguage } from './language.js';
// Wording for logins and xiaozhi devices (MOMO-US-601, 621, 624). Plain data, so a test can compare both languages.
type Copy = {
  open: string;
  title: string;
  intro: string;
  close: string;
  loading: string;
  clients: Record<'web' | 'ios' | 'android' | 'device', string>;
  current: string;
  lastUsed: (time: string) => string;
  rename: string;
  name: string;
  save: string;
  cancel: string;
  stop: string;
  unlink: string;
  confirmStop: string;
  confirmUnlink: string;
  // The question before it, which says what stops working.
  stopTitle: (name: string) => string;
  stopText: string;
  unlinkTitle: (name: string) => string;
  unlinkText: string;
  recall: string;
  recallHint: string;
  remember: string;
  rememberHint: string;
  memoryOff: string;
  outdated: (receiver: string) => string;
  agree: string;
  link: {
    title: string;
    trial: string;
    closed: string;
    steps: string[];
    address: string;
    code: string;
    name: string;
    namePlaceholder: string;
    // What the user agrees to. `receiver` is who gets the recordings.
    terms: (receiver: string | undefined) => string[];
    agree: string;
    submit: string;
    linking: string;
    done: string;
  };
  errors: { load: string; code: string; receiver: string; limited: string; memory: string; unavailable: string };
};

export const devicesCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    open: '设备与登录',
    title: '设备与登录',
    intro: '登录了这个账号的网页、手机和小智设备都在这里。不认识的可以停用，停用后几秒内就用不了了。',
    close: '关闭',
    loading: '正在读取…',
    clients: { web: '网页', ios: 'iPhone', android: '安卓手机', device: '小智设备' },
    current: '正在使用',
    lastUsed: time => `上次使用：${time}`,
    rename: '改名',
    name: '名称',
    save: '保存',
    cancel: '取消',
    stop: '停用',
    unlink: '解绑',
    confirmStop: '确认停用',
    confirmUnlink: '确认解绑',
    stopTitle: name => `停用「${name}」？`,
    stopText: '几秒内它就用不了了。想再用，要重新登录。',
    unlinkTitle: name => `解绑「${name}」？`,
    unlinkText: '几秒内它就用不了了。想再用，要重新绑定。',
    recall: '可以说我的私事',
    recallHint: '打开后，它会用你的记忆回答，旁边的人也能问出来。',
    remember: '可以记新的事',
    rememberHint: '打开后，它听到的事先放进待确认，你同意了才会记住。',
    memoryOff: '长期记忆关着，这两项打不开。',
    outdated: receiver => `现在录音会发给${receiver}，和你当时同意的不一样。重新同意之前，它不会听。`,
    agree: '同意并继续使用',
    link: {
      title: '绑定小智设备',
      trial: '试用阶段：只能用虚构账号绑定，不要说真实的个人信息。',
      closed: '这台服务器还没有开放小智设备。',
      steps: [
        '让设备连上 Wi-Fi。配网时打开「高级选项」，把 OTA 地址改成下面这个。',
        '设备重启后会显示并念出六位数字。',
        '在这里填上数字，给它起个名字。'
      ],
      address: 'OTA 地址',
      code: '六位数字',
      name: '给设备起个名字',
      namePlaceholder: '例如：客厅',
      terms: receiver => [
        receiver
          ? `你说话的录音会发给${receiver}转成文字，也可能听出你的语气，用来回得更合适。录音和语气都不会保存。`
          : '你说话的录音由 Momo 自己的服务转成文字，也可能听出你的语气，用来回得更合适。录音和语气都不会保存。',
        '它也会录到旁边的人，请先告诉家里人。',
        '它分不清是谁在说话，所以默认不记新的事，也不说你的私事。',
        '即使没开朗读，求助提示和安全提示也会念出来。',
        '只给成年人使用。'
      ],
      agree: '我知道了，并且已经告诉家里人',
      submit: '绑定',
      linking: '正在绑定…',
      done: '绑定好了，设备几秒内就能用。'
    },
    errors: {
      load: '读取失败，请检查连接后重试。',
      code: '数字不对或已经过期。请看设备上现在显示的六位数字。',
      receiver: '接收录音的服务刚刚变了，请重新看一遍说明。',
      limited: '试错次数太多，请 15 分钟后再试。',
      memory: '长期记忆关着，先到「记忆与数据」里打开。',
      unavailable: '暂时做不了，请检查连接后重试。'
    }
  },
  en: {
    open: 'Devices & logins',
    title: 'Devices and logins',
    intro:
      'Every page, phone and xiaozhi device logged in to this account. Stop any you don’t recognize; it ends within seconds.',
    close: 'Close',
    loading: 'Loading…',
    clients: { web: 'Web page', ios: 'iPhone', android: 'Android phone', device: 'Xiaozhi device' },
    current: 'In use now',
    lastUsed: time => `Last used: ${time}`,
    rename: 'Rename',
    name: 'Name',
    save: 'Save',
    cancel: 'Cancel',
    stop: 'Stop',
    unlink: 'Unlink',
    confirmStop: 'Stop it now',
    confirmUnlink: 'Unlink it now',
    stopTitle: name => `Stop “${name}”?`,
    stopText: 'It stops working within a few seconds. To use it again, log in on it again.',
    unlinkTitle: name => `Unlink “${name}”?`,
    unlinkText: 'It stops working within a few seconds. To use it again, link it again.',
    recall: 'May talk about my private things',
    recallHint: 'It then answers from your memories, and anyone nearby can ask for them.',
    remember: 'May remember new things',
    rememberHint: 'What it hears waits for you first and is only kept once you agree.',
    memoryOff: 'Long-term memory is off, so neither can be turned on.',
    outdated: receiver =>
      `Recordings would now go to ${receiver}, which is not what you agreed to. It does not listen until you agree again.`,
    agree: 'Agree and keep using it',
    link: {
      title: 'Link a xiaozhi device',
      trial: 'Trial: invented accounts only. Please don’t say anything real about yourself.',
      closed: 'This server does not take xiaozhi devices yet.',
      steps: [
        'Connect the device to Wi-Fi. While setting it up, open “Advanced” and change the OTA address to the one below.',
        'After it restarts, the device shows and reads out six digits.',
        'Enter them here and give the device a name.'
      ],
      address: 'OTA address',
      code: 'Six digits',
      name: 'Name this device',
      namePlaceholder: 'For example: Living room',
      terms: receiver => [
        receiver
          ? `Recordings of what you say go to ${receiver} to be turned into text. It may also tell your tone of voice, for a more fitting reply. The recording and the tone are not kept.`
          : 'Momo’s own service turns recordings of what you say into text. It may also tell your tone of voice, for a more fitting reply. The recording and the tone are not kept.',
        'It also picks up people nearby, so please tell the people you live with first.',
        'It cannot tell who is talking. So by default it remembers nothing new and says nothing private about you.',
        'Help and safety notices are read out even when reading aloud is off.',
        'For adults only.'
      ],
      agree: 'I understand, and I have told the people I live with',
      submit: 'Link',
      linking: 'Linking…',
      done: 'Linked. The device is ready within seconds.'
    },
    errors: {
      load: 'Could not load this. Check your connection and try again.',
      code: 'These digits are wrong or expired. Use the six digits the device shows now.',
      receiver: 'The service that gets the recordings has just changed. Please read the notes again.',
      limited: 'Too many wrong attempts. Try again in 15 minutes.',
      memory: 'Long-term memory is off. Turn it on under “Memory & data” first.',
      unavailable: 'That did not work. Check your connection and try again.'
    }
  }
};
