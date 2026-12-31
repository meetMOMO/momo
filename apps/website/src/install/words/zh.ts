import type { Words } from './en';

const zh: Words = {
  title: 'MOMO 固件安装',
  heading: '把 MOMO 装进你的圆屏',
  lead: '用数据线把开发板接到这台电脑，直接在网页上安装固件，不用下载别的软件。',
  language: '语言',

  board: '开发板',
  firmware: '固件 {version}',
  loading: '正在查询最新固件…',
  model: '继续之前请核对型号。外观相近的板子屏幕不同，这个页面分辨不出来。',

  connect: '连接开发板',
  connectHint: '请用能传数据的 USB-C 线。在弹出的列表里选「USB JTAG/serial debug unit」。',
  connecting: '正在连接开发板…',

  found: '已找到开发板',
  keeps: '上面的 Wi-Fi、账号绑定和角色都会保留。',
  wipes: '这块板子还没有装过 MOMO。安装会清空上面的全部内容，无法恢复。',
  startFresh: '清空全部内容，重新开始',
  startFreshHint: 'Wi-Fi、账号绑定和角色都会删除，无法恢复。',
  install: '安装 {version}',
  eraseInstall: '清空并安装 {version}',
  cancel: '取消',

  downloading: '正在下载固件',
  erasing: '正在清空开发板，最长需要两分钟。',
  writing: '正在写入固件',
  checking: '正在核对写入的内容',
  stay: '请不要拔线，也不要关闭这个页面。',

  done: 'MOMO 装好了',
  doneKept: '圆屏会重新启动，角色和设置都还在。',
  doneFresh: '圆屏会重新启动，并提示你来设置它。',
  nextApp:
    '在手机上打开 MOMO App 并登录，进入「设置 → 设备与登录 → 用蓝牙设置圆屏」。用 Chrome 或 Edge 打开 MOMO 网页也可以。',
  nextPick: '选择 MOMO146，输入圆屏上显示的六位数字。',
  nextWifi: '让圆屏连上 2.4 GHz 的 Wi-Fi，绑定到你的账户，再给它装上脸。',
  dark: '屏幕还是黑的？按一下板子上的 RST。',
  another: '再装一块',

  busy: '开发板正被其他程序占用',
  busyHelp: '请关闭 Arduino IDE、串口监视器和打开了这个页面的其他标签页，然后重试。',
  silent: '开发板没有回应',
  silentHelp: '按住 BOOT，按一下 RST 再松开，最后松开 BOOT，然后重新连接。',
  chip: '这不是对应的开发板',
  chipHelp: '这个固件需要 {chip}，接上的板子是另一种芯片。板子上的内容没有改动。',
  size: '这不是对应的开发板',
  sizeHelp: '这个固件需要 {flash} MB 闪存，接上的板子容量不同。板子上的内容没有改动。',
  download: '固件没有完整下载',
  downloadHelp: '请检查网络后重试。板子上的内容没有改动。',
  lost: '开发板断开了',
  lostHelp: '请重新插上，直接接到电脑，然后再连接一次。',
  broken: '安装没有完成',
  brokenHelp: '请换一根线或换一个 USB 口，然后再连接一次。',
  halfway: '在安装完成之前，圆屏无法启动。板子没有损坏，再装一次就好。',
  again: '重试',

  noUsb: '这个浏览器无法访问 USB 设备',
  noUsbHelp: '请在 Windows、Mac 或 Linux 电脑上用 Chrome 或 Edge 打开这个页面。手机和平板不行。',
  copyLink: '复制链接',
  copied: '已复制',

  help: '遇到问题时',
  listQ: '列表里没有开发板',
  listA:
    '很多 USB-C 线只能充电。请换一根线，不经过扩展坞，直接接到电脑。还是没有的话，按住 BOOT，按一下 RST 再松开，最后松开 BOOT。',
  linuxQ: 'Linux 上连接不了',
  linuxA: '你的用户需要有串口权限。运行下面的命令，注销后重新登录：',
  stopQ: '装到一半停了怎么办？',
  stopA: '随时可以重新安装。芯片里负责接收固件的部分不会被覆盖。',
  dataQ: '我的数据会怎样？',
  dataA: '板子上的内容不会发送到任何地方。这个页面只下载固件，再通过 USB 写进去。',
  log: '技术日志',
  logHint: '如果还是不行，请复制日志发到 {mail}。日志里有芯片的序列号。',
  copyLog: '复制日志',

  credit: '写入功能使用乐鑫的 esptool-js。',
  licenses: '许可证',
  apart: 'MOMO 与微雪、乐鑫没有合作关系。'
};
export default zh;
