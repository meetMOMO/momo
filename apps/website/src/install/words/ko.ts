import type { Words } from './en';

const ko: Words = {
  title: 'MOMO 펌웨어 설치',
  heading: '둥근 디스플레이에 MOMO를 설치하세요',
  lead: '보드를 이 컴퓨터에 연결하고 이 페이지에서 바로 펌웨어를 설치하세요. 따로 내려받을 프로그램은 없습니다.',
  language: '언어',

  board: '보드',
  firmware: '펌웨어 {version}',
  loading: '최신 펌웨어를 확인하는 중…',
  model:
    '계속하기 전에 모델명을 확인하세요. 비슷해 보여도 화면이 다른 보드가 있으며, 이 페이지는 그 차이를 구분하지 못합니다.',

  connect: '보드 연결',
  connectHint: '데이터 전송이 되는 USB-C 케이블을 사용하세요. 목록이 열리면 ‘USB JTAG/serial debug unit’을 선택합니다.',
  connecting: '보드에 연결하는 중…',

  found: '보드를 찾았습니다',
  keeps: 'Wi-Fi, 계정 연결, 캐릭터는 그대로 유지됩니다.',
  wipes: '이 보드에는 아직 MOMO가 없습니다. 설치하면 저장된 내용이 모두 지워지며 되돌릴 수 없습니다.',
  startFresh: '모두 지우고 처음부터 시작',
  startFreshHint: 'Wi-Fi, 계정 연결, 캐릭터가 삭제되며 되돌릴 수 없습니다.',
  install: '{version} 설치',
  eraseInstall: '모두 지우고 {version} 설치',
  cancel: '취소',

  downloading: '펌웨어를 내려받는 중',
  erasing: '보드를 지우는 중입니다. 최대 2분이 걸릴 수 있습니다.',
  writing: '펌웨어를 쓰는 중',
  checking: '기록한 내용을 확인하는 중',
  stay: '케이블을 뽑지 말고 이 페이지를 열어 두세요.',

  done: 'MOMO 설치가 끝났습니다',
  doneKept: '디스플레이가 다시 시작됩니다. 캐릭터와 설정은 그대로입니다.',
  doneFresh: '디스플레이가 다시 시작되고 설정하라는 안내가 나옵니다.',
  nextApp:
    '휴대폰에서 MOMO 앱을 열고 로그인한 뒤 Settings → Devices and logins → Set up a round display over Bluetooth으로 이동하세요. Chrome이나 Edge에서 연 MOMO 웹페이지에서도 할 수 있습니다.',
  nextPick: 'MOMO146을 선택하고 디스플레이에 나온 여섯 자리 숫자를 입력하세요.',
  nextWifi: '디스플레이를 2.4GHz Wi-Fi에 연결하고, 계정에 등록한 뒤, 얼굴을 넣어 주세요.',
  dark: '화면이 계속 어두우면 보드의 RST를 한 번 누르세요.',
  another: '다른 보드에 설치',

  busy: '다른 프로그램이 보드를 사용 중입니다',
  busyHelp: 'Arduino IDE, 시리얼 모니터, 이 페이지가 열린 다른 탭을 닫고 다시 시도하세요.',
  silent: '보드가 응답하지 않습니다',
  silentHelp: 'BOOT를 누른 채 RST를 눌렀다 떼고, 마지막에 BOOT를 놓은 다음 다시 연결하세요.',
  chip: '다른 보드입니다',
  chipHelp: '이 펌웨어에는 {chip}이 필요하지만 연결된 보드의 칩은 다릅니다. 보드의 내용은 바꾸지 않았습니다.',
  size: '다른 보드입니다',
  sizeHelp:
    '이 펌웨어에는 {flash}MB 플래시 메모리가 필요하지만 연결된 보드의 용량은 다릅니다. 보드의 내용은 바꾸지 않았습니다.',
  download: '펌웨어를 온전히 내려받지 못했습니다',
  downloadHelp: '인터넷 연결을 확인하고 다시 시도하세요. 보드의 내용은 바꾸지 않았습니다.',
  lost: '보드 연결이 끊어졌습니다',
  lostHelp: '컴퓨터에 직접 다시 꽂은 다음 한 번 더 연결하세요.',
  broken: '설치를 끝내지 못했습니다',
  brokenHelp: '다른 케이블이나 USB 포트로 바꾼 다음 한 번 더 연결하세요.',
  halfway: '설치가 끝날 때까지 디스플레이가 켜지지 않습니다. 보드가 고장 난 것은 아니니 다시 설치하면 됩니다.',
  again: '다시 시도',

  noUsb: '이 브라우저는 USB 기기에 접근할 수 없습니다',
  noUsbHelp:
    'Windows, Mac 또는 Linux 컴퓨터의 Chrome이나 Edge에서 이 페이지를 여세요. 휴대전화와 태블릿에서는 작동하지 않습니다.',
  copyLink: '링크 복사',
  copied: '복사했습니다',

  help: '문제가 생겼을 때',
  listQ: '목록에 보드가 없어요',
  listA:
    '충전만 되는 USB-C 케이블이 많습니다. 다른 케이블로 바꾸고 허브 없이 컴퓨터에 직접 연결하세요. 그래도 보이지 않으면 BOOT를 누른 채 RST를 눌렀다 떼고, 마지막에 BOOT를 놓으세요.',
  linuxQ: 'Linux에서 연결되지 않아요',
  linuxA: '사용자 계정에 시리얼 포트 권한이 필요합니다. 아래 명령을 실행한 뒤 로그아웃했다가 다시 로그인하세요.',
  stopQ: '중간에 멈추면 어떻게 하나요?',
  stopA: '언제든지 다시 설치할 수 있습니다. 칩에서 펌웨어를 받는 부분은 덮어쓸 수 없습니다.',
  dataQ: '내 데이터는 어떻게 되나요?',
  dataA: '보드의 내용은 어디로도 전송되지 않습니다. 이 페이지는 펌웨어를 내려받아 USB로 쓰기만 합니다.',
  log: '기술 로그',
  logHint: '그래도 안 되면 이 로그를 복사해 {mail}로 보내 주세요. 칩의 일련번호가 들어 있습니다.',
  copyLog: '로그 복사',

  credit: '쓰기에는 Espressif의 esptool-js를 사용합니다.',
  licenses: '라이선스',
  apart: 'MOMO는 Waveshare 및 Espressif와 제휴 관계가 아닙니다.'
};
export default ko;
