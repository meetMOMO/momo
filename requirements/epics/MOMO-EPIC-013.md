---
id: MOMO-EPIC-013
title: 按区域管理模型和语音供应商
---

# 按区域管理模型和语音供应商

运维在后台设区域，新增、修改和停用回复、朗读与识别的供应商，不用登服务器。不同区域的用户用不同的供应商，话只发给那个区域允许的地方。换供应商时，用户先知道自己的话会发给谁，再决定要不要继续。

## 范围边界

服务器只有一台，所有人的数据都存在它所在的国家，只开放允许这样做的区域。各地的法规、供应商能不能用和取舍，见[计划](../plans/2026-12-26-regional-providers.md)和[决策 D-38](../decisions.md#d-38-一台服务器服务多个区域由运维在后台配供应商)。

[按区域选供应商 414](../stories/server/MOMO-US-414-region-stack.md)、[供应商管理 511](../stories/admin/MOMO-US-511-manage-providers.md)和[切换回复模型 512](../stories/admin/MOMO-US-512-switch-model.md) 的代码已写好大半，在中国大陆这一个区域里就用得上。[换供应商的告知 020](../stories/conversation/MOMO-US-020-provider-notice.md) 还没有做，做好以前，有真人的区域换不了公司。[选居住地和换区域 415](../stories/server/MOMO-US-415-home-region.md) 和[开放新区域 214](../stories/release/MOMO-US-214-region-opening.md) 暂缓，等选定第二个区域。

非目标：不自动切换到备用供应商，不把数据按区域分开存，不在后台换安全检查的模型，不按 IP 判断用户属于哪个区域。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-013) · [逐项验收](../capability-matrix.md#momo-epic-013)
