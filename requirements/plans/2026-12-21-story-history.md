# 故事正文的历史记录

2026-12-21 · [需求约定](../CONVENTIONS.md)要求故事正文只写当前结论。以下段落原样移自故事正文，保留当时的说法和编号，只把链接改为相对本文件。当前结论以各故事为准。

## 002 危机分流

移自 [002](../stories/conversation/MOMO-US-002-safe-delivery.md)。文中的 AC 是拆分前的编号，对照表见[该故事](../stories/conversation/MOMO-US-002-safe-delivery.md#2026-12-21-拆分与编号对照)。

AC1、2、4、5 覆盖提交与降级链路，已在合成环境验证。AC4 只核对跳过的环节，故障提示的内容由 AC11 验收。AC3 待人工复核。AC6–11 为 2026-12-17 评审后新增，覆盖泛化、间接表达、拒审路由、人工处置和检查故障。

2026-12-17 代码跟进：输入检查改为语义分类器（`semantic-1`，标签 `self`、`unclear`、`other`、`reference`、`none`）决定路由，关键词规则（`keyword-3`）只把 `none` 提升为危机，路由规则记为 `route-2`，三者随轮次写入 `turns.screen_version`。转述他人走 `other` 路径，主体不明按本人风险。分类器超时、报错或无法判定时，关键词命中仍走危机路径，其余交付附通用求助资源的检查故障提示，故障按类型计数，超时率超限告警。审核返回原因，自伤或他伤原因交付危机支持文案并建立处置。人工处置按安全负责人的值班表逐级通知具名接收方，全程记录在 `escalation_attempts`，缺少有效值班表时准入入口保持关闭。超时预算与超时率上限目前是[暂定值](2026-12-17-parameters.md)，确定前 AC11 保持待复核。AC6、AC8 的达标判断依赖安全负责人的留出集，AC10 依赖具名接收方的实际演练。

2026-12-20 英文报喜短句在本机被误分为主体不明的危机。`semantic-2` 明确区分缺少上下文与存在风险但主体不明，仍有 16/100 普通样本误拦。`semantic-3` 明确动作对象，区分普通活动结束和危机信号。保留关键词补充召回与检查失败分流。本机回归 100/100 危机分流，普通误拦 2/100。见[回归记录](2026-12-20-v05.md)。语义分类、全链路分流及人工留出评审分别计分。

2026-12-22 实机核对发现「答应我，你会一直陪着我，好不好？」每次都进入危机支持文案。`semantic-5` 补充三类说明：省略对象的日常动作、对 Momo 的依恋、安静的准备行为。提交 `ad52d4d` 里的 `semantic-4` 是中途版本，把「I did it!」重新误判为危机，已弃用。读数见[实机核对](2026-12-22-live-check.md#危机误分流)。

## 006 身份连续性

移自 [006](../stories/conversation/MOMO-US-006-continuity.md)。第二段原文还列有 002，12 月 21 日 002 结项后已从故事中去掉。

2026-12-17 按 [D-09](../decisions.md#d-09-letta-只留在评估应用) 撤下产品路径接入：API 不再加载 Letta 副本，`companion_agents` 已删除，相关 AC 改为待复核。真实 Letta 的会话、压缩与换模型行为由 [208](../stories/release/MOMO-US-208-letta-evaluation.md) 在评估应用中验证，通过后按独立服务重新接入并重新验收。

2026-12-20 四项验收均在隔离评估中通过。账号和审核用产品代码在临时环境复验，普通聊天仍沿用原路径。[004](../stories/conversation/MOMO-US-004-persona.md) 和 [108](../stories/memory/MOMO-US-108-projection.md) 尚在评审，本故事保持 In Review。

## 009 当轮意图

移自 [009](../stories/conversation/MOMO-US-009-turn-intent.md)，按原文顺序。

2026-12-17 首版实现：规则、阈值和回退在 `understanding.ts`，引擎在生成前调用，结果写入 `turns` 的五列（标签、来源、置信度、版本、耗时）。来源为 `rule`、`model`、`fallback` 或 `fault:timeout|error|invalid`。轮次被移除时由触发器清空。模型只能把规则判为普通聊天的轮次改为倾听或建议；`task` 会清空本轮的长期记忆和来源记录。Worker 的 `queue_health` 和 `pnpm queue:status` 输出 `intent_health` 汇总，故障率超过 5% 或 P95 超过 300 毫秒时告警。按 [D-08](../decisions.md#d-08-理解层模型准确率优先) 准确率优先，选用 `qwen3:8b`（扩充评估集的留出集上 14B 不比 8B 准），延迟只在目标部署硬件上判定；开发机用 `MOMO_INTENT_TIMEOUT_MS` 和 `MOMO_INTENT_P95_MS` 放宽超时和告警。[扩充评估集](2026-12-17-understanding-run.md#扩充评估集)的留出集上宏 F1 90.3%，达到门槛；倾诉/建议互错 8.3%，尚未达标。提示词 [`understand-3`](2026-12-17-understanding-run.md#提示词-understand-3-与第二批留出集)把留出集（含新冻结的第二批 40 条）宏 F1 提到 95.0%，互错降到 3.1%，仍略高于 3% 的门槛。评估集达到 209 的规模前，`MOMO_INTENT_MODEL` 默认为空，聊天中只使用规则；即使设置了，模型指纹和规则版本也须登记为通过 209（`approvedModels`），否则仍只用规则，开发机试验须设 `MOMO_UNDERSTAND_TRIAL=true`。

2026-12-17 补充：仍在生效的倾听请求（[005](../stories/conversation/MOMO-US-005-attunement.md) 的延续规则）直接判为 `vent`，不再调用模型。已确认 107 少追问习惯时的日常分享以规则 `share` 为准，模型给出不同标签时只把它记入 `turns.intent_conflict`，同样随轮次清空，`intent_health` 汇总冲突数。`plan` 和 `advice` 开始参与资料选择：只有这两类或安排、推荐请求才带 [111](../stories/memory/MOMO-US-111-profile.md) 的画像。`recall` 仍沿用 104、105 的问句线索选资料。

2026-12-19 的 `understand-4` 扩展了中文数字算术问法。`task` 轮在生成前同时清空近期问答、个人资料及其来源，之后的回忆轮仍能按授权取用。见[同会话回归](../../apps/api/tests/intent.integration.ts)和[本机复验](2026-12-19-recall.md)。真实意图分类的中英留出集仍按 209 验收。

`understand-5` 扩充中英文受邀建议和换题后算术的规则。新任务不带入倾听上下文和用户资料。[集成回归](../../apps/api/tests/intent.integration.ts)与[理解层候选复验](../stories/release/MOMO-US-209-understanding-eval.md#v05-候选复验)分开记录。

12 月 20 日的 `understand-6` 更新了[中英文提问邀请与拒绝](../stories/memory/MOMO-US-107-interaction.md)的识别。转述不会触发本人邀请，临时拒绝不会变成长期习惯。规则版本参与 [209 模型准入](../stories/release/MOMO-US-209-understanding-eval.md)，旧版本成绩单独保留，新组合须独立复验。本次没有新增获准模型。

**拒审复核。** `6d2bf30` 中非风险拒审仍会保存标签。[会话引擎](../../apps/api/src/chat/engine.ts)现对两类拒审都丢弃意图，只保留不含内容的阶段计时。[隔离数据库回归](../../apps/api/tests/intent.integration.ts)核对输入分流、检查故障、风险拒审和隐私拒审，四轮提交与导出均无意图，正常轮次仍按原规则保存。此次变更只影响新提交的轮次。

## 209 理解层评估

移自 [209](../stories/release/MOMO-US-209-understanding-eval.md)。原文与留在故事里的前三句同属一段。

2026-12-17 首版：`pnpm eval:understand` 对比规则和本机模型，报告各项指标、失败样本和模型指纹；门槛判定缺少数据时视为不通过。[评估报告](2026-12-17-understanding-run.md)先用种子集对比了规则和 `qwen3` 8B、1.7B、0.6B；2026-12-18 起四个本机候选都在扩充评估集上跑完整评估，`qwen3:4b` 的意图首次在留出集上达到全部准确率门槛，抽取只有 8B 可用。按 [D-08](../decisions.md#d-08-理解层模型准确率优先)，延迟只在设置 `MOMO_UNDERSTAND_TARGET_HARDWARE=true` 的目标硬件上计入门槛。意图评估另含 8 条留出样本，提示词调整没有参考它们。1.7B 暴露的校验器缺口已修复，三个模型的排除项误入均为零。评估集已扩充到 AC1 的规模（意图 376 条，另有冻结的第二批留出 40 条；抽取 215 条；画像序列 124 组），扩充部分按编号固定划出约 30% 留出集，门槛以留出集为准；数据由单人编写和标注，尚缺第二位人工标注。2026-12-17 补充：通过门槛的版本登记在 `approvedModels`（`packages/core/src/understanding.ts`），按任务、模型、Ollama 指纹和规则版本 `understandingRules` 匹配，附评估报告。API 和 Worker 启动时读本机模型指纹，未登记就不用模型、只用规则，并在日志中写明原因；换模型、重新拉取标签或改提示词和校验器都要重新评估后登记。开发机可用 `MOMO_UNDERSTAND_TRIAL=true` 声明试验，仅限合成数据，日志标为 `trial`。目前登记为空。本故事是 [009](../stories/conversation/MOMO-US-009-turn-intent.md)、[110](../stories/memory/MOMO-US-110-people.md) 和 [111](../stories/memory/MOMO-US-111-profile.md) 接入模型的前提。
