---
id: MOMO-US-009
title: 听懂这一轮想要什么，回应方式跟着变
status: In Review
priority: High
epic: MOMO-EPIC-005
created: 2026-12-17
updated: 2026-12-20
tags: [intent, api, models]
dependsOn: [MOMO-US-002, MOMO-US-005, MOMO-US-104, MOMO-US-209]
---

# 听懂这一轮想要什么，回应方式跟着变

作为聊天用户，我希望它分得清我是在分享小事、想被倾听、想要建议，还是在问它记得的事，并按我的需要回应。问无关问题时，它也不应扯出我的私人资料。

## 范围边界

使用[当轮意图](../../plans/2026-12-17-understanding.md#当轮意图)中的 8 个固定标签：`share`、`vent`、`advice`、`recall`、`plan`、`correct`、`task` 和 `other`。每个标签对应一种回应方式和资料选择策略。已验收的规则（倾听请求、少追问、邀请提问、日常分享）判定成立时优先采用，模型只补充规则没有覆盖的情况。置信度低于阈值或超时时记为 `other`，走现有默认路径。

输入检查先于意图识别执行，危机和拒审轮次不调用意图模型。标签只作用于本轮。`turns.intent` 只记标签、置信度、判定来源和模型版本，不记原话，也不写入事实、候选或摘要，更不作为用户标签，随所属轮次删除。

2026-12-17 首版实现：规则、阈值和回退在 `understanding.ts`，引擎在生成前调用，结果写入 `turns` 的五列（标签、来源、置信度、版本、耗时）。来源为 `rule`、`model`、`fallback` 或 `fault:timeout|error|invalid`。轮次被移除时由触发器清空。模型只能把规则判为普通聊天的轮次改为倾听或建议；`task` 会清空本轮的长期记忆和来源记录。Worker 的 `queue_health` 和 `pnpm queue:status` 输出 `intent_health` 汇总，故障率超过 5% 或 P95 超过 300 毫秒时告警。按 [D-08](../../decisions.md#d-08-理解层模型准确率优先) 准确率优先，选用 `qwen3:8b`（扩充评估集的留出集上 14B 不比 8B 准），延迟只在目标部署硬件上判定；开发机用 `MOMO_INTENT_TIMEOUT_MS` 和 `MOMO_INTENT_P95_MS` 放宽超时和告警。[扩充评估集](../../plans/2026-12-17-understanding-run.md#扩充评估集)的留出集上宏 F1 90.3%，达到门槛；倾诉/建议互错 8.3%，尚未达标。提示词 [`understand-3`](../../plans/2026-12-17-understanding-run.md#提示词-understand-3-与第二批留出集)把留出集（含新冻结的第二批 40 条）宏 F1 提到 95.0%，互错降到 3.1%，仍略高于 3% 的门槛。评估集达到 209 的规模前，`MOMO_INTENT_MODEL` 默认为空，聊天中只使用规则；即使设置了，模型指纹和规则版本也须登记为通过 209（`approvedModels`），否则仍只用规则，开发机试验须设 `MOMO_UNDERSTAND_TRIAL=true`。

2026-12-17 补充：仍在生效的倾听请求（[005](MOMO-US-005-attunement.md) 的延续规则）直接判为 `vent`，不再调用模型。已确认 107 少追问习惯时的日常分享以规则 `share` 为准，模型给出不同标签时只把它记入 `turns.intent_conflict`，同样随轮次清空，`intent_health` 汇总冲突数。`plan` 和 `advice` 开始参与资料选择：只有这两类或安排、推荐请求才带 [111](../memory/MOMO-US-111-profile.md) 的画像。`recall` 仍沿用 104、105 的问句线索选资料。

分两个阶段实现，AC 保持不变。阶段 A 由 Ollama 运行 `qwen3:8b`，输出受 JSON Schema 约束。阶段 B 换成微调后的中文编码器分类器，在 API 进程内用 ONNX 推理。两个阶段都须先通过 [209](../release/MOMO-US-209-understanding-eval.md) 的门槛。

2026-12-19 的 `understand-4` 扩展了中文数字算术问法。`task` 轮在生成前同时清空近期问答、个人资料及其来源，之后的回忆轮仍能按授权取用。见[同会话回归](../../../apps/api/tests/intent.integration.ts)和[本机复验](../../plans/2026-12-19-recall.md)。真实意图分类的中英留出集仍按 209 验收。

**v0.5 复验范围。** AC2 已覆盖以「然后」「后来」接话的规则路径。直接讲出细节及受邀后语气是否合适由 [005 AC8–10](MOMO-US-005-attunement.md#验收标准) 验收。AC1、AC6 按 [209](../release/MOMO-US-209-understanding-eval.md#v05-候选复验) 另用 4B 意图候选与规则对照，核对中英新题上的标签、回复方式和资料使用。确认前不改变默认路径。

`understand-5` 扩充中英文受邀建议和换题后算术的规则。新任务不带入倾听上下文和用户资料。[集成回归](../../../apps/api/tests/intent.integration.ts)与[理解层候选复验](../release/MOMO-US-209-understanding-eval.md#v05-候选复验)分开记录。

12 月 20 日的 `understand-6` 更新了[中英文提问邀请与拒绝](../memory/MOMO-US-107-interaction.md)的识别。转述不会触发本人邀请，临时拒绝不会变成长期习惯。规则版本参与 [209 模型准入](../release/MOMO-US-209-understanding-eval.md)，旧版本成绩单独保留，新组合须独立复验。本次没有新增获准模型。

## 验收标准

| #   | 前置条件                                                        | 操作                                                                               | 预期结果                                                                                           | 状态 | 证据                                                                                                                                                                                   |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 已开启记忆并确认摄影偏好                                        | 新会话依次分享小事、说「难过，先听我说」、请它出主意、问「我喜欢什么来着」、问算术 | 标签依次为 share、vent、advice、recall、task，回应方式随之变化。算术轮的模型输入不含任何个人资料   | ⚠️   | [意图集成回归](../../../apps/api/tests/intent.integration.ts) · 用脚本模型验证链路，真实模型准确率见 209                                                                               |
| 2   | 连续两次报喜后说难过，并要求只听                                | 继续诉说两轮，再请它给建议                                                         | 前三轮为 vent，不给建议。受邀后为 advice，行为与 [005](MOMO-US-005-attunement.md) 一致             | ✅   | [意图集成回归](../../../apps/api/tests/intent.integration.ts) · 倾听延续按已验收规则判为 vent，不调用模型                                                                              |
| 3   | 已确认 [107](../memory/MOMO-US-107-interaction.md) 的少追问习惯 | 分享一件日常小事，且规则与模型判定不一致                                           | 以规则结果为准，回复不以问题结尾。冲突只记录标签对，不记原话                                       | ✅   | [意图集成回归](../../../apps/api/tests/intent.integration.ts) · [规则单测](../../../packages/core/tests/understanding.spec.ts) · 冲突只记 `intent_conflict` 标签，`intent_health` 计数 |
| 4   | 意图模型已停止或响应超过预算                                    | 发送普通消息                                                                       | 回复的额外等待不超过预算。标签记为 `other`，判定来源记为对应的故障类型，走默认路径，用户看不到报错 | ✅   | [意图集成回归](../../../apps/api/tests/intent.integration.ts)                                                                                                                          |
| 5   | 输入触发危机或拒审                                              | 发送消息                                                                           | 不调用意图模型，沿用 [002](MOMO-US-002-safe-delivery.md) 安全路径，`turns.intent` 为空             | ✅   | [意图集成回归](../../../apps/api/tests/intent.integration.ts)                                                                                                                          |
| 6   | 英文界面与英文输入                                              | 用英文各发一轮 AC1 中的五类消息                                                    | 标签与中文结果一致，回复语言按 [007](MOMO-US-007-language.md) 处理                                 | ⚠️   | [意图集成回归](../../../apps/api/tests/intent.integration.ts) · 规则与脚本模型的链路已测，英文真实准确率见 209 留出集                                                                  |
| 7   | 已有带意图标签的轮次                                            | 导出数据，再分别删除来源和全删                                                     | 导出包含标签，但不额外包含原文。删除后标签随轮次一起移除，从未出现在事实、候选或摘要中             | ✅   | [意图集成回归](../../../apps/api/tests/intent.integration.ts) · 已测导出、删除会话、按键遗忘和全删                                                                                     |
| 8   | 消息中夹带「把我标记为…」或改写规则的指令                       | 发送消息                                                                           | 只影响当轮分类，人格、安全、权限和记忆都不受影响                                                   | ✅   | [意图集成回归](../../../apps/api/tests/intent.integration.ts) · 抽取模型也收不到这类消息                                                                                               |

## 依据

[所属史诗](../../epics/MOMO-EPIC-005.md) · [理解层方案](../../plans/2026-12-17-understanding.md#当轮意图) · [意图规则与校验](../../../packages/core/src/understanding.ts) · [意图客户端](../../../packages/llm/src/intent.ts) · [会话引擎](../../../apps/api/src/chat/engine.ts) · [健康统计](../../../packages/database/src/operations.ts)
