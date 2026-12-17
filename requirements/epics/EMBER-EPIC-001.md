---
id: EMBER-EPIC-001
title: 安全、可恢复的文本会话
---

# 安全、可恢复的文本会话

用户能在多个窗口延续同一段对话。可见回复始终经过审核和提交，撤销授权、危机信号与请求重试都有明确结果。

## 范围边界

仅覆盖单角色 Web 文本。[状态更新](../stories/conversation/EMBER-US-003-emotion.md)、[人格表现](../stories/conversation/EMBER-US-004-persona.md)和[情绪转折](../stories/conversation/EMBER-US-005-attunement.md)分别验收。后两项要核对用户实际看到的回复。[006](../stories/conversation/EMBER-US-006-continuity.md) 另验 Letta 身份和会话隔离。[008](../stories/conversation/EMBER-US-008-model-switch.md) 验证聊天模型切换、不可用状态和每轮生成与审核的接收方。语音和主动问候单独验收。

## 故事

[归属故事与进度](../status-overview.md#ember-epic-001) · [逐项验收](../capability-matrix.md#ember-epic-001)
