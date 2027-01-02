# 手机 App 的构建和发布

[返回技术计划](../README.md) · 对应故事 [611](../requirements/stories/platform/MOMO-US-611-mobile-chat.md)、[612](../requirements/stories/platform/MOMO-US-612-mobile-call.md)、[613](../requirements/stories/platform/MOMO-US-613-mobile-data.md)、[614](../requirements/stories/platform/MOMO-US-614-mobile-release.md)、[615](../requirements/stories/platform/MOMO-US-615-mobile-accounts.md)、[609](../requirements/stories/platform/MOMO-US-609-watch-with-phone.md)

一套代码做出 iPhone 和安卓两个 App，放在 [apps/mobile](../apps/mobile)。界面和逻辑用 Expo 写，原生代码只有三处：通话的声音在 [modules/voice](../apps/mobile/modules/voice)，设置圆屏用的蓝牙在 [modules/bluetooth](../apps/mobile/modules/bluetooth)，Apple Watch 的连接在 [modules/watch](../apps/mobile/modules/watch)。手表 App 装在 iPhone App 里，见[手表 App 说明](watch-app.md)。App 只连一台服务器，走 [/api/v1](../packages/contract/openapi.json)。

原生工程由 `app.config.ts` 生成，不进仓库，也不要手改。

## 在自己的电脑上运行

iPhone 版要 Xcode 和 CocoaPods，带手表 App 时 Xcode 里还要装 watchOS 平台，安卓版要 Android Studio。先启动本机的服务，再执行：

```bash
cd apps/mobile
MOMO_APP_SERVER=http://localhost:4870 pnpm exec expo run:ios
MOMO_APP_SERVER=http://10.0.2.2:4870 pnpm exec expo run:android
```

开发版的名字是「Momo 开发版」，可以连没有加密的地址。它不能发给别人。

没有 CocoaPods 也能在 iPhone 模拟器里看页面，让 GitHub 编一个。文件只留 3 天，里面没有手表 App，只连这台电脑上的 `http://localhost:4870`：

```bash
gh workflow run mobile.yml --ref <分支> -f simulator=true
gh run download <运行编号> -n momo-simulator
```

解开以后把「Momo 开发版」拖进模拟器。以后只改了页面就不用再编：在 `apps/mobile` 里把页面代码打包成 `main.jsbundle`，换掉 App 里的同名文件，重新签名再装一次。

```bash
MOMO_APP_WATCH=0 pnpm exec expo export:embed --platform ios --dev false --entry-file node_modules/expo-router/entry.js --bundle-output <Momo.app 的位置>/main.jsbundle
codesign --force --sign - --preserve-metadata=entitlements,identifier <Momo.app 的位置>
xcrun simctl install booted <Momo.app 的位置>
```

改了原生模块、图标或 `app.config.ts`，还是要重新编。

## 构建要发出去的版本

