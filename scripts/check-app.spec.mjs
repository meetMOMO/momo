import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problems } from './check-app.mjs';

// MOMO-US-614 AC 3, on made-up packages.
const server = 'https://momo.example.com';
const config = (extra = {}) => Buffer.from(JSON.stringify({ name: 'Momo', extra: { server }, ...extra }));
const plist = {
  CFBundleIdentifier: 'com.meetmomo.momo',
  CFBundleShortVersionString: '0.1.0',
  CFBundleVersion: '7',
  UIBackgroundModes: ['audio'],
  NSMicrophoneUsageDescription: '通话',
  NSBluetoothAlwaysUsageDescription: '圆屏',
  NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: false }
};
const watch = {
  CFBundleIdentifier: 'com.meetmomo.momo.watchkitapp',
  WKCompanionAppBundleIdentifier: 'com.meetmomo.momo',
  WKRunsIndependentlyOfCompanionApp: true,
  CFBundleShortVersionString: '0.1.0',
  CFBundleVersion: '7',
  MomoServer: server
};
const manifest = `
E: uses-permission (line=11)
  A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.INTERNET" (Raw: "android.permission.INTERNET")
E: uses-permission (line=12)
  A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.RECORD_AUDIO" (Raw: "android.permission.RECORD_AUDIO")
E: application (line=20)
  A: http://schemas.android.com/apk/res/android:allowBackup(0x01010280)=false
  A: http://schemas.android.com/apk/res/android:usesCleartextTraffic(0x010104ec)=false
`;
// What the round display needs (MOMO-US-627), with the numbers as aapt2 prints them.
const asks = (name, more = '') => `E: uses-permission (line=13)
  A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.permission.${name}" (Raw: "android.permission.${name}")
${more}`;
const until = version => `  A: http://schemas.android.com/apk/res/android:maxSdkVersion(0x01010271)=${version}\n`;
const never = '  A: http://schemas.android.com/apk/res/android:usesPermissionFlags(0x01010643)=0x00010000\n';
const bluetooth = [
  asks('BLUETOOTH_SCAN', never),
  asks('BLUETOOTH_CONNECT'),
  asks('BLUETOOTH', until(30)),
  asks('BLUETOOTH_ADMIN', until(30)),
  asks('ACCESS_FINE_LOCATION', until(30))
].join('');
const files = {
  'Payload/Momo.app/EXConstants.bundle/app.config': config(),
  'main.jsbundle': Buffer.from('http://localhost:8081'),
  'Payload/Momo.app/Watch/MomoWatch.app/PrivacyInfo.xcprivacy': Buffer.from('')
};

test('614.3 · 正常的包没有问题', () => {
  assert.deepEqual(problems({ files, server, plist, watch }), []);
  assert.deepEqual(problems({ files, server, manifest, certificate: 'Signer #1 certificate DN: CN=Momo' }), []);
});

test('627.1 · 蓝牙权限只能是说好的样子：搜索不用来定位，位置权限到安卓 11 为止', () => {
  const found = manifest => problems({ files, server, manifest, certificate: 'Signer #1 certificate DN: CN=Momo' });
  assert.deepEqual(found(manifest + bluetooth), []);
  for (const [changed, part] of [
    [bluetooth.replace(never, ''), 'BLUETOOTH_SCAN 没有说明不用来定位'],
    [bluetooth.replace('0x00010000', '0x00000000'), 'BLUETOOTH_SCAN 没有说明不用来定位'],
    [asks('BLUETOOTH_SCAN', never) + asks('ACCESS_FINE_LOCATION'), 'ACCESS_FINE_LOCATION 要到安卓 11 为止'],
    [bluetooth.replaceAll('=30', '=36'), 'ACCESS_FINE_LOCATION 要到安卓 11 为止'],
    [bluetooth + asks('ACCESS_COARSE_LOCATION', until(30)), '多了一项权限：android.permission.ACCESS_COARSE_LOCATION'],
    [bluetooth + asks('BLUETOOTH_ADVERTISE'), '多了一项权限：android.permission.BLUETOOTH_ADVERTISE'],
    [bluetooth + asks('ACCESS_BACKGROUND_LOCATION'), '多了一项权限：android.permission.ACCESS_BACKGROUND_LOCATION']
  ])
    assert.ok(
      found(manifest + changed).some(line => line.includes(part)),
      `没有报出：${part}\n${found(manifest + changed).join('\n')}`
    );
  const background = problems({
    files,
    server,
    plist: { ...plist, UIBackgroundModes: ['audio', 'bluetooth-central'] },
    watch
  });
  assert.deepEqual(background, ['iPhone 版多了后台权限：bluetooth-central']);
});

