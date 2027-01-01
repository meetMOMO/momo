# 桌面宠物

[返回技术计划](../README.md) · 对应故事 [608](../requirements/stories/platform/MOMO-US-608-desktop-pet.md) 和 [626](../requirements/stories/platform/MOMO-US-626-round-face.md)

Momo 是一只抱着爱心的猫。聊天页、电脑桌面和圆屏上是同一只，表情也用同一张表。

| 在哪里   | 怎么打开                                   | 猫怎么来的                       |
| -------- | ------------------------------------------ | -------------------------------- |
| 聊天页   | 点左侧栏的「桌面宠物」                     | 浏览器现画 3D                    |
| 电脑桌面 | [apps/desktop](../apps/desktop) 的 App     | 网页 `/pet`，放在透明、置顶的窗口里 |
| 圆屏     | 在手机或网页上通过蓝牙装上                 | 事先画好的六张脸                 |

## 聊天页

点左侧栏的「桌面宠物」，猫来到当前页面的右下角，再点一次收走。手机上这个按钮在菜单里，猫坐在输入框上面。浏览器会记住猫在不在、放在哪里。

猫跟着眼前的对话变：等回复时想，通话时听，念回复时张嘴，表情跟着回复的语气变。对话就在旁边，所以猫的上方不再写气泡。

- **点猫**打开菜单：「下载 Mac 版」「配置帮助」「收起桌宠」。在猫上点右键也一样。
- **按住猫拖动**，可以放到页面的任何地方。拖走以后菜单里多一项「回到角落」。拖的时候它的头、耳朵和尾巴会落在后面，停下来再晃回去。
- **鼠标在它头上来回抚过**，它会眯起眼睛，往手这边靠。只是路过不算。它在听、想、说的时候不分心，刚回完难过的话也不笑开。
- 猫旁边的空白不挡点击。
- 出现求助提示、要同意说明、账号被停用时，拖走的猫会回到角落，手机上会藏起来，不挡这些字。

帮助里写着安装步骤和要填的网址。安装包从网页所在的服务器下载（`/download/Momo.dmg`），服务器上没有时不显示下载链接。手机和平板上没有这两项。