| 变量              | 填什么                                                              |
| ----------------- | ------------------------------------------------------------------- |
| `MOMO_APP_RELEASE` | 填 `1`。这时地址必须是 https，不能是本机或内网，否则直接报错          |
| `MOMO_APP_SERVER`  | 服务器地址，例如 `https://momo.example.com`                         |
| `MOMO_APP_BUILD`   | 构建号，从 1 开始，每发一次加 1。手机不接受比已装的更小的号          |
| `MOMO_APP_APPLE`   | 可以不填，默认带 Apple 登录。填 `0` 就不带，见[下面](#用-apple-登录) |
| `MOMO_APP_WATCH`   | 可以不填，默认带[手表 App](watch-app.md)。填 `0` 就不带               |
| `MOMO_APP_TEAM`    | 苹果开发者的团队编号，10 位。iPhone 和手表两个 App 都用它签名         |

版本号在 `apps/mobile/package.json` 的 `version`，改了接口才能用的功能，或者换了[注册前的说明](../packages/wording/src/signup.ts)时要加，不然分不出新旧。手表的 `apps/watch/Config/Shared.xcconfig` 要跟着改。应用编号 `com.meetmomo.momo` 在第一次发出去之前还能改，之后改了就成了另一个 App。

这些变量写进 `apps/mobile/.env.production.local`，这个文件不进仓库。只在终端里 `export` 不够：Xcode 打包时会重新读一遍设置，看不到终端里的变量，做出来的 App 会去连 `localhost`。

```properties
MOMO_APP_RELEASE=1
MOMO_APP_SERVER=https://momo.example.com
MOMO_APP_BUILD=1
```

```bash
cd apps/mobile
(set -a; . ./.env.production.local; pnpm exec expo prebuild --clean)
```

`expo prebuild` 自己不读这个文件，所以要像上面这样从终端传进去，否则生成的是开发版的工程。Xcode 和 Gradle 打包时会读这个文件。

**iPhone**：用 Xcode 打开 `ios/Momo.xcworkspace`，再选 Product › Archive。没有填 `MOMO_APP_TEAM` 时，要先给 Momo 和 MomoWatch 两个目标选同一个开发者账号，手表那边会改到仓库里的工程文件，不要提交。打包好以后先不上传：在 Organizer 里选 Distribute App › Custom › App Store Connect › Export，得到 `.ipa`，做完下面的检查再用 Transporter 上传。

**安卓**：正式的签名证书只生成一次。丢了它，已经装上的人就再也升级不了，只能卸载重装。

```bash
keytool -genkeypair -v -keystore momo.jks -alias momo -keyalg RSA -keysize 4096 -validity 10000
cd android && ./gradlew assembleRelease
```

签名写在自己电脑的 `~/.gradle/gradle.properties` 里，不进仓库：

```properties
android.injected.signing.store.file=/安全的地方/momo.jks
android.injected.signing.store.password=…
android.injected.signing.key.alias=momo
android.injected.signing.key.password=…
```

没有配签名时，Expo 会用调试证书签名，下面的检查会拦下来。证书和口令由运营者保管，至少两份，不放在同一个地方。

## 用 Apple 登录

只有 iPhone 有。服务器和 App 都要设好，按钮才会出现。需要付费的 Apple 开发者账号，免费账号签不了带这项权限的 App。

**在 [Apple 开发者网站](https://developer.apple.com/account/resources)上**，由账号的持有人或管理员做一次：

1. 在 Identifiers 里打开 `com.meetmomo.momo`，勾上 Sign in with Apple，选「Enable as a primary App ID」。
2. 在 Keys 里新建一个密钥，勾上 Sign in with Apple，关联上面的应用编号，下载 `.p8` 文件。它只能下载一次，和签名证书一样由运营者保管，不进仓库。
3. 记下密钥的编号（Key ID）和团队编号（Team ID），两个都是 10 位。

**在服务器的 `.env` 里**填三项，再部署一次。只填一部分，或密钥格式不对，服务器会拒绝启动并说明是哪一项。

| 变量 | 填什么 |
| --- | --- |
| `MOMO_APPLE_TEAM_ID` | 团队编号 |
| `MOMO_APPLE_KEY_ID` | 密钥的编号 |
| `MOMO_APPLE_PRIVATE_KEY` | `.p8` 文件的内容写成一行，怎么写见 [.env.example](../deploy/server/.env.example) |

三项都清空再部署，就关掉了。已经用 Apple 注册的人这时登不进来，因为他们没有口令，已经登录的不受影响。

**App 这边**，发出去的版本默认带这项权限。开发版默认不带，因为没有付费账号时 Xcode 会拒绝签名。有了付费账号后，在开发版上试要打开它：

```bash
MOMO_APP_APPLE=1 MOMO_APP_SERVER=http://localhost:4870 pnpm exec expo run:ios
```

发第一个版本之前，用真的 iPhone 走一遍：注册、退出再登录、全部删除，再到系统设置里看 Momo 已经不在「通过 Apple 登录」的列表里。这几步还没有用真的 Apple 试过。

## 用蓝牙设置圆屏

在「设置 › 设备与登录 › 用蓝牙设置圆屏」里。原生代码只管搜索、连接和收发字节，怎么配对、怎么加密都在 [packages/display](../packages/display)，和网页共用。

- **什么时候用蓝牙**：只在这一页打开时用，而且要人点了才搜索、才连接。别处来的 `momo://` 链接最多打开这一页。离开这一页，或者 App 退到后台，搜索和连接都会结束，所以没有要后台权限。
- **iPhone 的权限**：第一次点「搜索圆屏」时系统才问。
- **安卓的权限**：安卓 12 起是「附近的设备」，并且声明了不用来定位。安卓 10 和 11 把搜索蓝牙算作位置权限，还要打开系统的定位开关，页面上会先说明。这些旧权限只到安卓 11 为止。它们写在模块自己的 [AndroidManifest.xml](../apps/mobile/modules/bluetooth/android/src/main/AndroidManifest.xml) 里，不要搬进 `app.config.ts`，那里写不了这两条限制。
- **要用真机试**：模拟器没有蓝牙。发出去之前，用 iPhone、安卓 12 以上和安卓 10 或 11 各走一遍：搜索、输数字、配 Wi-Fi、绑定、装上脸、中途切到后台。这几步还没有在真机上试过。照着[真机清单](../scripts/README.md#小智设备和手机-app)做，结果会记下来。

## 加密算法的申报

App 里有自己带的公开标准算法：P-256、HKDF、HMAC 和 AES-GCM。它们用来确认手机和圆屏的身份，并保护交给圆屏的 Wi-Fi 密码。除此以外只用系统自带的 https 和钥匙串。

`app.config.ts` 里的 `ITSAppUsesNonExemptEncryption` 现在是 `false`，意思是对苹果说：这个 App 没有用需要申报的加密。**这样说是不是还对，这里没有下结论。** 公开发布之前，由账号的持有人对照 App Store Connect 里关于加密的问题核对一遍，需要申报就改成 `true`，再按苹果的要求交材料。

## 发出去之前检查

```bash
node scripts/check-app.mjs Momo.ipa https://momo.example.com
ANDROID_BUILD_TOOLS=$ANDROID_HOME/build-tools/36.0.0 node scripts/check-app.mjs app-release.apk https://momo.example.com
```

它解开安装包，查有没有密钥、测试账号、开发地址、不加密的连接、多出来的系统权限和调试证书，也查安卓的蓝牙搜索有没有声明不用来定位、位置权限是不是到安卓 11 为止，还有 iPhone 包里的手表 App 在不在，编号、版本和服务器对不对得上。有一项不对就不要发。

改到 App 的 PR 会在 GitHub 上[用同样的步骤编译两个安装包](../.github/workflows/mobile.yml)并做这项检查，用的是假地址和临时证书。它能提前发现编译不过和多出来的权限，不能代替对正式安装包的检查。PR 里的安卓包只编译 arm64 这一种处理器，合进 main 以后四种都编译。

## 发给受邀的人

发给团队以外的人之前，先按[准入 206](../requirements/stories/release/MOMO-US-206-trial-admission.md) 核对。把[安装说明](install-app.md)和账号一起发过去。

- **iPhone**：在 TestFlight 里加上对方的邮箱。发给团队以外的人，第一个版本要等苹果审核。
- **安卓**：把安装包放在只有受邀的人能打开的地方，连同它的 SHA-256 一起发。

## TestFlight 到期提醒

TestFlight 的每个版本从上传那天起 90 天失效，失效后已经装上的也打不开。

第一个版本上传后，以及每次对方能装上新版以后，把这个版本写进 [testflight.json](../apps/mobile/testflight.json)，合进 `main`：

```json
{ "live": { "version": "0.1.0", "build": 1, "uploaded": "2027-01-10" } }
```

`uploaded` 填上传那天，不是对方装上的那天。新版还在等审核时先不要改，因为大家用的还是旧版。

[每天的检查](../.github/workflows/testflight.yml)在剩 14 天、剩 5 天和到期时，各在 GitHub 上开一个 issue。收到第一个就发新版。关掉一个，后面的照样会来。没有发过版本，或者不再发了，`live` 写 `null`，就不会提醒。随时可以自己看还剩几天：

```bash
node scripts/testflight.mjs
```

- **谁能收到**：在 GitHub 上关注（Watch › All Activity）这个仓库、并且打开了邮件通知的人。没人关注，就没人收到。发第一个版本之前先试一次：另开一个分支，把 `uploaded` 写成 80 天前，在 Actions 里对这个分支手动运行 TestFlight，看邮件到没到，再关掉那个 issue。
- **会自己停**：公开仓库 60 天没有动静，GitHub 会停掉所有定时任务，也就不再提醒。上传后把失效日期也记进日历，停了就用 `gh workflow enable testflight.yml` 打开。
- **它不知道什么**：日期是人填的，没有向苹果核对。上传后忘了写，第一个版本就没有提醒，后面的版本会继续提醒旧版。

## 让旧版停用

旧版有严重问题时，在服务器上执行：

```bash
./momo.sh app ios 1.2.0
./momo.sh app android 1.2.0
```

低于这个版本的 App 会在 10 秒内停止收发，打开后只显示「请更新 App」。先确认新版已经能装，再执行。对话和记忆都在服务器上，不受影响。

换了注册前的说明以后也要这样做一次。旧版里还是旧的说明，同意不了新的：不能注册，老账号也发不出消息，只会看到一句请更新 App。同意是跟着账号的，等不及新版的人可以先在网页上登录并同意，再回旧版里接着聊。0.1.2 是带着 `2027-01-01-2` 那份说明的第一个版本，它发出去以后，把两个最低版本都设成 `0.1.2`。0.1.1 里还是前一份，同意不了现在的说明。停用以后旧版里也不能导出和删除了，更新以前可以用网页。

## 崩溃报告

App 崩溃后，下次打开时把出错位置发给自己的服务器，在日志里是 `app_crash`：

```bash
./momo.sh logs api | grep app_crash
```

里面有版本、系统、机型、错误种类和代码位置，没有报错的文字、聊天内容、账号和令牌。代码位置是打包后的行列号，要用同一次构建的 source map 还原。原生代码崩溃时，iPhone 看 App Store Connect 里 TestFlight 的崩溃记录，安卓现在收不到。

App 里没有广告、行为统计和第三方的崩溃服务。

## 平台的隐私说明怎么填

| 收集什么               | 发给谁                               | 用来做什么         |
| ---------------------- | ------------------------------------ | ------------------ |
| 账号名                 | Momo 的服务器                        | 登录               |
| Apple 给这个 App 的用户编号（用 Apple 登录时） | Momo 的服务器 | 登录 |
| 出生年份、紧急联系人（邀请注册时，联系人以后可以换） | Momo 的服务器 | 确认成年、危机时联系 |
| 消息和回复             | Momo 的服务器，写回复的外部模型服务  | 聊天、记忆         |
| 通话时的录音           | Momo 的服务器，转文字的服务，不保存  | 把说的话转成文字   |
| 回复的文字（开了朗读） | 合成声音的外部服务                   | 念出来             |
| 崩溃位置、机型         | Momo 的服务器                        | 修问题             |
| 圆屏的编号、给它起的名字（绑定圆屏时） | Momo 的服务器 | 在设备列表里认出它 |

圆屏的 Wi-Fi 密码不在表里：手机用蓝牙加密后直接交给圆屏，不存在手机里，也不发给服务器。附近有哪些蓝牙设备也只在手机上看，不记录，不用来判断位置。

App 自己只连 `MOMO_APP_SERVER` 这一个地址，用 Apple 登录时由系统去连 Apple，外部服务都由服务器去连。实际用了哪几家由服务器的配置决定，在 App 的「设置」里能看到。填表前按当时的配置核对一遍，并抓一次完整使用过程的网络请求对照。
