---
id: MOMO-EPIC-001
title: 安全、可恢复的文本会话
---

# 安全、可恢复的文本会话

用户能在多个窗口延续同一段对话。可见回复始终经过审核和提交，撤销授权、危机信号与请求重试都有明确结果。

## 范围边界

仅覆盖单角色 Web 文本。[状态更新](../stories/conversation/MOMO-US-003-emotion.md)、[人格表现](../stories/conversation/MOMO-US-004-persona.md)和[情绪转折](../stories/conversation/MOMO-US-005-attunement.md)分别验收。后两项要核对用户实际看到的回复。[AI 自身记忆 010](../stories/conversation/MOMO-US-010-companion-preferences.md)从最喜欢的颜色开始，验证普通聊天中角色的喜好能否跨会话保持一致，并与用户的喜好分开。[006](../stories/conversation/MOMO-US-006-continuity.md) 另验 Letta 身份和会话隔离。[008](../stories/conversation/MOMO-US-008-model-switch.md) 验证聊天模型切换、不可用状态和每轮生成与审核的接收方。语音和主动问候单独验收。

2026-12-24 登记三条，代码已写好，还没有用服务器候选模型测过：[聊久了也记得开头 016](../stories/conversation/MOMO-US-016-long-chat.md)、[产品问题的固定答案 017](../stories/conversation/MOMO-US-017-product-answers.md)和[少追问 018](../stories/conversation/MOMO-US-018-fewer-follow-ups.md)。

[说「不聊了」就停下 015](../stories/conversation/MOMO-US-015-leave-freely.md) 于 2026-12-25 登记，代码已写好，见[决策 D-35](../decisions.md#d-35-想走就能走和停用时保留用户权利提前开发)。

[听出说话时的情绪 021](../stories/conversation/MOMO-US-021-voice-mood.md) 于 2026-12-31 登记，见[决策 D-44](../decisions.md#d-44-听出说话时的情绪只用在这一次回复上)。

安全分两条验收。[002](../stories/conversation/MOMO-US-002-safe-delivery.md) 覆盖分流、降级和交付的机制，[011](../stories/conversation/MOMO-US-011-safety-readiness.md) 覆盖留出集验收、逐例人工复核、具名值班和故障参数。011 通过前不开放真实用户。

[迁移到外部登录服务 019](../stories/conversation/MOMO-US-019-identity-migration.md) 于 2026-12-25 从 014 拆出并暂缓，见[决策 D-34](../decisions.md#d-34-迁移到外部登录服务单独成一条故事暂缓)。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-001) · [逐项验收](../capability-matrix.md#momo-epic-001)
