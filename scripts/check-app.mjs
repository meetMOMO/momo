import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Looks into an app package before it is handed out (MOMO-US-614): node scripts/check-app.mjs <.ipa 或 .apk> <服务器地址>
// It finds what must never be in there: keys, test accounts, addresses for development, and an app that would talk to
// something without encryption. Everything is read from the package itself, not from the settings it was built with.
const run = (command, args, options = {}) =>
  execFileSync(command, args, { maxBuffer: 1024 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...options });

// A compiled app keeps its texts back to back, so a key may follow a letter directly. None of these can ask for a word
// to begin or end.
const secrets = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, '私钥'],
  [/sk-[A-Za-z0-9_-]{20,}/, '模型服务的密钥'],
  [/LTAI[A-Za-z0-9]{12,}/, '阿里云的密钥'],
  [/AKIA[A-Z0-9]{16}/, 'AWS 的密钥'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./, '登录令牌'],
  [/momo_migrate|local-migrate|local-api|postgres:\/\//, '数据库的账号'],
  [/synthetic-[a-z]/, '测试账号']
];
// Addresses of a developer's machine or a network at home. Names inside React Native and Expo are not used in a
// release, so only what the app itself was told counts for `localhost`.
const inside = /(?:wss?|https?):\/\/(?:127\.\d|10\.\d|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)[\w.:]*/;

// What a manifest asks for, as aapt2 prints it. `last`: the newest Android that still sees it.
const neverForLocation = 0x10000;
const permissions = manifest =>
  manifest
    .split(/^\s*E: /m)
    .filter(element => element.startsWith('uses-permission'))
    .map(element => {
      const value = attribute =>
        Number(new RegExp(`:${attribute}\\([^)]*\\)=(?:\\(type 0x\\w+\\))?(\\w+)`).exec(element)?.[1]);
      return {
        name: /:name\([^)]*\)="([^"]*)"/.exec(element)?.[1] ?? '',
        last: value('maxSdkVersion'),
        flags: value('usesPermissionFlags')
      };
    });

// `files` maps names to bytes. Returns one line for every problem.
export function problems({ files, server, plist, watch, manifest, certificate }) {
  const found = [];
  const configs = Object.keys(files).filter(name => /(?:^|\/)app\.config$/.test(name));
  if (!configs.length) found.push('没找到 app.config，不知道 App 会连哪里');
  for (const name of configs) {
    const { extra, name: title } = JSON.parse(files[name].toString('utf8'));
    if (extra?.server !== server) found.push(`App 会连 ${extra?.server}，不是 ${server}`);
    if (/开发/.test(title ?? '')) found.push('这是开发版，构建时要设 MOMO_APP_RELEASE=1');
  }
  if (!server.startsWith('https://')) found.push('服务器地址不是 https');
  for (const [name, bytes] of Object.entries(files)) {
    const text = bytes.toString('latin1');
    for (const [pattern, what] of secrets) if (pattern.test(text)) found.push(`${name} 里有${what}`);
    const address = inside.exec(text)?.[0];
    if (address) found.push(`${name} 里有内网地址 ${address}`);
    if (/(?:^|\/)\.env|\.(?:p12|p8|jks|keystore|mobileprovision\.bak)$/.test(name)) found.push(`不该有 ${name}`);
  }
  if (plist) {
    const transport = plist.NSAppTransportSecurity ?? {};
    if (transport.NSAllowsArbitraryLoads || transport.NSAllowsLocalNetworking || transport.NSExceptionDomains)
      found.push('iPhone 版允许不加密的连接');
    const modes = (plist.UIBackgroundModes ?? []).filter(mode => mode !== 'audio');
    if (modes.length) found.push(`iPhone 版多了后台权限：${modes.join('、')}`);
    const asks = Object.keys(plist).filter(key => /UsageDescription$/.test(key));
    for (const key of asks)
      if (!['NSMicrophoneUsageDescription', 'NSBluetoothAlwaysUsageDescription'].includes(key))
        found.push(`iPhone 版多了一项系统权限：${key}`);
  }
  if (plist) found.push(...watchProblems({ files, server, plist, watch }));
  if (manifest !== undefined) {
    const no = name => new RegExp(`${name}[^\\n]*=(?:false|\\(type 0x12\\)0x0\\b)`).test(manifest);
    if (!no('usesCleartextTraffic')) found.push('安卓版允许不加密的连接');
    if (!no('allowBackup')) found.push('安卓版会把数据放进系统备份');
    if (/debuggable[^\n]*=(?:true|\(type 0x12\)0xffffffff)/.test(manifest)) found.push('安卓版可以被调试');
    const allowed =
      /INTERNET|ACCESS_NETWORK_STATE|RECORD_AUDIO|MODIFY_AUDIO_SETTINGS|FOREGROUND_SERVICE(?:_MICROPHONE)?|POST_NOTIFICATIONS|DETECT_SCREEN_CAPTURE|USE_BIOMETRIC|USE_FINGERPRINT|DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION|BLUETOOTH_SCAN|BLUETOOTH_CONNECT/;
    for (const { name, last, flags } of permissions(manifest)) {
      // Searching over Bluetooth counted as location up to Android 11 (30). Newer versions must not see these.
      if (/\.(?:BLUETOOTH|BLUETOOTH_ADMIN|ACCESS_FINE_LOCATION)$/.test(name)) {
        if (!(last <= 30)) found.push(`安卓版的 ${name} 要到安卓 11 为止（maxSdkVersion=30）`);
      } else if (!new RegExp(`\\.(?:${allowed.source})$`).test(name)) found.push(`安卓版多了一项权限：${name}`);
      if (/\.BLUETOOTH_SCAN$/.test(name) && flags !== neverForLocation)
        found.push(`安卓版的 ${name} 没有说明不用来定位（neverForLocation）`);
    }
  }
  if (certificate !== undefined && (/CN=Android Debug/i.test(certificate) || !certificate.trim()))
    found.push('安卓版没有用正式的证书签名');
  return found;
}

