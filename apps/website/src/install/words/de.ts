import type { Words } from './en';

const de: Words = {
  title: 'MOMO-Firmware installieren',
  heading: 'Bring MOMO auf dein rundes Display',
  lead: 'Schließ das Board an diesen Computer an und installiere die Firmware direkt von dieser Seite. Mehr musst du nicht herunterladen.',
  language: 'Sprache',

  board: 'Board',
  firmware: 'Firmware {version}',
  loading: 'Neueste Firmware wird gesucht…',
  model:
    'Prüfe zuerst den Modellnamen. Ähnliche Boards haben andere Bildschirme, und diese Seite kann sie nicht unterscheiden.',

  connect: 'Board verbinden',
  connectHint: 'Nimm ein USB-C-Kabel, das Daten überträgt. Wähle in der Liste „USB JTAG/serial debug unit“.',
  connecting: 'Verbindung zum Board wird hergestellt…',

  found: 'Board gefunden',
  keeps: 'WLAN, Kontoverknüpfung und Figur bleiben, wie sie sind.',
  wipes:
    'MOMO ist noch nicht auf diesem Board. Die Installation löscht alles, was darauf gespeichert ist. Das lässt sich nicht rückgängig machen.',
  startFresh: 'Alles löschen und neu beginnen',
  startFreshHint: 'WLAN, Kontoverknüpfung und Figur gehen verloren. Das lässt sich nicht rückgängig machen.',
  install: '{version} installieren',
  eraseInstall: 'Löschen und {version} installieren',
  cancel: 'Abbrechen',

  downloading: 'Firmware wird heruntergeladen',
  erasing: 'Das Board wird gelöscht. Das kann bis zu zwei Minuten dauern.',
  writing: 'Firmware wird geschrieben',
  checking: 'Geschriebene Daten werden geprüft',
  stay: 'Lass das Kabel stecken und diese Seite geöffnet.',

  done: 'MOMO ist installiert',
  doneKept: 'Das Display startet neu, mit deiner Figur und deinen Einstellungen.',
  doneFresh: 'Das Display startet neu und zeigt, wie du es einrichtest.',
  nextApp:
    'Öffne die MOMO-App auf deinem Handy, melde dich an und geh zu Settings → Devices and logins → Set up a round display over Bluetooth. Die MOMO-Webseite in Chrome oder Edge geht auch.',
  nextPick: 'Wähle MOMO146 und gib die sechs Ziffern ein, die auf dem Display stehen.',
  nextWifi: 'Verbinde das Display mit einem 2,4-GHz-WLAN, verknüpfe es mit deinem Konto und gib ihm ein Gesicht.',
  dark: 'Bleibt es dunkel? Drück einmal RST auf dem Board.',
  another: 'Weiteres Board installieren',

  busy: 'Ein anderes Programm verwendet das Board',
  busyHelp: 'Schließ die Arduino IDE, serielle Monitore und andere Tabs mit dieser Seite und versuch es noch einmal.',
  silent: 'Das Board antwortet nicht',
  silentHelp: 'Halte BOOT gedrückt, drück kurz RST und lass dann BOOT los. Verbinde das Board danach erneut.',
  chip: 'Das ist ein anderes Board',
  chipHelp:
    'Diese Firmware braucht einen {chip}, das verbundene Board hat einen anderen Chip. Darauf wurde nichts verändert.',
  size: 'Das ist ein anderes Board',
  sizeHelp:
    'Diese Firmware braucht {flash} MB Flash-Speicher, das verbundene Board hat eine andere Größe. Darauf wurde nichts verändert.',
  download: 'Die Firmware ist nicht vollständig angekommen',
  downloadHelp: 'Prüfe deine Internetverbindung und versuch es noch einmal. Auf dem Board wurde nichts verändert.',
  lost: 'Das Board wurde getrennt',
  lostHelp: 'Schließ es wieder direkt am Computer an und verbinde es noch einmal.',
  broken: 'Die Installation wurde nicht abgeschlossen',
  brokenHelp: 'Probier ein anderes Kabel oder einen anderen USB-Anschluss und verbinde das Board noch einmal.',
  halfway:
    'Das Display startet erst wieder, wenn eine Installation abgeschlossen ist. Das Board ist nicht beschädigt, installiere einfach noch einmal.',
  again: 'Noch einmal versuchen',

  noUsb: 'Dieser Browser kann nicht auf USB-Geräte zugreifen',
  noUsbHelp:
    'Öffne diese Seite in Chrome oder Edge auf einem Computer mit Windows, macOS oder Linux. Auf Handys und Tablets funktioniert sie nicht.',
  copyLink: 'Link kopieren',
  copied: 'Kopiert',

  help: 'Wenn etwas nicht klappt',
  listQ: 'Das Board steht nicht in der Liste',
  listA:
    'Viele USB-C-Kabel können nur laden. Probier ein anderes und steck es direkt am Computer ein, nicht an einem Hub. Fehlt das Board immer noch, halte BOOT gedrückt, drück kurz RST und lass dann BOOT los.',
  linuxQ: 'Unter Linux klappt die Verbindung nicht',
  linuxA: 'Dein Benutzer braucht Zugriff auf serielle Anschlüsse. Führ diesen Befehl aus, melde dich ab und wieder an:',
  stopQ: 'Was, wenn es mittendrin abbricht?',
  stopA:
    'Du kannst jederzeit neu installieren. Der Teil des Chips, der Firmware empfängt, lässt sich nicht überschreiben.',
  dataQ: 'Was passiert mit meinen Daten?',
  dataA: 'Vom Board wird nichts verschickt. Diese Seite lädt nur die Firmware herunter und schreibt sie über USB.',
  log: 'Technisches Protokoll',
  logHint: 'Klappt es immer noch nicht, schick dieses Protokoll an {mail}. Es enthält die Seriennummer des Chips.',
  copyLog: 'Protokoll kopieren',

  credit: 'Schreibt mit esptool-js von Espressif.',
  licenses: 'Lizenzen',
  apart: 'MOMO steht in keiner Verbindung zu Waveshare oder Espressif.'
};
export default de;