test('614.3 · 编译后的文字一条挨着一条，前后紧跟别的字母也查得出来', () => {
  const found = text => problems({ files: { ...files, 'main.jsbundle': Buffer.from(text) }, server, plist, watch });
  for (const [text, part] of [
    ['objetokensk-abcdefghijklmnopqrstuvwxisLoading', '模型服务的密钥'],
    ['drawaLTAIabcdefghijklmnop', '阿里云的密钥'],
    ['nameAKIAABCDEFGHIJKLMNOPnext', 'AWS 的密钥'],
    ['tokeneyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.x', '登录令牌'],
    ['isLighttp://192.168.1.2:3000/api', 'http://192.168.1.2:3000'],
    ['namesynthetic-apassword', '测试账号'],
    ['passwordlocal-apiHost', '数据库的账号']
  ])
    assert.ok(
      found(text).some(line => line.includes(part)),
      `没有报出：${part}`
    );
});

// Whoever has one of these can publish an app that passes for ours.
const signing = ['assets/dist.p12', 'Payload/Momo.app/AuthKey.p8', 'res/raw/upload.jks', 'assets/release.keystore'];
test('614.3 · 密钥、内网地址、开发版、不加密的连接和多出来的权限都会报出来', () => {
  const bad = problems({
    files: {
      'assets/app.config': config({ name: 'Momo 开发版', extra: { server: 'http://192.168.1.2:3000' } }),
      'main.jsbundle': Buffer.from('x sk-abcdefghijklmnopqrstuvwx y http://10.0.0.8:3000/api'),
      'assets/.env': Buffer.from(''),
      ...Object.fromEntries(signing.map(name => [name, Buffer.from('')]))
    },
    server,
    plist: { ...plist, NSCameraUsageDescription: '', NSAppTransportSecurity: { NSAllowsLocalNetworking: true } },
    manifest: manifest.replaceAll('=false', '=true').replace('INTERNET', 'READ_CONTACTS'),
    certificate: 'Signer #1 certificate DN: C=US, O=Android, CN=Android Debug'
  });
  for (const part of [
    '会连 http://192.168.1.2:3000',
    '开发版',
    '模型服务的密钥',
    'http://10.0.0.8:3000',
    '.env',
    ...signing.map(name => `不该有 ${name}`),
    'NSCameraUsageDescription',
    'iPhone 版允许不加密',
    '安卓版允许不加密',
    '系统备份',
    'READ_CONTACTS',
    '正式的证书'
  ])
    assert.ok(
      bad.some(line => line.includes(part)),
      `没有报出：${part}\n${bad.join('\n')}`
    );
});

test('609.8 · 手表 App 不在里面，或者编号、版本、构建号、服务器对不上，都会报出来；设好不带就不报', () => {
  const found = (change, more = {}) =>
    problems({ files, server, plist, watch: change && { ...watch, ...change }, ...more }).join('\n');
  assert.match(found(undefined), /没有手表 App/);
  for (const [change, part] of [
    [{ CFBundleIdentifier: 'com.other.watchkitapp' }, '编号'],
    [{ WKCompanionAppBundleIdentifier: 'com.other' }, '所属 App'],
    [{ CFBundleShortVersionString: '0.0.9' }, '版本号'],
    [{ CFBundleVersion: '6' }, '构建号'],
    [{ MomoServer: 'https://other.example.com' }, '服务器'],
    [{ WKRunsIndependentlyOfCompanionApp: undefined }, '离开手机'],
    [{ NSAppTransportSecurity: { NSAllowsLocalNetworking: true } }, '不加密']
  ])
    assert.ok(found(change).includes(part), `没有报出：${part}`);
  const unsaid = Object.fromEntries(Object.entries(files).filter(([name]) => !name.endsWith('.xcprivacy')));
  assert.match(found({}, { files: unsaid }), /隐私清单/);
  const bare = {
    files: { 'Payload/Momo.app/EXConstants.bundle/app.config': config({ extra: { server, watch: false } }) }
  };
  assert.equal(found(undefined, bare), '');
  assert.match(found({}, bare), /多了手表 App/);
});