// The watch app inside the iPhone app (MOMO-US-609). iOS does not install one that belongs to another app, and Apple
// refuses one with another version. A build without it says so in its settings.
function watchProblems({ files, server, plist, watch }) {
  const settings = Object.entries(files).find(([name]) => /(?:^|\/)app\.config$/.test(name));
  const wanted = settings && JSON.parse(settings[1].toString('utf8')).extra?.watch !== false;
  if (!watch) return wanted ? ['里面没有手表 App。不想带的话，构建时要设 MOMO_APP_WATCH=0'] : [];
  if (!wanted) return ['里面多了手表 App，设置里写的是不带'];
  const found = [];
  const same = (name, what, expected = plist[name]) => {
    if (watch[name] !== expected) found.push(`手表 App 的${what}是 ${watch[name]}，应该是 ${expected}`);
  };
  same('CFBundleIdentifier', '编号', `${plist.CFBundleIdentifier}.watchkitapp`);
  same('WKCompanionAppBundleIdentifier', '所属 App', plist.CFBundleIdentifier);
  same('CFBundleShortVersionString', '版本号');
  same('CFBundleVersion', '构建号');
  same('MomoServer', '服务器', server);
  if (!Object.keys(files).some(name => /\/Watch\/[^/]+\.app\/PrivacyInfo\.xcprivacy$/.test(name)))
    found.push('手表 App 里没有隐私清单（PrivacyInfo.xcprivacy），苹果会拒收');
  if (watch.WKRunsIndependentlyOfCompanionApp !== true) found.push('手表 App 离开手机就不能用');
  const transport = watch.NSAppTransportSecurity ?? {};
  if (transport.NSAllowsArbitraryLoads || transport.NSAllowsLocalNetworking || transport.NSExceptionDomains)
    found.push('手表 App 允许不加密的连接');
  return found;
}

function read(file) {
  const names = run('unzip', ['-Z1', file]).toString('utf8').split('\n');
  const files = {};
  for (const name of names)
    // Pictures and fonts hold no text of ours.
    if (name && !/\/$|\.(?:png|webp|jpg|ttf|otf|car)$/i.test(name))
      files[name] = run('unzip', ['-p', file, name.replace(/[[\]*?\\]/g, '\\$&')]);
  return files;
}

function main([file, server]) {
  if (!/\.(?:ipa|apk)$/.test(file ?? '') || !server) {
    console.error('用法：node scripts/check-app.mjs <Momo.ipa 或 momo.apk> <https://服务器地址>');
    process.exit(2);
  }
  const given = { files: read(file), server: server.replace(/\/+$/, '') };
  if (file.endsWith('.ipa')) {
    const plist = place => {
      const name = Object.keys(given.files).find(name => place.test(name));
      const json = name && execFileSync('plutil', ['-convert', 'json', '-o', '-', '-'], { input: given.files[name] });
      return json && JSON.parse(json.toString('utf8'));
    };
    given.plist = plist(/^Payload\/[^/]+\.app\/Info\.plist$/);
    if (!given.plist) throw new Error('包里没有 Info.plist');
    given.watch = plist(/^Payload\/[^/]+\.app\/Watch\/[^/]+\.app\/Info\.plist$/);
  } else {
    // From the Android SDK, which whoever built the package has.
    const tools = process.env.ANDROID_BUILD_TOOLS;
    if (!tools) throw new Error('要设 ANDROID_BUILD_TOOLS，例如 $ANDROID_HOME/build-tools/36.0.0');
    given.manifest = run(`${tools}/aapt2`, ['dump', 'xmltree', file, '--file', 'AndroidManifest.xml']).toString('utf8');
    given.certificate = run(`${tools}/apksigner`, ['verify', '--print-certs', file]).toString('utf8');
  }
  const found = problems(given);
  for (const problem of found) console.error(`✗ ${problem}`);
  if (found.length) process.exit(1);
  const { size } = { size: readFileSync(file).length };
  console.log(`✓ ${file}（${(size / 1024 / 1024).toFixed(1)} MB）没有发现问题，只会连 ${given.server}`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
