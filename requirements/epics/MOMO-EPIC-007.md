---
id: MOMO-EPIC-007
title: 服务器版，受邀的人用网页就能聊
---

# 服务器版，受邀的人用网页就能聊

运营者能把 Momo 部署到自己的服务器上。受邀的成年人打开网址就能打字、说话，也能听 Momo 朗读。

## 范围边界

生成回复用阿里云百炼，朗读用 MiniMax。输入检查、回复审核、意图识别、人物和习惯识别用自托管千问 8B，其中前两项在调试阶段[默认不做](../decisions.md#d-22-安全检查做成开关调试阶段默认不检查)，语音识别在调试阶段[用百炼](../decisions.md#d-23-调试阶段的语音识别改用百炼)，邀请真人前换成自托管 Qwen3-ASR，见[决策 D-19](../decisions.md#d-19-聊天回复走外部模型安全检查和声音留在自己的服务器)。意图模型和抽取模型通过评估前用规则。服务地址由运营者配置。客户端只有网页。

不开放公开注册，不做未成年人模式、手机客户端、多机扩展和声音克隆。模型服务器从调试阶段起就要准备。

调试阶段只用虚构账号。邀请真人仍按[准入 206](../stories/release/MOMO-US-206-trial-admission.md)和[安全运营就绪 011](../stories/conversation/MOMO-US-011-safety-readiness.md)核对。阶段、顺序和前提见[服务器调试版计划](../plans/2026-12-22-server-version.md)。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-007) · [逐项验收](../capability-matrix.md#momo-epic-007)
