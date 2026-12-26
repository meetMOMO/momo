---
id: MOMO-EPIC-013
title: 按区域管理模型和语音供应商
---

# 按区域管理模型和语音供应商

管理员在后台就能换回复模型，新增、修改和停用朗读与识别的供应商。每个区域单独部署一套，用户的数据只存在、只发给那个区域允许的地方。换供应商时，用户先知道自己的话会发给谁，再决定要不要继续。

## 范围边界

一个区域一套服务，用同一份代码，数据库、备份、密钥和后台都不共用。各地的法规、供应商能不能用和取舍，见[计划](../plans/2026-12-26-regional-providers.md)和[决策 D-37](../decisions.md#d-37-一个区域单独部署一套供应商在后台管理)。

先做[区域规则 414](../stories/server/MOMO-US-414-region-stack.md)、[供应商管理 511](../stories/admin/MOMO-US-511-manage-providers.md)、[换供应商的告知 020](../stories/conversation/MOMO-US-020-provider-notice.md)和[切换回复模型 512](../stories/admin/MOMO-US-512-switch-model.md)，在中国大陆这一个区域里就用得上。[分到所在区域 415](../stories/server/MOMO-US-415-home-region.md) 和[开放新区域 214](../stories/release/MOMO-US-214-region-opening.md) 暂缓，等选定第二个区域。

非目标：不自动切换到备用供应商，不做跨区域的总后台，不在后台换安全检查的模型，不按 IP 判断用户属于哪个区域。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-013) · [逐项验收](../capability-matrix.md#momo-epic-013)