在浏览器里打开 [/local/pet](http://127.0.0.1:5173/local/pet)（服务器上是 `/pet`）会转到聊天页，猫已经在了。[本地调试面板](../scripts/README.md#本地联调)上的入口就是这个网址。

## 电脑桌面

一个很小的 [Tauri](https://tauri.app/) 程序：App 约 5 MB，安装包约 2 MB。它自己没有聊天功能，只把服务器上的 `/pet` 放进透明、置顶的窗口。

窗口里猫在下面，对话在上面的卡片里，和聊天页是同一份对话。点猫收起或打开对话。能打字、说话、听朗读。设置、记忆和「有几项等待确认」的提醒只在聊天页里。

打电话时对话自动收起，猫的上方用气泡写它刚说的话，不写你说的。点气泡打开对话，静音和挂断都在里面。

收起时，下面这些会让对话自己打开：求助提示和出错说明、通话出错、要重新登录、说明有变化要同意、账号被停用。通话还开着时，猫的上方写着「正在开启麦克风」「通话中」或「已静音」。连不上服务器时写着「暂时连不上 Momo，正在重试…」，恢复后自己消失。

**要准备** Rust 1.92 或更新的版本，Mac 上还要 Xcode 命令行工具。App 要 macOS 13 或更新的版本，目前只在 macOS 15 的 Intel Mac 上跑过。Windows 先不做，[自动构建](../.github/workflows/desktop.yml)也只编译 Mac。

```bash
pnpm nx dev @meetmomo/momo-desktop            # 连本机的开发页，先用 pnpm dev 启动服务
pnpm nx run @meetmomo/momo-desktop:package    # 打包，在 apps/desktop/src-tauri/target/release/bundle
pnpm nx run @meetmomo/momo-desktop:test-rust  # Rust 部分的检查
pnpm nx run @meetmomo/momo-desktop:test-app   # 真的打开窗口测一遍，约半分钟，会短暂移动鼠标
```

### 发布安装包

[发布服务器版本](../scripts/README.md#部署到服务器)时，`pnpm server:image` 会打一个 Intel 和 Apple 芯片通用的安装包，放进网页镜像。版本换上服务器，下载到的就是同一次提交的 App。只想在开发页上试下载，单独打一个：

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin   # 只需一次
pnpm nx run @meetmomo/momo-desktop:installer     # 生成 apps/desktop/installer/Momo.dmg
```

安装包只有临时签名，没有公证。别人的 Mac 第一次打开会拦下来，要到「系统设置 → 隐私与安全性」放行。

### 怎么用

1. 第一次打开时填服务器地址，例如 `https://momo.example.com`。连本机的开发页填 `http://127.0.0.1:5173/local`。除了本机，都要用 `https`。
2. 登录。登录可以在猫上方的卡片里做，也可以点「打开聊天页」在大窗口里做，两边共用。
3. 点猫收起或打开对话，按住猫拖动，在猫上点右键打开菜单。菜单栏图标里有同样的菜单：显示或隐藏、打开聊天页、回到角落、换服务器地址、退出。

第一次用语音时，系统会问能不能用麦克风。连不上服务器时会弹出说明，每 5 秒自己再试一次。

| 环境变量              | 用途                                 |
| --------------------- | ------------------------------------ |
| `MOMO_DESKTOP_SERVER` | 服务器地址，优先于保存过的           |
| `MOMO_DESKTOP_DATA`   | 换一个文件夹放设置和登录，测试时用   |

## 圆屏的脸

圆屏是微雪 ESP32-S3-Touch-LCD-1.46，412 × 412，固件在 [momo_esp32](https://github.com/meetMOMO/momo_esp32) 仓库。

固件 0.11.0 起，在手机 App 或网页的「设备与登录」里选「用蓝牙设置圆屏」，再点「装上 Momo 的脸」。App 和网页各带一份现成的角色包，在 `packages/display/src/face.ts`。改了猫的样子以后要重新画：

```bash
node scripts/pet-faces.mjs --app
```

没有手机时也能用数据线写，下面是做法。

```bash
pnpm --dir apps/web exec playwright install chromium   # 第一次需要
node scripts/pet-faces.mjs
```

`apps/web/dist-faces` 里会有：

- `idle.jpg` 等六张图，用来看效果。
- `momo.rlp1`，角色包，和 App、网页里带的是同一份。
- `momo-flash.bin`，直接写进闪存的内容，不用手机 App。

```bash
pip install 'esptool>=5'
esptool --chip esp32s3 --port <串口> write-flash 0x610000 apps/web/dist-faces/momo-flash.bin
```

**这会换掉圆屏里现有的角色**，不影响固件、Wi-Fi 和绑定。地址只适用于固件文档里写的分区 `app3M_fat9M_16MB`。还没有在真机上写过。

固件 0.11.0 只会显示这六张。它收到回复的语气，但不会换表情，说话时嘴也不动。这两样要先改固件。

## 模型从哪里来

`apps/web/src/pet` 里的 `cat-lite.glb` 和 `cat-mid.glb` 来自 momo-cat 仓库 `81dd468` 的「极简」和「适中」两版，文件里的外形没有改，只加上了五段动作。那边改了模型后，先在 momo-cat 里运行 `pnpm install`，再回到本仓库重新导入：

```bash
node scripts/pet-models.mjs ../momo-cat
```

极简版用在网页和桌面，适中版用来画圆屏的脸和 App 的图标。「原版」经过同一个脚本，只用在官网。

文件里的面很少，轮廓有棱角。[round-off.ts](../apps/web/src/pet/round-off.ts) 在加载时把每个三角形分成四个，新的点放在曲面上，所以猫是圆的，下载的文件却没有变大。眨眼、抖耳朵、尾巴的弹簧和被摸时的反应在 [life.ts](../apps/web/src/pet/life.ts) 里现算，不在模型文件里。两处的想法都来自 [beasts-by-number](https://github.com/czczc/beasts-by-number)（MIT），代码是自己写的。要求减少动态效果的人看不到这些动作，被摸时猫只眯起眼睛。

五段动作之间怎么过渡在 [pose.ts](../apps/web/src/pet/pose.ts) 里。任何时候只放一段动作，换的那一刻猫的姿势和速度跟新动作差多少，就像弹簧一样慢慢收回来，所以换到一半又换也接得上。趴下大约 1.3 秒，起来 0.9 秒，其余 0.5 秒。不要改成几段动作按比例混合：three.js 两两相混，手臂会在一帧里翻过去。爪子松开后爱心就收起来，不会悬在半空。「想」那一段的胯骨比腿能到的地方低，整只猫会陷进地面，加载时抬高 0.2。

App 图标和菜单栏图标是这只猫的头，存在 [icons](../apps/desktop/src-tauri/icons) 里。改了模型后重新画一次：

```bash
node scripts/pet-icon.mjs
```
