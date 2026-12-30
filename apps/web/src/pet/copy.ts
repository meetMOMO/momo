import type { UiLanguage } from '../i18n';

// What belongs to the pet (MOMO-US-608), on the chat page and in its window. The rest there is the chat page's wording.
type Copy = {
  entry: string;
  // The cat is the button that opens and closes the conversation.
  cat: (name: string) => string;
  chatPage: string;
  close: string;
  // On the chat page the cat is the button that opens its menu.
  menu: (name: string) => string;
  corner: string;
  hide: string;
  // In that menu: where to get the window for the desktop, and how to set it up.
  desktop: {
    download: string;
    // Where this server has no installer to give.
    missing: string;
    help: string;
    title: string;
    intro: string;
    install: string;
    allow: string;
    // Said above the address to type into the app.
    address: string;
    copyAddress: string;
    copied: string;
    copyFailed: string;
    signIn: string;
    using: string;
    offline: string;
    microphone: string;
    close: string;
  };
};
export const petCopy: Record<UiLanguage, Copy> = {
  'zh-CN': {
    entry: '桌面宠物',
    cat: name => `和 ${name} 说话`,
    chatPage: '打开聊天页',
    close: '收起',
    menu: name => `${name} 的菜单`,
    corner: '回到角落',
    hide: '收起桌宠',
    desktop: {
      download: '下载 Mac 版',
      missing: '这台服务器现在没有提供安装包，请向管理它的人要。',
      help: '配置帮助',
      title: '把猫放到 Mac 桌面上',
      intro: 'Mac 版是一个很小的程序，让这只猫待在桌面最上层。需要 macOS 13 或更新的版本，暂时没有 Windows 版。',
      install: '打开下载的 Momo.dmg，把 Momo 拖进「应用程序」。',
      allow: '安装包没有签名，第一次打开会被系统拦下。到「系统设置 → 隐私与安全性」，点「仍要打开」。',
      address: 'Momo 问住在哪里时，填这个网址：',
      copyAddress: '复制网址',
      copied: '已复制',
      copyFailed: '复制不了，请选中网址手动复制。',
      signIn: '在猫上方登录，账号和网页上的一样。',
      using: '点猫收起或打开对话，按住猫拖动，在猫上点右键打开菜单。菜单栏图标里有同样的菜单，可以换网址或退出。',
      offline: '连不上时，先确认这个网址在浏览器里打得开。网上的服务器要用 https。程序每 5 秒会自己再试一次。',
      microphone: '说话没有反应时，到「系统设置 → 隐私与安全性 → 麦克风」打开 Momo。服务器开了语音才能说话。',
      close: '关闭'
    }
  },
  en: {
    entry: 'Desktop pet',
    cat: name => `Talk to ${name}`,
    chatPage: 'Open the chat page',
    close: 'Close',
    menu: name => `Menu of ${name}`,
    corner: 'Back to the corner',
    hide: 'Put the cat away',
    desktop: {
      download: 'Download for Mac',
      missing: 'This server does not offer the installer right now. Ask whoever runs it.',
      help: 'Setup help',
      title: 'Put the cat on your Mac desktop',
      intro:
        'The Mac app is a very small program that keeps this cat on top of your desktop. It needs macOS 13 or newer. There is no Windows version yet.',
      install: 'Open the downloaded Momo.dmg and drag Momo into Applications.',
      allow:
        'The package is not signed, so macOS stops it the first time. Go to System Settings → Privacy & Security and choose Open Anyway.',
      address: 'When Momo asks where it lives, enter this address:',
      copyAddress: 'Copy address',
      copied: 'Copied',
      copyFailed: 'Could not copy. Select the address and copy it yourself.',
      signIn: 'Sign in above the cat with the account you use on the web.',
      using:
        'Click the cat to close or open the conversation, drag it to move it, and right-click it for the menu. The menu bar icon has the same menu, to change the address or quit.',
      offline:
        'If it cannot connect, check that the address opens in your browser. A server on the internet needs https. The app tries again every 5 seconds.',
      microphone:
        'If talking does nothing, turn Momo on under System Settings → Privacy & Security → Microphone. Talking needs a server with voice turned on.',
      close: 'Close'
    }
  }
};
