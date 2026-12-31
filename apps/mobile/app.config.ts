import type { ExpoConfig } from 'expo/config';
import { withEntitlementsPlist } from 'expo/config-plugins';
import pack from './package.json';
import { withWatch } from './plugins/watch.ts';

// Everything about the two apps that is not code (MOMO-US-611, 612, 614). `expo prebuild` writes the native projects from
// it, so they are never edited by hand and are not in the repository.
//
// MOMO_APP_SERVER is the only server the app talks to. A build to hand out (MOMO_APP_RELEASE=1) has to name it, and it
// has to be https. Without one, the app is for a developer's own machine.
const release = process.env.MOMO_APP_RELEASE === '1';
const server = (process.env.MOMO_APP_SERVER ?? (release ? '' : 'http://localhost:4870')).replace(/\/+$/, '');
if (!URL.canParse(server) || new URL(server).origin !== server)
  throw new Error('MOMO_APP_SERVER 要写成 https://momo.example.com 这样，后面不带路径');
if (release && !server.startsWith('https:')) throw new Error('发出去的 App 只能连 https 的服务器');
if (
  release &&
  /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)|\.local$/.test(new URL(server).hostname)
)
  throw new Error('MOMO_APP_SERVER 是本机或内网地址，别人的手机连不上');
// Goes up with every build that is handed out. The phone refuses to go back to a lower one.
const build = Number(process.env.MOMO_APP_BUILD ?? 1);
if (!Number.isSafeInteger(build) || build < 1) throw new Error('MOMO_APP_BUILD 要填从 1 开始的整数');
// Sign in with Apple (MOMO-US-615) needs a paid developer account. Without one Xcode refuses to sign the app, for a
// simulator too. A build to hand out has it unless told otherwise: whoever signed up with Apple has no other way in.
const apple = process.env.MOMO_APP_APPLE ? process.env.MOMO_APP_APPLE === '1' : release;
// The watch app comes along (MOMO-US-609), which takes Xcode's part for watchOS. `0` leaves it out.
const watch = process.env.MOMO_APP_WATCH !== '0';

const microphone = '和 Momo 通话时用麦克风听你说话。只在通话时使用，挂断就停。';
const bluetooth = '用蓝牙找到旁边的 Momo 圆屏并设置它。只在你打开「设置圆屏」那一页时使用。';

const config: ExpoConfig = {
  name: release ? 'Momo' : 'Momo 开发版',
  slug: 'momo',
  version: pack.version,
  scheme: 'momo',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  platforms: ['ios', 'android'],
  extra: { server, apple, watch, release },
  // Updates come as a new version of the app only. Nothing is loaded from anywhere else.
  updates: { enabled: false },
  ios: {
    // Can be changed until the first version is handed out, never after.
    bundleIdentifier: 'com.meetmomo.momo',
    buildNumber: String(build),
    // Who signs both apps. Without it, each is chosen in Xcode.
    appleTeamId: process.env.MOMO_APP_TEAM,
    supportsTablet: false,
    usesAppleSignIn: apple,
    infoPlist: {
      NSMicrophoneUsageDescription: microphone,
      // For the round display (MOMO-US-627). There is no background mode for it: in the background it ends.
      NSBluetoothAlwaysUsageDescription: bluetooth,
      UIBackgroundModes: ['audio'],
      CFBundleAllowMixedLocalizations: true,
      CFBundleDevelopmentRegion: 'zh-Hans',
      CFBundleLocalizations: ['zh-Hans', 'en'],
      // Besides what iOS itself brings (https and the keychain), packages/display has published algorithms of its own: P-256,
      // HKDF, HMAC and AES-GCM. They prove who is who and protect the Wi-Fi password on its way to the user's own round
      // display. Whether that needs a declaration is for the owner to confirm before a public release, see
      // docs/mobile-app.md.
      ITSAppUsesNonExemptEncryption: false,
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: !release }
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [
        'NSPrivacyCollectedDataTypeUserID',
        // What an invitation asks for: somebody to call in an emergency, and the year of birth.
        'NSPrivacyCollectedDataTypeName',
        'NSPrivacyCollectedDataTypePhoneNumber',
        'NSPrivacyCollectedDataTypeOtherDataTypes',
        'NSPrivacyCollectedDataTypeAudioData',
        'NSPrivacyCollectedDataTypeOtherUserContent'
      ].map(type => ({
        NSPrivacyCollectedDataType: type,
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality']
      }))
    }
  },
  locales: { 'zh-Hans': './assets/zh.json', en: './assets/en.json' },
  android: {
    package: 'com.meetmomo.momo',
    versionCode: build,
    // Tokens and drafts never leave this phone.
    allowBackup: false,
    adaptiveIcon: { foregroundImage: './assets/icon-front.png', backgroundColor: '#fff4ec' },
    // What Bluetooth needs is only in the manifest of modules/bluetooth. This list cannot say that a permission ends with
    // Android 11, or that a search is never used for the location.
    permissions: ['android.permission.RECORD_AUDIO'],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.VIBRATE'
    ]
  },
  plugins: [
    'expo-router',
    'expo-localization',
    ['expo-secure-store', { configureAndroidBackup: true, faceIDPermission: false }],
    [
      'expo-splash-screen',
      { image: './assets/icon-front.png', backgroundColor: '#f6f8fc', dark: { backgroundColor: '#101725' } }
    ],
    [
      'expo-build-properties',
      {
        // Android has an Opus encoder of its own since 10.
        android: { minSdkVersion: 29, usesCleartextTraffic: !release, enableMinifyInReleaseBuilds: true }
      }
    ]
  ],
  experiments: { typedRoutes: true, reactCompiler: false }
};
// The package asks for the permission by being there, whatever is said above.
const withoutApple = (config: ExpoConfig) =>
  withEntitlementsPlist(config, change => {
    delete change.modResults['com.apple.developer.applesignin'];
    return change;
  });
const signed = apple ? config : withoutApple(config);
export default watch ? withWatch(signed) : signed;
