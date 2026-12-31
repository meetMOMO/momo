import type { Words } from './en';

const fr: Words = {
  title: 'Installer le firmware MOMO',
  heading: 'Installez MOMO sur votre écran rond',
  lead: 'Branchez la carte sur cet ordinateur et installez le firmware directement depuis cette page. Rien d’autre à télécharger.',
  language: 'Langue',

  board: 'Carte',
  firmware: 'Firmware {version}',
  loading: 'Recherche du dernier firmware…',
  model:
    'Vérifiez d’abord le nom du modèle. Des cartes d’apparence semblable ont un autre écran, et cette page ne peut pas les distinguer.',

  connect: 'Connecter la carte',
  connectHint:
    'Utilisez un câble USB-C qui transmet les données. Dans la liste, choisissez « USB JTAG/serial debug unit ».',
  connecting: 'Connexion à la carte…',

  found: 'Carte trouvée',
  keeps: 'Le Wi-Fi, le compte associé et le personnage restent tels quels.',
  wipes: 'MOMO n’est pas encore sur cette carte. L’installation efface tout son contenu, et c’est irréversible.',
  startFresh: 'Tout effacer et repartir de zéro',
  startFreshHint: 'Le Wi-Fi, le compte associé et le personnage seront supprimés. C’est irréversible.',
  install: 'Installer {version}',
  eraseInstall: 'Effacer et installer {version}',
  cancel: 'Annuler',

  downloading: 'Téléchargement du firmware',
  erasing: 'Effacement de la carte. Cela peut prendre jusqu’à deux minutes.',
  writing: 'Écriture du firmware',
  checking: 'Vérification des données écrites',
  stay: 'Laissez le câble branché et cette page ouverte.',

  done: 'MOMO est installé',
  doneKept: 'L’écran redémarre avec votre personnage et vos réglages.',
  doneFresh: 'L’écran redémarre et vous invite à le configurer.',
  nextApp:
    'Ouvrez l’app MOMO sur votre téléphone, connectez-vous, puis allez dans Settings → Devices and logins → Set up a round display over Bluetooth. La page web de MOMO dans Chrome ou Edge convient aussi.',
  nextPick: 'Choisissez MOMO146, puis saisissez les six chiffres affichés à l’écran.',
  nextWifi: 'Connectez l’écran à un Wi-Fi 2,4 GHz, associez-le à votre compte et donnez-lui un visage.',
  dark: 'Toujours noir ? Appuyez une fois sur RST sur la carte.',
  another: 'Installer sur une autre carte',

  busy: 'Un autre programme utilise la carte',
  busyHelp: 'Fermez l’Arduino IDE, les moniteurs série et les autres onglets ouverts sur cette page, puis réessayez.',
  silent: 'La carte ne répond pas',
  silentHelp: 'Maintenez BOOT, appuyez brièvement sur RST, puis relâchez BOOT. Connectez ensuite la carte à nouveau.',
  chip: 'Ce n’est pas la bonne carte',
  chipHelp: 'Ce firmware demande un {chip}, et la carte connectée a une autre puce. Rien n’y a été modifié.',
  size: 'Ce n’est pas la bonne carte',
  sizeHelp:
    'Ce firmware demande {flash} Mo de mémoire flash, et la carte connectée en a une autre quantité. Rien n’y a été modifié.',
  download: 'Le firmware n’est pas arrivé en entier',
  downloadHelp: 'Vérifiez votre connexion internet et réessayez. Rien n’a été modifié sur la carte.',
  lost: 'La carte a été débranchée',
  lostHelp: 'Rebranchez-la directement sur l’ordinateur, puis connectez-la à nouveau.',
  broken: 'L’installation ne s’est pas terminée',
  brokenHelp: 'Essayez un autre câble ou un autre port USB, puis connectez la carte à nouveau.',
  halfway:
    'L’écran ne démarrera pas tant qu’une installation n’est pas terminée. La carte n’est pas abîmée : relancez simplement l’installation.',
  again: 'Réessayer',

  noUsb: 'Ce navigateur n’a pas accès aux appareils USB',
  noUsbHelp:
    'Ouvrez cette page dans Chrome ou Edge, sur un ordinateur Windows, Mac ou Linux. Elle ne fonctionne pas sur téléphone ou tablette.',
  copyLink: 'Copier le lien',
  copied: 'Copié',

  help: 'En cas de problème',
  listQ: 'La carte n’est pas dans la liste',
  listA:
    'Beaucoup de câbles USB-C ne servent qu’à charger. Essayez-en un autre, branché directement sur l’ordinateur et non sur un hub. Si la carte n’apparaît toujours pas, maintenez BOOT, appuyez brièvement sur RST, puis relâchez BOOT.',
  linuxQ: 'La connexion échoue sous Linux',
  linuxA:
    'Votre utilisateur doit avoir accès aux ports série. Exécutez cette commande, puis fermez et rouvrez votre session :',
  stopQ: 'Et si ça s’arrête en cours de route ?',
  stopA: 'Vous pouvez recommencer à tout moment. La partie de la puce qui reçoit le firmware ne peut pas être écrasée.',
  dataQ: 'Que deviennent mes données ?',
  dataA:
    'Rien de ce qui est sur la carte n’est envoyé. Cette page télécharge le firmware et l’écrit par USB, c’est tout.',
  log: 'Journal technique',
  logHint:
    'Si cela échoue encore, copiez ce journal et envoyez-le à {mail}. Il contient le numéro de série de la puce.',
  copyLog: 'Copier le journal',

  credit: 'Écriture assurée par esptool-js d’Espressif.',
  licenses: 'Licences',
  apart: 'MOMO n’est affilié ni à Waveshare ni à Espressif.'
};
export default fr;
