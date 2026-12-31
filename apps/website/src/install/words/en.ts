const en = {
  title: 'MOMO firmware installer',
  heading: 'Put MOMO on your round display',
  lead: 'Plug the board into this computer and install the firmware right from this page. There is nothing else to download.',
  language: 'Language',

  board: 'Board',
  firmware: 'Firmware {version}',
  loading: 'Looking up the latest firmware…',
  model:
    'Check the model name before you go on. Some boards look the same but have a different screen, and this page cannot tell them apart.',

  connect: 'Connect the board',
  connectHint: 'Use a USB-C cable that carries data. A list opens; pick “USB JTAG/serial debug unit”.',
  connecting: 'Connecting to the board…',

  found: 'Board found',
  keeps: 'Its Wi-Fi, account link and character stay as they are.',
  wipes: 'MOMO is not on this board yet. Installing erases everything stored on it, and that cannot be undone.',
  startFresh: 'Erase everything and start fresh',
  startFreshHint: 'Wi-Fi, account link and character will be gone. This cannot be undone.',
  install: 'Install {version}',
  eraseInstall: 'Erase and install {version}',
  cancel: 'Cancel',

  downloading: 'Downloading the firmware',
  erasing: 'Erasing the board. This can take up to two minutes.',
  writing: 'Writing the firmware',
  checking: 'Checking what was written',
  stay: 'Leave the cable in and keep this page open.',

  done: 'MOMO is installed',
  doneKept: 'The display restarts with your character and settings.',
  doneFresh: 'The display restarts and asks you to set it up.',
  nextApp:
    'Open the MOMO app on your phone, sign in, and go to Settings → Devices and logins → Set up a round display over Bluetooth. The MOMO web page in Chrome or Edge works too.',
  nextPick: 'Pick MOMO146, then type the six digits shown on the display.',
  nextWifi: 'Connect the display to 2.4 GHz Wi-Fi, link it to your account, and give it a face.',
  dark: 'Still dark? Press RST on the board once.',
  another: 'Install on another board',

  busy: 'The board is in use by another program',
  busyHelp: 'Close the Arduino IDE, serial monitors and other tabs with this page, then try again.',
  silent: 'The board does not answer',
  silentHelp: 'Hold BOOT, press and release RST, then release BOOT. Now connect again.',
  chip: 'This is a different board',
  chipHelp: 'This firmware needs an {chip}, and the connected board has another chip. Nothing was changed on it.',
  size: 'This is a different board',
  sizeHelp:
    'This firmware needs {flash} MB of flash memory, and the connected board has another amount. Nothing was changed on it.',
  download: 'The firmware did not arrive in one piece',
  downloadHelp: 'Check your internet connection and try again. Nothing was changed on the board.',
  lost: 'The board was unplugged',
  lostHelp: 'Plug it in again, straight into the computer, and connect once more.',
  broken: 'The installation did not finish',
  brokenHelp: 'Try another cable or USB port, and connect once more.',
  halfway:
    'The display will not start until an installation finishes. The board is not damaged, so just install again.',
  again: 'Try again',

  noUsb: 'This browser cannot reach USB devices',
  noUsbHelp: 'Open this page in Chrome or Edge on a Windows, Mac or Linux computer. Phones and tablets do not work.',
  copyLink: 'Copy the link',
  copied: 'Copied',

  help: 'If something is in the way',
  listQ: 'The board is not in the list',
  listA:
    'Many USB-C cables only charge. Try another one, and plug it straight into the computer instead of a hub. If the board is still missing, hold BOOT, press and release RST, then release BOOT.',
  linuxQ: 'It does not connect on Linux',
  linuxA: 'Your user needs access to serial ports. Run this command, sign out and sign in again:',
  stopQ: 'What if it stops halfway?',
  stopA: 'You can install again at any time. The part of the chip that receives firmware cannot be overwritten.',
  dataQ: 'What happens to my data?',
  dataA: 'Nothing on the board is sent anywhere. This page downloads the firmware and writes it over USB.',
  log: 'Technical log',
  logHint: 'If it still fails, copy this log and send it to {mail}. It contains the serial number of the chip.',
  copyLog: 'Copy the log',

  credit: 'Writes with esptool-js by Espressif.',
  licenses: 'Licenses',
  apart: 'MOMO is not affiliated with Waveshare or Espressif.'
};
export default en;
export type Words = Record<keyof typeof en, string>;
