import type { Words } from './en';

const nl: Words = {
  title: 'MOMO-firmware installeren',
  heading: 'Zet MOMO op je ronde scherm',
  lead: 'Sluit het bord aan op deze computer en installeer de firmware rechtstreeks vanaf deze pagina. Je hoeft verder niets te downloaden.',
  language: 'Taal',

  board: 'Bord',
  firmware: 'Firmware {version}',
  loading: 'De nieuwste firmware opzoeken…',
  model:
    'Controleer eerst de modelnaam. Borden die erop lijken hebben een ander scherm, en deze pagina ziet het verschil niet.',

  connect: 'Bord verbinden',
  connectHint: 'Gebruik een USB-C-kabel die gegevens doorgeeft. Kies in de lijst “USB JTAG/serial debug unit”.',
  connecting: 'Verbinden met het bord…',

  found: 'Bord gevonden',
  keeps: 'De wifi, de accountkoppeling en het personage blijven zoals ze zijn.',
  wipes:
    'MOMO staat nog niet op dit bord. Installeren wist alles wat erop staat, en dat kan niet ongedaan worden gemaakt.',
  startFresh: 'Alles wissen en opnieuw beginnen',
  startFreshHint: 'De wifi, de accountkoppeling en het personage verdwijnen. Dit kan niet ongedaan worden gemaakt.',
  install: '{version} installeren',
  eraseInstall: 'Wissen en {version} installeren',
  cancel: 'Annuleren',

  downloading: 'De firmware downloaden',
  erasing: 'Het bord wissen. Dit kan tot twee minuten duren.',
  writing: 'De firmware schrijven',
  checking: 'Controleren wat er is geschreven',
  stay: 'Laat de kabel zitten en houd deze pagina open.',

  done: 'MOMO is geïnstalleerd',
  doneKept: 'Het scherm start opnieuw op, met je personage en instellingen.',
  doneFresh: 'Het scherm start opnieuw op en vraagt je het in te stellen.',
  nextApp:
    'Open de MOMO-app op je telefoon, log in en ga naar Settings → Devices and logins → Set up a round display over Bluetooth. De MOMO-webpagina in Chrome of Edge werkt ook.',
  nextPick: 'Kies MOMO146 en typ de zes cijfers die op het scherm staan.',
  nextWifi: 'Verbind het scherm met wifi op 2,4 GHz, koppel het aan je account en geef het een gezicht.',
  dark: 'Blijft het donker? Druk één keer op RST op het bord.',
  another: 'Nog een bord installeren',

  busy: 'Een ander programma gebruikt het bord',
  busyHelp: 'Sluit de Arduino IDE, seriële monitors en andere tabbladen met deze pagina, en probeer het opnieuw.',
  silent: 'Het bord antwoordt niet',
  silentHelp: 'Houd BOOT ingedrukt, druk kort op RST en laat daarna BOOT los. Verbind dan opnieuw.',
  chip: 'Dit is een ander bord',
  chipHelp: 'Deze firmware heeft een {chip} nodig, en dit bord heeft een andere chip. Er is niets op veranderd.',
  size: 'Dit is een ander bord',
  sizeHelp:
    'Deze firmware heeft {flash} MB flashgeheugen nodig, en dit bord heeft een andere hoeveelheid. Er is niets op veranderd.',
  download: 'De firmware is niet volledig aangekomen',
  downloadHelp: 'Controleer je internetverbinding en probeer het opnieuw. Er is niets op het bord veranderd.',
  lost: 'Het bord is losgekoppeld',
  lostHelp: 'Sluit het opnieuw aan, rechtstreeks op de computer, en verbind nog een keer.',
  broken: 'De installatie is niet voltooid',
  brokenHelp: 'Probeer een andere kabel of USB-poort en verbind nog een keer.',
  halfway:
    'Het scherm start pas weer als een installatie is voltooid. Het bord is niet beschadigd, dus installeer gewoon opnieuw.',
  again: 'Opnieuw proberen',

  noUsb: 'Deze browser heeft geen toegang tot USB-apparaten',
  noUsbHelp:
    'Open deze pagina in Chrome of Edge op een computer met Windows, macOS of Linux. Op telefoons en tablets werkt het niet.',
  copyLink: 'Link kopiëren',
  copied: 'Gekopieerd',

  help: 'Als het niet lukt',
  listQ: 'Het bord staat niet in de lijst',
  listA:
    'Veel USB-C-kabels kunnen alleen opladen. Probeer een andere en sluit die rechtstreeks aan op de computer, niet via een hub. Staat het bord er nog niet bij? Houd BOOT ingedrukt, druk kort op RST en laat daarna BOOT los.',
  linuxQ: 'Verbinden lukt niet onder Linux',
  linuxA: 'Je gebruiker heeft toegang tot seriële poorten nodig. Voer deze opdracht uit, meld je af en weer aan:',
  stopQ: 'Wat als het halverwege stopt?',
  stopA:
    'Je kunt altijd opnieuw installeren. Het deel van de chip dat firmware ontvangt, kan niet worden overschreven.',
  dataQ: 'Wat gebeurt er met mijn gegevens?',
  dataA: 'Er wordt niets van het bord verstuurd. Deze pagina downloadt de firmware en schrijft die via USB.',
  log: 'Technisch logboek',
  logHint: 'Lukt het nog steeds niet, stuur dit logboek dan naar {mail}. Het serienummer van de chip staat erin.',
  copyLog: 'Logboek kopiëren',

  credit: 'Schrijft met esptool-js van Espressif.',
  licenses: 'Licenties',
  apart: 'MOMO is niet verbonden aan Waveshare of Espressif.'
};
export default nl;
