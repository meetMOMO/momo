import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';

// MOMO-US-614: what a build that is handed out refuses.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
const build = async (env: Record<string, string>) => {
  vi.resetModules();
  for (const name of ['MOMO_APP_RELEASE', 'MOMO_APP_SERVER', 'MOMO_APP_BUILD', 'MOMO_APP_APPLE'])
    vi.stubEnv(name, env[name]);
  return (await import('../app.config')).default;
};

test('614 · 发出去的版本只能连写明的 https 服务器', async () => {
  const server = 'https://momo.example.com';
  const app = await build({ MOMO_APP_RELEASE: '1', MOMO_APP_SERVER: `${server}/`, MOMO_APP_BUILD: '7' });
  expect(app).toMatchObject({
    name: 'Momo',
    extra: { server },
    ios: { buildNumber: '7' },
    android: { versionCode: 7 }
  });
  expect(JSON.stringify(app.ios?.infoPlist?.NSAppTransportSecurity)).not.toContain('true');
  for (const address of [
    undefined,
    'http://momo.example.com',
    'https://localhost:4870',
    'https://192.168.1.2',
    'https://172.20.0.3',
    'https://mac.local',
    'https://momo.example.com/api'
  ])
    await expect(
      build({ MOMO_APP_RELEASE: '1', ...(address && { MOMO_APP_SERVER: address }) }),
      String(address)
    ).rejects.toThrow();
  await expect(build({ MOMO_APP_BUILD: '0' })).rejects.toThrow('MOMO_APP_BUILD');
});

// The router adds a page that the layout does not name, and anybody could open that one, by a link too.
test('611 · App 的每一页都写明登录以后还是以前才打得开，设置、会话和通话都要登录', () => {
  const app = new URL('../app/', import.meta.url);
  const layout = readFileSync(new URL('_layout.tsx', app), 'utf8');
  const groups = layout.matchAll(/<Stack\.Protected guard=\{stage === '(\w+)'(.*?)<\/Stack\.Protected>/gs);
  const named = [...groups].flatMap(([, stage, pages]) =>
    [...pages!.matchAll(/<Stack\.Screen name="([^"]+)"/g)].map(([, page]) => [page!, stage!] as const)
  );
  const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).flatMap(file =>
    file.endsWith('.tsx') && file !== '_layout.tsx' ? file.replace('.tsx', '') : []
  );
  expect(named.map(([page]) => page).sort()).toEqual(pages.sort());
  expect(named.flatMap(([page, stage]) => (stage === 'signed_in' ? [] : page)).sort()).toEqual([
    'deleted',
    'login',
    'recover',
    'signup'
  ]);
});

test('614 · 开发版看名字就知道，不会和正式版弄混', async () => {
  expect((await build({})).name).toBe('Momo 开发版');
});

test('615.9 · 发出去的版本默认能通过 Apple 登录，开发版默认不带，都能单独改', async () => {
  const handedOut = { MOMO_APP_RELEASE: '1', MOMO_APP_SERVER: 'https://momo.example.com' };
  for (const [env, on] of [
    [handedOut, true],
    [{ ...handedOut, MOMO_APP_APPLE: '0' }, false],
    [{}, false],
    [{ MOMO_APP_APPLE: '1' }, true]
  ] as const) {
    const app = await build(env);
    expect([app.extra?.apple, app.ios?.usesAppleSignIn], JSON.stringify(env)).toEqual([on, on]);
    // Otherwise the package asks for the permission by itself, and Xcode refuses to sign without a paid account.
    expect('entitlements' in ((app as any).mods?.ios ?? {}), JSON.stringify(env)).toBe(!on);
  }
});

test('627.1 · iPhone 用两种语言说明蓝牙做什么，不要后台权限', async () => {
  const { ios, locales } = await build({});
  const asked = Object.entries(ios!.infoPlist!).filter(([key]) => key.endsWith('UsageDescription'));
  expect(asked.map(([key]) => key)).toEqual(['NSMicrophoneUsageDescription', 'NSBluetoothAlwaysUsageDescription']);
  expect(ios!.infoPlist!.UIBackgroundModes).toEqual(['audio']);
  const said = (file: unknown) => JSON.parse(readFileSync(new URL(`../${String(file)}`, import.meta.url), 'utf8')).ios;
  expect(said(locales!['zh-Hans'])).toEqual(Object.fromEntries(asked));
  expect(Object.keys(said(locales!.en))).toEqual(asked.map(([key]) => key));
});

test('627.1 · 安卓的蓝牙权限不用来定位，旧系统要的位置权限到安卓 11 为止', async () => {
  const manifest = readFileSync(
    new URL('../modules/bluetooth/android/src/main/AndroidManifest.xml', import.meta.url),
    'utf8'
  );
  const asked = [...manifest.matchAll(/<uses-permission\s([^>]*)\/>/g)].map(([, element]) =>
    Object.fromEntries([...element!.matchAll(/android:(\w+)="([^"]*)"/g)].map(([, key, value]) => [key, value]))
  );
  expect(asked).toEqual([
    { name: 'android.permission.BLUETOOTH_SCAN', usesPermissionFlags: 'neverForLocation' },
    { name: 'android.permission.BLUETOOTH_CONNECT' },
    { name: 'android.permission.BLUETOOTH', maxSdkVersion: '30' },
    { name: 'android.permission.BLUETOOTH_ADMIN', maxSdkVersion: '30' },
    { name: 'android.permission.ACCESS_FINE_LOCATION', maxSdkVersion: '30' }
  ]);
  // Named here as well they would come without those limits.
  expect((await build({})).android!.permissions).toEqual(['android.permission.RECORD_AUDIO']);
});
