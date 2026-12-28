# Stack-chan 对照：设备上的表情和真机验收

2026-12-27 · 读的是 stack-chan `2685bf3`、m5stack/StackChan `0ba4c6b`、小智固件 v2.6.0、圆屏固件 momo_esp32 `d10ab4f` 和本仓库 `b27df60` · [小智设备史诗](../epics/MOMO-EPIC-011.md) · [接入计划](2026-12-24-platform-access.md) · [技能和放音乐](2026-12-26-skills.md)

只读了源码和文档，没有运行这几个项目，也没有接真机。没有改产品代码，没有登记新故事。圆屏固件在私有仓库，它的链接要用有权限的账号登录才能打开。

## 结论

1. **先借真机验收的办法。** 圆屏固件 0.10.0 和放音乐都在等真机，现在没有工具带着人一项项测、把结果记下来。
2. **再借表情的做法，用在已经定下的圆屏猫脸上。** 正在评审的[桌面宠物 PR](https://github.com/meetMOMO/momo/pull/23) 登记了故事 626，第 4 项要求脸跟着语气变、说话时嘴会动。本文只补「怎么做」，不另开一件事。
3. **画脸时，底图不动，只换眼睛和嘴两小块。** stack-chan 在差不多大的圆屏上就是这样做的，圆屏固件画声波也已经是只换一小块。
4. **StackChan 机器人可以当第二台测试设备，现在不买。** 要刷小智官方固件，出厂固件绑不上 Momo。第一台仍是 BOX-3。
5. **不借它的插件市场、积木编程和设备直连 AI 模型。**
6. **都不拦第一批用户。** 眼下的目标仍是[网页打字聊天](../roadmap.md)，除了第 1 条，其他等看过真机再做。

## 三个容易混的项目

| 项目                                                              | 是什么                                       | 和 Momo 的关系                                |
| ----------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------- |
| [stack-chan/stack-chan](https://github.com/stack-chan/stack-chan) | 社区项目，桌面小机器人，主要用 TypeScript 写 | 表情和真机验收的做法值得借                    |
| [m5stack/StackChan](https://github.com/m5stack/StackChan)         | M5Stack 成品的出厂固件，在小智 v2.5.2 上改的 | 可以看它怎么避开断音。它绑不上 Momo           |
| [78/xiaozhi-esp32](https://github.com/78/xiaozhi-esp32)           | 小智官方固件，Momo 服务器兼容的就是它的协议  | v2.6.0 支持 StackChan，也支持我们这块微雪圆屏 |

## 现在值得借

### 1. 能中断、能接着做的真机验收清单

stack-chan 有一个[很小的命令行工具](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/firmware/ports/moddable/docs/host/hardware-test.md)：清单是一个 JSON 文件，每项写明要做什么。人照着做，输入通过、失败或跳过，再写一句备注。中途退出后能接着做，最后得到一份报告。它的[发布流程](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/docs/operations/release-device-test_ja.md)要求写明测的是哪个提交，有一项失败就不发布。另一份[验收说明](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/docs/operations/cores3-webrtc-acceptance.md)写得很清楚：编译成功不等于真机通过。

**用到 Momo**，在本仓库写一个同样的小工具，不照抄代码，不装新依赖：

- 报告里记下固件版本、服务器提交、设备型号、时间，以及每项的结果和备注。
- 结果分四种：通过、失败、没测、测不了。后两种要写原因，不能算通过。
- 不自动刷机，刷机仍由人按固件说明做。
- 不记聊天原文、令牌、Wi-Fi 密码和设备编号，和[证据的要求](../CONVENTIONS.md#状态与证据)一致。

第一份清单放这些：

| 测什么                                               | 来自                                                                                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 声音、加密连接、对话期间的内存、Opus 速度            | [圆屏固件说明](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/README.md)写明 0.10.0 还没在真机上跑过                           |
| 点歌、切歌、暂停、继续、关掉各 10 次，连着放 10 分钟 | [技能计划第 1 步](2026-12-26-skills.md#接下来的顺序)                                                                                                                 |
| 六张猫脸各看一次                                     | [626 第 3 项](https://github.com/meetMOMO/momo/blob/8ea2ecac35d0078b03c58bc129580517732ec26f/requirements/stories/platform/MOMO-US-626-round-face.md)，PR 合并后加入 |
| 能填 Momo 的地址、重启后还记得、证书不对时拒绝       | [真机阶段才能确认的事](2026-12-24-platform-access.md#真机阶段才能确认的事)，只在小智设备上测                                                                         |

### 2. 让圆屏用上服务器已经发出的语气

服务器每次回复都会[发一个表情](../../apps/api/src/voice/xiaozhi.ts)，圆屏固件[收到后直接丢掉](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/ServerProtocol.h#L98)。所以这一步不用改服务器，只改固件：

| 服务器发的 | Momo 的语气 | 圆屏上的脸                         |
| ---------- | ----------- | ---------------------------------- |
| `relaxed`  | 温暖        | 微笑                               |
| `happy`    | 明快        | 笑眼加微笑                         |
| `neutral`  | 轻柔        | 眼神放软，不皱眉，不流泪           |
| `thinking` | 还在想      | 已有的「思考」                     |
| 其他       | 不认识      | 按轻柔处理，以后服务器加新词不会坏 |

脸长什么样以[网页和圆屏共用的那张表](https://github.com/meetMOMO/momo/blob/8ea2ecac35d0078b03c58bc129580517732ec26f/apps/web/src/pet/moods.ts)为准，不在固件里另定一套。stack-chan 的[图片角色包](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/firmware/ports/moddable/host/modules/ui/components/face/parts/image/image-avatar-pack.ts)也是这个思路：表情名对应到图片，认不出就用默认的脸。

小智官方固件认识 `relaxed`、`happy`、`neutral` 和 `thinking`，服务器保持现在的写法。M5Stack 出厂固件[只认识其中的 `happy` 和 `neutral`](https://github.com/m5stack/StackChan/blob/0ba4c6ba3aa3d910c2240466132fadfcd0b8a7f5/firmware/main/hal/board/stackchan_display.cc)，不为它改。

### 3. 底图不动，只换眼睛和嘴

现在的角色包是[六张整图](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/RolePack.h)。照这个办法加「三种语气 × 三种嘴形」，最多要加九张整图，每次张嘴还要重新解一张 412 × 412 的 JPEG。

stack-chan 有一个给 466 × 466 圆屏用的角色，也是[在电脑上先画好](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/firmware/ports/moddable/host/modules/ui/components/face/guruguru/frames.stopwatch.ts)的：一张头，加上眼睛和嘴的小图，每张小图写明位置。它的嘴只有 38 × 28。圆屏固件画声波时也已经[只刷新 160 × 56 的一块](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/RoleDevice.h#L48)，路是通的。

建议这样改：

- **角色包出第二版。** 一张底图，加上几张小图，每张写明位置、是眼睛还是嘴、对应哪种语气。旧的六图格式继续能读，手机 App 里自带的两个角色不受影响。
- **小图自动裁。** [画脸的脚本](https://github.com/meetMOMO/momo/blob/8ea2ecac35d0078b03c58bc129580517732ec26f/scripts/pet-faces.mjs)用同一个角度画两张，比较哪里不同，裁出那一块。位置不用人量。
- **小图提前解好放在外部内存里**，说话时只复制像素。
- **嘴跟着音量走。** 固件播放时已经算出响度，分成闭、半开、全开三档，约每 0.1 秒看一次。stack-chan 说话时[只动嘴，其他动画都停](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/.changeset/ai-conversation-lip-motion.md)，说完、出错或被打断时把嘴合上。这两条照做。

**顺带解决一个问题。** 固件现在靠[比对图片明暗猜这是哪个角色](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/MotionFace.h#L10)，猜中了才会在晃动、歪头时改画眼睛。新的猫故意不被认成旧角色，所以换上以后，歪头时眼睛不会跟着动。角色包里有了眼睛的位置，就不用再猜。

### 4. 眨眼不要像节拍器

圆屏现在[固定每 4.5 秒眨一次](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/momo_waveshare.ino#L298)。stack-chan 的[间隔是随机的](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/firmware/ports/moddable/host/modules/ui/components/face/behaviors/face.ts#L68)，睁眼 0.4 到 5 秒，闭眼 0.2 到 0.4 秒。建议圆屏每 2.5 到 6 秒随机眨一次（暂定），闭眼约 0.2 秒。改动很小，和第 2 条一起做。

它还有呼吸和眼神微动。圆屏上呼吸要整屏重画，先不做。眼神微动等第 3 条做完再看。

### 5. 测 0.10.0 时，盯住内存和断音

M5Stack 在自己的板子上[记了一次很有用的排查](https://github.com/m5stack/StackChan/blob/0ba4c6ba3aa3d910c2240466132fadfcd0b8a7f5/firmware/tests/ai-audio-device-observations.md)，用的也是 ESP32-S3、加密连接和 Opus：

- 内部内存最低只剩约 6 KB 时，加密出错，一段回复在中途断掉。调整后最低约 19 KB，那几次没有再出这个错，但长故事仍然听得出断音。
- 解码任务固定在 0 号处理器核上时，170 次等待都是声音已经收到、还没来得及解。圆屏固件现在正好把[网络和 Opus 放在 0 号核](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/ServerCall.h#L382)。

那块板子还要一直听唤醒词，圆屏不用，所以**数字不能直接套用，只当作要检查的嫌疑**。圆屏固件已经能[报内部内存的最低值](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/MemoryReport.h#L34)和[每轮播放断了几次](https://github.com/meetMOMO/momo_esp32/blob/d10ab4fdf5b371087ac5c045e55ee2b4bd0bb292/Firmware/momo_waveshare/VoiceClient.h#L62)，清单里加两项就行：

- 连续对话 10 分钟、再连着放歌 10 分钟，记下内部内存最低值，不低于 20 KB（暂定，有真机数据后再改）。
- 每轮的断音次数都是 0。不是 0 时，先分清是网络没送到，还是送到了没来得及播。

## StackChan 当测试设备

| 固件            | 能不能接 Momo                                                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 小智官方 v2.6.0 | **应该能，没有试过。** 有[这块板子的支持](https://github.com/78/xiaozhi-esp32/tree/v2.6.0/main/boards/m5stack/stackchan)，配网页能填自己的服务器地址                                                                                                |
| 出厂固件        | **不能。** 它的[补丁](https://github.com/m5stack/StackChan/blob/0ba4c6ba3aa3d910c2240466132fadfcd0b8a7f5/firmware/patches/xiaozhi-esp32.patch#L976)会丢掉服务器发来的六位码，绑定只走 M5Stack 自己的服务                                            |
| 社区固件        | **不能直接用。** 有[小智协议的客户端](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/firmware/ports/moddable/host/modules/conversation/chat-audioio/xiaozhi-model.js)，但没有找到显示六位码的流程，要自己补 |

- **它不能代替 BOX-3。** 小智 v2.6.0 [支持设备端回声消除的名单](https://github.com/78/xiaozhi-esp32/blob/v2.6.0/main/Kconfig.projbuild)里有 BOX-3，没有 StackChan，也没有我们的圆屏。[622 第 3 项](../stories/platform/MOMO-US-622-device-voice.md)要测带回声消除的实时对话，这三台里只有 BOX-3 能测。
- **它多出来的是会转的头。** 小智固件能让服务器控制转头，但 Momo [只开放音量和亮度](../stories/platform/MOMO-US-625-device-controls.md)，暂时用不上。
- **圆屏也能刷小智官方固件**，板子在支持名单里。0.10.0 出问题时，可以用它分清是服务器的错还是我们固件的错。刷之前要先备份角色和绑定，刷完要重新绑定。

## 以后再借

| 做法                                                                                                                                                           | 什么时候用                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| 说话时[头跟着轻轻动](https://github.com/m5stack/StackChan/blob/0ba4c6ba3aa3d910c2240466132fadfcd0b8a7f5/firmware/main/stackchan/modifiers/speaking.h)          | 决定支持会动的设备时                 |
| 浏览器里连上数据线就能刷固件                                                                                                                                   | 除了开发者，还有别人要刷圆屏时       |
| 在电脑的[模拟器里画出设备画面，自动检查](https://github.com/stack-chan/stack-chan/blob/2685bf35f9866dae61f2dfcf14b5759b23ab84b5/web/simulator/visual-test.mjs) | 角色超过两个，或者改固件时碰坏过画面 |

## 不借

- **插件市场和积木编程。** 它面向想自己改机器人的人，Momo 面向想聊天的人。让第三方代码在设备上跑，还会多一处要审的安全边界。
- **用 JavaScript 重写圆屏固件。** 现在的 C++ 固件已经写好，重写要从头再测一遍，得不到用户看得见的好处。
- **设备直接连 AI 模型。** 会绕过 Momo 的危机识别、交付前审核、记忆授权和删除，密钥也会留在设备里。
- **它的角色形象和代码。** Momo 有自己的猫。主项目是 Apache-2.0，但里面带的部分组件另有许可，只看做法，不复制代码。

## 建议顺序

| 步                        | 改哪里                     | 什么时候                             | 做完的标准                                                                                                                    |
| ------------------------- | -------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| 1. 真机清单               | 本仓库的 `scripts`         | 拿到真机之前                         | 做到一半退出，再打开能从下一项接着做。跳过的项不算通过。报告里没有聊天原文和密钥                                              |
| 2. 用清单测 0.10.0 和音乐 | 不改代码，只测             | 拿到真机后第一件事                   | 上面清单里的每一项都有结果。失败的写明现象和固件版本                                                                          |
| 3. 语气和随机眨眼         | momo_esp32，脚本多画两张脸 | 负责人看过六张静态的脸，觉得满意之后 | 说一件高兴的事和一件难过的事，脸不一样，难过时不出现笑眼。连看 2 分钟，眨眼没有固定节奏。旧角色照常显示                       |
| 4. 角色包第二版，嘴会动   | momo_esp32，画脸的脚本     | 第 3 步通过之后                      | 说话时嘴跟着声音开合，停下、打断、断网后 0.3 秒内（暂定）合上。连续说话 10 分钟，断音次数不比改之前多。旧的六图角色包照样能读 |

第 3 步先用整张图：六张之外加「明快」和「轻柔」两张。这已经超出六图格式，所以**第二版格式在第 3 步就定下来**，里面留好小图的位置，免得改两次。

第 3、4 步合起来就是 626 的第 4 项，不用登记新故事。第 1 步是工具，也不用登记。

## 需要负责人定

1. **[D-25](../decisions.md#d-25-再下一版接入小智设备和手机先做设备) 里「不维护自己的固件」要不要改。** 圆屏固件已经在 momo_esp32 里开发，桌面宠物 PR 也把史诗里的说法改成了「不在本仓库维护固件」，D-25 的原文还没有改。建议改成：小智设备用官方固件，圆屏用我们自己的固件，只当试验品，不承诺升级。如果不打算长期做圆屏，第 3、4 步就不做。
2. **哪天能用上真机，用哪几台。** 圆屏必须有。第二台建议 BOX-3。

## 没有验证的

- 所有「能接上」「不能接上」都来自读源码，没有刷机试过。
- 圆屏上提前解好小图能省多少时间、多占多少内存，要在真机上量。
- 桌面宠物 PR 还没有合并。读的是 `8ea2eca`，合并时有改动的话，第 2、3 条要重新核对。
