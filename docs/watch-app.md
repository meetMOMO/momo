# 手表 App 的构建和发布

[返回技术计划](../README.md) · 对应故事 [606](../requirements/stories/platform/MOMO-US-606-watch-chat.md)、[609](../requirements/stories/platform/MOMO-US-609-watch-with-phone.md)

Apple Watch 上的 App 用 SwiftUI 写，放在 [apps/watch](../apps/watch)。它装在 iPhone App 里，跟着一起装到手表上。登录可以由手机来点，也可以在手表上输口令。登录以后它自己走 [/api/v1](../packages/contract/openapi.json)，手机不在身边也能用。需要 watchOS 11 或更新的版本。

| 位置                       | 里面是什么                                                       |
| -------------------------- | ---------------------------------------------------------------- |
| `apps/watch/Core`          | 登录、收发、重发、休息提醒、手机交代的事和文案。不含界面，可以在 Mac 上直接测 |
| `apps/watch/Momo`          | 界面、系统的安全存储、朗读、和手机之间的连接                     |
| `apps/watch/Config`        | 开发版和正式版的设置，以及发布前核对服务器地址的脚本             |
| [plugins/watch.ts](../apps/mobile/plugins/watch.ts) | 生成 iPhone 工程时，把手表工程接进去      |
| [modules/watch](../apps/mobile/modules/watch) | 手机这一头的连接                                |
| `apps/watch/wording.mjs`   | 从手机和网页共用的文案生成手表的文案                             |

## 在模拟器上运行

先启动本机的服务，再用 Xcode 打开 `apps/watch/MomoWatch.xcodeproj`，选一个手表模拟器运行。这样装的只有手表 App，在上面输口令登录。开发版默认连 `http://localhost:4870`。连别的地址时用命令行：

```bash
xcodebuild -project apps/watch/MomoWatch.xcodeproj -scheme MomoWatch -destination 'generic/platform=watchOS Simulator' MOMO_APP_SERVER=http://localhost:4870 build
```

生成过 iPhone 工程以后，手表工程用的是那次生成时写下的服务器地址，记在 `apps/mobile/ios/Watch.xcconfig`。

## 装进 iPhone 的 App

`expo prebuild` 会把手表工程接进生成的 iPhone 工程。编译 iPhone App 时先编译手表 App，再放进 `Momo.app/Watch`。服务器地址、应用编号、版本号和构建号都从 iPhone 这边传过去，两边对不上时苹果会拒收。

Xcode 里要装有 watchOS 平台。没有装，或者不想带手表 App，就用 `MOMO_APP_WATCH=0 pnpm exec expo prebuild` 重新生成。这样做出来的手机 App 里没有手表，设置里也不出现。

## 手机怎么帮手表登录

1. 用户在手机上打开设置 › Apple Watch，点「登录手表」。这时手表上的 Momo 要开着。
2. 手机先换一次令牌，再用刚换到的刷新令牌向服务器要一个码（`POST /sessions/handoff`）。答复里又有新的一对令牌，手机存好以后才把码交出去。答复丢了也不要紧，再点一次就行。码两分钟内有效，只能用一次，手机退出登录它就作废。由手机帮忙登录的手表，自己不能再要码。
3. 手机把码、账号名和服务器地址直接传给手表。传不过去就算了，不留着以后再传。
4. 手表先看是不是同一台服务器，再用码换自己的登录（`POST /login/handoff`）。手机和手表各有各的令牌，互相看不到。
5. 手表告诉手机：登录的是谁、是哪一次登录、App 的版本。没有令牌。

退出时手机先在服务器上停掉手表的那次登录，再告诉手表。手表不在旁边也能停，它下次联网就回到登录页。手表上登录的是别的账号时，手机停不了它，只能请手表自己退出，所以要连着。

两边传的内容写在 [Errand.swift](../apps/watch/Core/Sources/MomoCore/Errand.swift) 和 [watch.ts](../apps/mobile/src/watch.ts)，改一边要改另一边。

## 测试

```bash
swift test --package-path apps/watch/Core
```

[连真服务器的测试](../apps/mobile/tests/watch.integration.ts)在 Mac 上跑，要有数据库，会自己启动服务器再运行手表的代码。

## 改文案和版本号

- 改了 `packages/wording` 或 `apps/mobile/src/copy.ts` 以后，先构建文案包，再运行 `node apps/watch/wording.mjs`。忘了的话，手机 App 的测试会报错。
- 手机 App 的版本号变了，[Shared.xcconfig](../apps/watch/Config/Shared.xcconfig) 里的 `MARKETING_VERSION` 要跟着改。装进 iPhone 的版本以手机的为准，这里管的是单独编译手表时的版本。测试会核对两者一致。

## 构建要发出去的版本

和 iPhone 一起，见[手机 App 的构建](mobile-app.md#构建要发出去的版本)，不单独发。[发出去之前的检查](mobile-app.md#发出去之前检查)也会看里面的手表 App。

手表 App 的编号是 `com.meetmomo.momo.watchkitapp`。它还没有签过名、发过版本，也没有在真的手表上装过。发布要有苹果开发者账号，两个 App 用同一个团队。

## 让旧版停用

和 iPhone 一起。执行 `./momo.sh app ios 1.2.0` 后，低于这个版本的手表 App 也会停止收发，只显示「请更新」。
