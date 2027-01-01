---
id: MOMO-EPIC-011
title: 小智 ESP32 设备接上 Momo，喊一声就能聊
---

# 小智 ESP32 设备接上 Momo，喊一声就能聊

用户给小智设备填上 Momo 的地址，在网页输入六位码，就能用唤醒词和 Momo 说话。没有屏幕也能听到求助提示，家里别人在场也不会说漏私事。

## 范围边界

服务器兼容小智的公开协议，设备用官方固件，不需要重新刷机。只支持 Wi-Fi 和 WebSocket 这种连接方式。

[圆屏](../stories/platform/MOMO-US-626-round-face.md)的固件在 [momo_esp32](https://github.com/meetMOMO/momo_esp32) 仓库，这里做它要显示的脸，以及在手机和网页上[设置它](../stories/platform/MOMO-US-627-display-setup.md)、[用说话调音量和亮度](../stories/platform/MOMO-US-628-display-voice-control.md)的部分。

不在本仓库维护固件，不给设备推送升级，不做摄像头、4G 卡板子和 MQTT 连接，不卖硬件。Momo 只面向成年人，不当儿童玩具用。

先完成代码，用模拟设备的程序验收，真机以后再测，见[决策 D-25](../decisions.md#d-25-再下一版接入小智设备和手机先做设备)和[手机和小智设备接入计划](../plans/2026-12-24-platform-access.md)。真机验收的清单和圆屏表情的做法，见 [stack-chan 对照](../plans/2026-12-27-stack-chan-review.md)。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-011) · [逐项验收](../capability-matrix.md#momo-epic-011)
