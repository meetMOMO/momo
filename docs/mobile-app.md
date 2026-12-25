# 手机 App 的构建和发布

[返回技术计划](../README.md) · 对应故事 [611](../requirements/stories/platform/MOMO-US-611-mobile-chat.md)、[612](../requirements/stories/platform/MOMO-US-612-mobile-call.md)、[613](../requirements/stories/platform/MOMO-US-613-mobile-data.md)、[614](../requirements/stories/platform/MOMO-US-614-mobile-release.md)

一套代码做出 iPhone 和安卓两个 App，放在 [apps/mobile](../apps/mobile)。界面和逻辑用 Expo 写，只有通话的声音是原生代码，在 [modules/voice](../apps/mobile/modules/voice)。App 只连一台服务器，走 [/api/v1](../packages/contract/openapi.json)。

原生工程由 `app.config.ts` 生成，不进仓库，也不要手改。

## 在自己的电脑上运行

iPhone 版要 Xcode 和 CocoaPods，安卓版要 Android Studio。先启动本机的服务，再执行：

```bash
cd apps/mobile
MOMO_APP_SERVER=http://localhost:4870 pnpm exec expo run:ios
MOMO_APP_SERVER=http://10.0.2.2:4870 pnpm exec expo run:android
```

开发版的名字是「Momo 开发版」，可以连没有加密的地址。它不能发给别人。

## 构建要发出去的版本

| 变量              | 填什么                                                              |
| ----------------- | ------------------------------------------------------------------- |
| `MOMO_APP_RELEASE` | 填 `1`。这时地址必须是 https，不能是本机或内网，否则直接报错          |
| `MOMO_APP_SERVER`  | 服务器地址，例如 `https://momo.example.com`                         |
| `MOMO_APP_BUILD`   | 构建号，从 1 开始，每发一次加 1。手机不接受比已装的更小的号          |

版本号在 `apps/mobile/package.json` 的 `version`，改了接口才能用的功能时要加。应用编号 `com.meetmomo.momo` 在第一次发出去之前还能改，之后改了就成了另一个 App。

三个变量写进 `apps/mobile/.env.production.local`，这个文件不进仓库。只在终端里 `export` 不够：Xcode 打包时会重新读一遍设置，看不到终端里的变量，做出来的 App 会去连 `localhost`。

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

**iPhone**：用 Xcode 打开 `ios/Momo.xcworkspace`，选开发者账号，再选 Product › Archive。打包好以后先不上传：在 Organizer 里选 Distribute App › Custom › App Store Connect › Export，得到 `.ipa`，做完下面的检查再用 Transporter 上传。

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

## 发出去之前检查

```bash
node scripts/check-app.mjs Momo.ipa https://momo.example.com
ANDROID_BUILD_TOOLS=$ANDROID_HOME/build-tools/36.0.0 node scripts/check-app.mjs app-release.apk https://momo.example.com
```

它解开安装包，查有没有密钥、测试账号、开发地址、不加密的连接、多出来的系统权限和调试证书。有一项不对就不要发。

改到 App 的 PR 会在 GitHub 上[用同样的步骤编译两个安装包](../.github/workflows/mobile.yml)并做这项检查，用的是假地址和临时证书。它能提前发现编译不过和多出来的权限，不能代替对正式安装包的检查。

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
| 消息和回复             | Momo 的服务器，写回复的外部模型服务  | 聊天、记忆         |
| 通话时的录音           | Momo 的服务器，转文字的服务，不保存  | 把说的话转成文字   |
| 回复的文字（开了朗读） | 合成声音的外部服务                   | 念出来             |
| 崩溃位置、机型         | Momo 的服务器                        | 修问题             |

App 自己只连 `MOMO_APP_SERVER` 这一个地址，外部服务都由服务器去连。实际用了哪几家由服务器的配置决定，在 App 的「设置」里能看到。填表前按当时的配置核对一遍，并抓一次完整使用过程的网络请求对照。
