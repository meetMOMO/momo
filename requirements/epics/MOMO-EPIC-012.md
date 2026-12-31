---
id: MOMO-EPIC-012
title: 在手表和电脑上接着聊
---

# 在手表和电脑上接着聊

不拿手机也能抬手跟 Momo 说一句，看到或听到回复。电脑和手机上，网页可以装成有自己图标和窗口的 App。电脑桌面上还可以放一只猫，点一下就能说话。对话和记忆与其他端是同一份。

## 范围边界

[手表](../stories/platform/MOMO-US-606-watch-chat.md)是单独写的 watchOS App，代码已写好，暂缓验收，走[公开接口](MOMO-EPIC-009.md)。它[跟着 iPhone App 一起装，由手机帮它登录](../stories/platform/MOMO-US-609-watch-with-phone.md)，见[决策 D-47](../decisions.md#d-47-手表跟着手机装由手机帮它登录)。[电脑和手机的网页 App](../stories/platform/MOMO-US-607-installed-page.md) 就是服务器版网页，不另做一个程序。做法见[决策 D-36](../decisions.md#d-36-手表单独写电脑用能安装的网页)。[桌面宠物](../stories/platform/MOMO-US-608-desktop-pet.md)是同一个网页换了样子，外面加一个小的 Tauri 窗口，见[决策 D-43](../decisions.md#d-43-桌面宠物用现成的聊天页电脑上加一个-tauri-外壳)。

不含手表上连续通话、表盘组件、Wear OS 手表和消息推送。邀请真人仍按[准入 206](../stories/release/MOMO-US-206-trial-admission.md) 核对。

代码先写好，真机验收和[手机](MOMO-EPIC-010.md)一样放在[第 3 阶段](../roadmap.md#3-一个新入口)以后。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-012) · [逐项验收](../capability-matrix.md#momo-epic-012)
