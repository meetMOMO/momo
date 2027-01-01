import type { UiLanguage } from './language.js';
// Wording for setting up the round display over Bluetooth (MOMO-US-627). What the user agrees to when linking it is in
// devices.ts, because it is the same for every device.
type Copy = {
  open: string;
  title: string;
  intro: string;
  close: string;
  search: string;
  searching: string;
  nearby: string;
  // A display in the list of what is nearby that belongs to this account, and any other.
  mine: (name: string) => string;
  other: string;
  none: string;
  connecting: string;
  disconnect: string;
  again: string;
  // Only on a page: this browser has no Bluetooth, or does not let this page use it.
  unsupported: string;
  blocked: string;
  // Only on a phone.
  permission: string;
  denied: string;
  settings: string;
  off: string;
  code: {
    title: string;
    text: string;
    field: string;
    submit: string;
    checking: string;
    left: (seconds: number) => string;
    expired: string;
    again: string;
  };
  taken: { title: string; text: string; go: string };
  wifi: {
    title: string;
    off: string;
    joining: string;
    online: (name: string) => string;
    waiting: string;
    testing: string;
    scan: string;
    scanning: string;
    choose: string;
    // A network that is not in the list.
    other: string;
    empty: string;
    name: string;
    secret: string;
    join: string;
    trying: string;
    leave: string;
    leaveTitle: string;
    leaveText: string;
    hint: string;
    rejected: string;
  };
  account: {
    title: string;
    linked: string;
    // Linked, but without Wi-Fi.
    resting: string;
    unlinked: string;
    link: string;
    linking: string;
    ticket: string;
    failed: string;
    closed: string;
    offline: string;
  };
  screen: {
    title: string;
    light: string;
    volume: string;
    volumes: string[];
    muted: string;
    sleep: string;
    sleeps: string[];
    animate: string;
    language: string;
    languages: { zh: string; en: string };
  };
  face: { title: string; none: string; some: string; put: string; sending: (percent: number) => string; done: string };
  problems: Record<
    | 'closed'
    | 'version'
    | 'protocol'
    | 'code'
    | 'expired'
    | 'blocked'
    | 'busy'
    | 'fake'
    | 'rejected'
    | 'storage'
    | 'invalid'
    // The server did not answer.
    | 'server',
    string
  >;
};

