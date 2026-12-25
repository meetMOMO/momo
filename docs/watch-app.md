# 手表 App 的构建和发布

[返回技术计划](../README.md) · 对应故事 [606](../requirements/stories/platform/MOMO-US-606-watch-chat.md)

Apple Watch 上的 App 用 SwiftUI 写，放在 [apps/watch](../apps/watch)。它不用配对 iPhone 上的 App，自己登录，走 [/api/v1](../packages/contract/openapi.json)。需要 watchOS 11 或更新的版本。

| 位置                       | 里面是什么                                                       |
| -------------------------- | ---------------------------------------------------------------- |
| `apps/watch/Core`          | 登录、收发、重发、休息提醒和文案。不含界面，可以在 Mac 上直接测  |
| `apps/watch/Momo`          | 界面、系统的安全存储、朗读                                       |
| `apps/watch/Config`        | 开发版和正式版的设置，以及发布前核对服务器地址的脚本             |
| `apps/watch/wording.mjs`   | 从手机和网页共用的文案生成手表的文案                             |

## 在模拟器上运行

先启动本机的服务，再用 Xcode 打开 `apps/watch/Momo.xcodeproj`，选一个手表模拟器运行。开发版默认连 `http://localhost:4870`。连别的地址时用命令行：

```bash
xcodebuild -project apps/watch/Momo.xcodeproj -scheme Momo -destination 'generic/platform=watchOS Simulator' MOMO_APP_SERVER=http://localhost:4870 build
```

## 测试

```bash
swift test --package-path apps/watch/Core
```

[连真服务器的测试](../apps/mobile/tests/watch.integration.ts)在 Mac 上跑，要有数据库，会自己启动服务器再运行手表的代码。

## 改文案和版本号

- 改了 `packages/wording` 或 `apps/mobile/src/copy.ts` 以后，先构建文案包，再运行 `node apps/watch/wording.mjs`。忘了的话，手机 App 的测试会报错。
- 手机 App 的版本号变了，手表工程里的 `MARKETING_VERSION` 要跟着改。苹果要求两者一致，测试也会核对。

## 构建要发出去的版本

正式版必须写明 `MOMO_APP_SERVER`，要用 https，不能是本机或内网，否则直接报错。

手表 App 的编号是 `com.meetmomo.momo.watchkitapp`。现在它是单独的 App，还没有放进 iPhone 的安装包里，也没有签过名、发过版本。发布要有苹果开发者账号。

## 让旧版停用

和 iPhone 一起。执行 `./momo.sh app ios 1.2.0` 后，低于这个版本的手表 App 也会停止收发，只显示「请更新」。
