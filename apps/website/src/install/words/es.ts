import type { Words } from './en';

const es: Words = {
  title: 'Instalar el firmware de MOMO',
  heading: 'Pon a MOMO en tu pantalla redonda',
  lead: 'Conecta la placa a este ordenador e instala el firmware directamente desde esta página. No hay que descargar nada más.',
  language: 'Idioma',

  board: 'Placa',
  firmware: 'Firmware {version}',
  loading: 'Buscando el firmware más reciente…',
  model:
    'Comprueba primero el nombre del modelo. Hay placas parecidas con otra pantalla, y esta página no puede distinguirlas.',

  connect: 'Conectar la placa',
  connectHint: 'Usa un cable USB-C que transmita datos. En la lista, elige «USB JTAG/serial debug unit».',
  connecting: 'Conectando con la placa…',

  found: 'Placa encontrada',
  keeps: 'El wifi, la cuenta vinculada y el personaje se quedan como están.',
  wipes: 'MOMO todavía no está en esta placa. La instalación borra todo lo que hay en ella, y no se puede deshacer.',
  startFresh: 'Borrarlo todo y empezar de cero',
  startFreshHint: 'Se perderán el wifi, la cuenta vinculada y el personaje. No se puede deshacer.',
  install: 'Instalar {version}',
  eraseInstall: 'Borrar e instalar {version}',
  cancel: 'Cancelar',

  downloading: 'Descargando el firmware',
  erasing: 'Borrando la placa. Puede tardar hasta dos minutos.',
  writing: 'Escribiendo el firmware',
  checking: 'Comprobando lo que se ha escrito',
  stay: 'No quites el cable ni cierres esta página.',

  done: 'MOMO está instalado',
  doneKept: 'La pantalla se reinicia con tu personaje y tus ajustes.',
  doneFresh: 'La pantalla se reinicia y te pide que la configures.',
  nextApp:
    'Abre la app de MOMO en tu móvil, inicia sesión y ve a Settings → Devices and logins → Set up a round display over Bluetooth. También sirve la página web de MOMO en Chrome o Edge.',
  nextPick: 'Elige MOMO146 y escribe los seis dígitos que aparecen en la pantalla.',
  nextWifi: 'Conecta la pantalla a una red wifi de 2,4 GHz, vincúlala a tu cuenta y ponle una cara.',
  dark: '¿Sigue apagada? Pulsa RST en la placa una vez.',
  another: 'Instalar en otra placa',

  busy: 'Otro programa está usando la placa',
  busyHelp: 'Cierra el Arduino IDE, los monitores serie y las demás pestañas con esta página, e inténtalo de nuevo.',
  silent: 'La placa no responde',
  silentHelp: 'Mantén pulsado BOOT, pulsa y suelta RST, y después suelta BOOT. Luego vuelve a conectarla.',
  chip: 'Esta es otra placa',
  chipHelp: 'Este firmware necesita un {chip}, y la placa conectada tiene otro chip. No se ha cambiado nada en ella.',
  size: 'Esta es otra placa',
  sizeHelp:
    'Este firmware necesita {flash} MB de memoria flash, y la placa conectada tiene otra cantidad. No se ha cambiado nada en ella.',
  download: 'El firmware no ha llegado completo',
  downloadHelp: 'Comprueba tu conexión a internet e inténtalo de nuevo. No se ha cambiado nada en la placa.',
  lost: 'La placa se ha desconectado',
  lostHelp: 'Enchúfala de nuevo directamente al ordenador y vuelve a conectarla.',
  broken: 'La instalación no ha terminado',
  brokenHelp: 'Prueba con otro cable u otro puerto USB y vuelve a conectarla.',
  halfway:
    'La pantalla no arrancará hasta que termine una instalación. La placa no está dañada, así que basta con instalar de nuevo.',
  again: 'Intentar de nuevo',

  noUsb: 'Este navegador no puede acceder a dispositivos USB',
  noUsbHelp:
    'Abre esta página en Chrome o Edge en un ordenador con Windows, macOS o Linux. En móviles y tabletas no funciona.',
  copyLink: 'Copiar el enlace',
  copied: 'Copiado',

  help: 'Si algo no funciona',
  listQ: 'La placa no aparece en la lista',
  listA:
    'Muchos cables USB-C solo sirven para cargar. Prueba con otro y conéctalo directamente al ordenador, no a un concentrador. Si la placa sigue sin aparecer, mantén pulsado BOOT, pulsa y suelta RST, y después suelta BOOT.',
  linuxQ: 'No se conecta en Linux',
  linuxA: 'Tu usuario necesita acceso a los puertos serie. Ejecuta este comando, cierra la sesión y vuelve a entrar:',
  stopQ: '¿Y si se detiene a la mitad?',
  stopA: 'Puedes volver a instalar cuando quieras. La parte del chip que recibe el firmware no se puede sobrescribir.',
  dataQ: '¿Qué pasa con mis datos?',
  dataA:
    'Nada de lo que hay en la placa se envía a ningún sitio. Esta página descarga el firmware y lo escribe por USB.',
  log: 'Registro técnico',
  logHint: 'Si sigue fallando, copia este registro y envíalo a {mail}. Contiene el número de serie del chip.',
  copyLog: 'Copiar el registro',

  credit: 'Escribe con esptool-js, de Espressif.',
  licenses: 'Licencias',
  apart: 'MOMO no está afiliado a Waveshare ni a Espressif.'
};
export default es;
