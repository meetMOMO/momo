import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problems } from './check-app.mjs';

// MOMO-US-614 AC 3, on made-up packages.
const server = 'https://momo.example.com';
const config = (extra = {}) => Buffer.from(JSON.stringify({ name: 'Momo', extra: { server }, ...extra }));
const plist = {
  UIBackgroundModes: ['audio'],
  NSMicrophoneUsageDescription: '通话',
  NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: false }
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
const files = {
  'Payload/Momo.app/EXConstants.bundle/app.config': config(),
  'main.jsbundle': Buffer.from('http://localhost:8081')
};

test('614.3 · 正常的包没有问题', () => {
  assert.deepEqual(problems({ files, server, plist }), []);
  assert.deepEqual(problems({ files, server, manifest, certificate: 'Signer #1 certificate DN: CN=Momo' }), []);
});

test('614.3 · 编译后的文字一条挨着一条，前后紧跟别的字母也查得出来', () => {
  const found = text => problems({ files: { ...files, 'main.jsbundle': Buffer.from(text) }, server, plist });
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

test('614.3 · 密钥、内网地址、开发版、不加密的连接和多出来的权限都会报出来', () => {
  const bad = problems({
    files: {
      'assets/app.config': config({ name: 'Momo 开发版', extra: { server: 'http://192.168.1.2:3000' } }),
      'main.jsbundle': Buffer.from('x sk-abcdefghijklmnopqrstuvwx y http://10.0.0.8:3000/api'),
      'assets/.env': Buffer.from('')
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