export const displayCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    open: '用蓝牙设置圆屏',
    title: '设置圆屏',
    intro: '用蓝牙连上 Momo 圆屏，给它配 Wi-Fi、调声音和亮度、装上脸。先给圆屏通电，放在旁边。',
    close: '关闭',
    search: '搜索圆屏',
    searching: '正在找附近的圆屏…',
    nearby: '附近的圆屏',
    mine: name => `${name}（你的圆屏）`,
    other: 'Momo 圆屏',
    none: '没有找到。请确认圆屏亮着、离得近，也没有别的手机正连着它。',
    connecting: '正在连接圆屏…',
    disconnect: '断开',
    again: '再连一次',
    unsupported: '这个浏览器不能用蓝牙。请用电脑或安卓手机上的 Chrome 或 Edge。iPhone 请用 Momo App。',
    blocked: '现在用不了蓝牙。请看看蓝牙有没有打开，浏览器有没有允许这个网站使用它，然后再搜索。',
    permission: 'Momo 要用蓝牙来找圆屏，只在你打开这一页时用。',
    denied: '没有蓝牙权限，找不到圆屏。请到系统设置里打开。',
    settings: '打开系统设置',
    off: '蓝牙关着。请先打开蓝牙，再搜索。',
    code: {
      title: '输入圆屏上的数字',
      text: '圆屏现在显示六位数字。输对一次，这里就能设置它。',
      field: '六位数字',
      submit: '确认',
      checking: '正在核对…',
      left: seconds => `还有 ${seconds} 秒`,
      expired: '这组数字过期了。',
      again: '显示新的数字'
    },
    taken: {
      title: '这块圆屏不在你的设备列表里',
      text: '它可能绑在别的账户上，也可能是你刚刚解绑的。继续设置不会马上改变什么。等你把它绑定到自己的账户，它就会离开原来的账户。请先确认它是你的。',
      go: '继续'
    },
    wifi: {
      title: 'Wi-Fi',
      off: '还没有连 Wi-Fi。',
      joining: '正在连接…',
      online: name => `已经连上「${name}」。`,
      waiting: '现在连不上，圆屏会自己再试。',
      testing: '正在试新的网络…',
      scan: '搜索网络',
      scanning: '正在搜索…',
      choose: '选择网络',
      other: '其他网络…',
      empty: '没有搜到能用的网络，可以在下面直接填名称。',
      name: '网络名称',
      secret: '密码',
      join: '连接',
      trying: '正在连接，最长半分钟…',
      leave: '忘掉这个网络',
      leaveTitle: '忘掉这个网络？',
      leaveText: '圆屏会断开 Wi-Fi，配好新的网络之前不能对话。',
      hint: '圆屏只能连 2.4 GHz、有密码的网络。密码只存在圆屏里，不经过 Momo 的服务器。',
      rejected: '没有连上。请检查密码，也看看它是不是 2.4 GHz 的网络。'
    },
    account: {
      title: '账户',
      linked: '已经绑定到你的账户，可以和它说话。',
      resting: '已经绑定到你的账户。连上 Wi-Fi 以后就能和它说话。',
      unlinked: '还没有绑定账户。绑定以后才能和它说话。',
      link: '绑定到我的账户',
      linking: '正在绑定…',
      ticket: '连上 Wi-Fi 以后会自动绑定。',
      failed: '没有绑定成功，请再试一次。',
      closed: '这台服务器还没有开放设备。现在可以设置圆屏，但不能和它说话。',
      offline: '圆屏连不上 Momo 服务器，它会自己再试。'
    },
    screen: {
      title: '画面和声音',
      light: '亮度',
      volume: '音量',
      volumes: ['低', '中', '高', '增强'],
      muted: '静音',
      sleep: '自动休眠',
      sleeps: ['从不', '5 分钟', '15 分钟', '30 分钟'],
      animate: '待机动画',
      language: '屏幕上的文字',
      languages: { zh: '中文', en: 'English' }
    },
    face: {
      title: '它的脸',
      none: '圆屏里还没有脸。',
      some: '可以换成这个版本自带的 Momo。',
      put: '装上 Momo 的脸',
      sending: percent => `正在传送 ${percent}%，请先别离开这一页…`,
      done: '换好了。'
    },
    problems: {
      closed: '和圆屏的连接断了。请靠近一点，再连一次。',
      version: '圆屏的固件和这里的版本对不上。请先更新，再连一次。',
      protocol: '圆屏的回应不对。请重启圆屏，再连一次。',
      code: '数字不对，请看着圆屏再输一次。圆屏上已经没有数字的话，过一会儿再让它显示新的。',
      expired: '圆屏已经不显示这组数字了。请让它显示新的，再输一次。',
      blocked: '错了太多次，圆屏暂时不再显示数字。请过几分钟再试。',
      busy: '圆屏正忙着说话或换脸，等它忙完再试。',
      fake: '这块圆屏证明不了它是你的那块，已经断开。',
      rejected: '圆屏没有做成，请再试一次。',
      storage: '圆屏存不下来。请重启圆屏，再试一次。',
      invalid: '圆屏不支持这个操作。请先更新它的固件。',
      server: '暂时连不上 Momo 服务器，请检查网络后再试。'
    }
  },
  en: {
    open: 'Set up a round display over Bluetooth',
    title: 'Set up a round display',
    intro:
      'Connect to a Momo round display over Bluetooth to set up its Wi-Fi, sound, brightness and face. Switch the display on and keep it close.',
    close: 'Close',
    search: 'Find a display',
    searching: 'Looking for displays nearby…',
    nearby: 'Displays nearby',
    mine: name => `${name} (yours)`,
    other: 'Momo round display',
    none: 'None found. Check that the display is on and close, and that no other phone is connected to it.',
    connecting: 'Connecting to the display…',
    disconnect: 'Disconnect',
    again: 'Connect again',
    unsupported:
      'This browser cannot use Bluetooth. Use Chrome or Edge on a computer or an Android phone. On an iPhone, use the Momo app.',
    blocked:
      'Bluetooth cannot be used right now. Check that it is on and that the browser allows it for this site, then search again.',
    permission: 'Momo uses Bluetooth to find your display, and only while you have this page open.',
    denied: 'Momo may not use Bluetooth, so it cannot find a display. Allow it in the system settings.',
    settings: 'Open system settings',
    off: 'Bluetooth is off. Switch it on, then search.',
    code: {
      title: 'Enter the digits on the display',
      text: 'The display is showing six digits. Enter them once and you can set it up here.',
      field: 'Six digits',
      submit: 'Confirm',
      checking: 'Checking…',
      left: seconds => `${seconds} seconds left`,
      expired: 'These digits have expired.',
      again: 'Show new digits'
    },
    taken: {
      title: 'This display is not in your list of devices',
      text: 'It may be linked to another account, or you may have just unlinked it. Going on changes nothing yet. Once you link it to your account it leaves the one it was in. Make sure that it is yours first.',
      go: 'Go on'
    },
    wifi: {
      title: 'Wi-Fi',
      off: 'Not connected to Wi-Fi yet.',
      joining: 'Connecting…',
      online: name => `Connected to “${name}”.`,
      waiting: 'No connection right now. The display keeps trying.',
      testing: 'Trying the new network…',
      scan: 'Find networks',
      scanning: 'Searching…',
      choose: 'Choose a network',
      other: 'Another network…',
      empty: 'No suitable network found. You can type the name below.',
      name: 'Network name',
      secret: 'Password',
      join: 'Connect',
      trying: 'Connecting. This takes up to half a minute…',
      leave: 'Forget this network',
      leaveTitle: 'Forget this network?',
      leaveText: 'The display goes offline and cannot talk until you set up another network.',
      hint: 'The display needs a 2.4 GHz network with a password. The password stays on the display and never reaches the Momo server.',
      rejected: 'It could not connect. Check the password, and that the network is a 2.4 GHz one.'
    },
    account: {
      title: 'Account',
      linked: 'Linked to your account. You can talk to it.',
      resting: 'Linked to your account. You can talk to it once it is on Wi-Fi.',
      unlinked: 'Not linked to an account yet. You can talk to it once it is.',
      link: 'Link to my account',
      linking: 'Linking…',
      ticket: 'It will be linked as soon as it is on Wi-Fi.',
      failed: 'Linking did not work. Please try again.',
      closed: 'This server does not take devices yet. You can set up the display, but not talk to it.',
      offline: 'The display cannot reach the Momo server. It keeps trying.'
    },
    screen: {
      title: 'Screen and sound',
      light: 'Brightness',
      volume: 'Volume',
      volumes: ['Low', 'Medium', 'High', 'Boost'],
      muted: 'Muted',
      sleep: 'Sleep after',
      sleeps: ['Never', '5 minutes', '15 minutes', '30 minutes'],
      animate: 'Idle animation',
      language: 'Text on the screen',
      languages: { zh: '中文', en: 'English' }
    },
    face: {
      title: 'Its face',
      none: 'The display has no face yet.',
      some: 'You can change it to the Momo that comes with this version.',
      put: 'Give it Momo’s face',
      sending: percent => `Sending ${percent}%. Please stay on this page…`,
      done: 'Done.'
    },
    problems: {
      closed: 'The connection to the display ended. Move closer and connect again.',
      version: 'The firmware of the display does not match this version. Update first, then connect again.',
      protocol: 'The display gave an unexpected answer. Restart it and connect again.',
      code: 'Those are not the digits. Look at the display and try once more. If it shows none any more, wait a while and let it show new ones.',
      expired: 'The display no longer shows these digits. Let it show new ones and enter those.',
      blocked: 'Too many wrong tries. The display shows no digits for now. Try again in a few minutes.',
      busy: 'The display is busy talking or changing its face. Try again when it is done.',
      fake: 'This display cannot prove that it is yours, so the connection was ended.',
      rejected: 'The display could not do that. Please try again.',
      storage: 'The display could not save it. Restart it and try again.',
      invalid: 'The display does not support this. Update its firmware first.',
      server: 'The Momo server cannot be reached right now. Check your connection and try again.'
    }
  }
};
