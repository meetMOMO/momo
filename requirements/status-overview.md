# 状态总览

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

<<<<<<< HEAD
共 26 条故事 · Backlog 0 · In Progress 0 · In Review 22 · Blocked 0 · Done 4
=======
共 27 条故事 · Backlog 2 · In Progress 12 · In Review 8 · Blocked 0 · Done 5
>>>>>>> origin/main

## MOMO-EPIC-001

[安全、可恢复的文本会话](epics/MOMO-EPIC-001.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-001 会话归属、去重与断线恢复](stories/conversation/MOMO-US-001-turn-recovery.md) | Critical | Done | 8/8 | — | 2026-12-16 |
| [MOMO-US-002 危机分流与审核后交付](stories/conversation/MOMO-US-002-safe-delivery.md) | Critical | In Review | 6/11 | — | 2026-12-17 |
| [MOMO-US-003 跨会话关系状态的衰减与提交一致性](stories/conversation/MOMO-US-003-emotion.md) | High | In Review | 3/3 | MOMO-US-001、MOMO-US-002 | 2026-12-17 |
<<<<<<< HEAD
| [MOMO-US-004 新会话中能认出同一个角色](stories/conversation/MOMO-US-004-persona.md) | Critical | In Review | 2/4 | MOMO-US-001、MOMO-US-002 | 2026-12-17 |
| [MOMO-US-005 跟上情绪转折，尊重倾听和建议的选择](stories/conversation/MOMO-US-005-attunement.md) | Critical | In Review | 4/7 | MOMO-US-003 | 2026-12-17 |
| [MOMO-US-006 换会话仍认得彼此，临时要求留在原话题](stories/conversation/MOMO-US-006-continuity.md) | High | In Review | 2/4 | MOMO-US-002、MOMO-US-004、MOMO-US-108 | 2026-12-17 |
| [MOMO-US-007 换语言仍能接着聊，同一个伙伴继续听](stories/conversation/MOMO-US-007-language.md) | High | In Review | 4/5 | MOMO-US-002、MOMO-US-005 | 2026-12-17 |
=======
| [MOMO-US-004 新会话中能认出同一个角色](stories/conversation/MOMO-US-004-persona.md) | Critical | In Progress | 0/4 | MOMO-US-001、MOMO-US-002 | 2026-12-17 |
| [MOMO-US-005 跟上情绪转折，尊重倾听和建议的选择](stories/conversation/MOMO-US-005-attunement.md) | Critical | In Progress | 2/7 | MOMO-US-003 | 2026-12-17 |
| [MOMO-US-006 换会话仍认得彼此，临时要求留在原话题](stories/conversation/MOMO-US-006-continuity.md) | High | In Progress | 1/4 | MOMO-US-002、MOMO-US-004、MOMO-US-108 | 2026-12-17 |
| [MOMO-US-007 换语言仍能接着聊，同一个伙伴继续听](stories/conversation/MOMO-US-007-language.md) | High | In Progress | 3/5 | MOMO-US-002、MOMO-US-005 | 2026-12-17 |
| [MOMO-US-008 在聊天中切换本机与 OpenAI 模型](stories/conversation/MOMO-US-008-model-switch.md) | High | Done | 5/5 | MOMO-US-001 | 2026-12-17 |
>>>>>>> origin/main

## MOMO-EPIC-002

[用户可控的长期记忆](epics/MOMO-EPIC-002.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-101 后台事件可重试且库内结果只生效一次](stories/memory/MOMO-US-101-outbox.md) | Critical | Done | 7/7 | MOMO-US-001 | 2026-12-16 |
| [MOMO-US-102 事实来源、更正与记忆开关](stories/memory/MOMO-US-102-fact-history.md) | High | In Review | 8/8 | MOMO-US-002、MOMO-US-101 | 2026-12-17 |
| [MOMO-US-103 忘记、导出与删除传播](stories/memory/MOMO-US-103-deletion.md) | Critical | In Review | 8/8 | MOMO-US-102 | 2026-12-17 |
| [MOMO-US-104 换个问法也能用上相关记忆](stories/memory/MOMO-US-104-context.md) | Critical | In Review | 6/8 | MOMO-US-102、MOMO-US-103 | 2026-12-17 |
| [MOMO-US-105 分清最早、上一次、指定日期和现在](stories/memory/MOMO-US-105-temporal-recall.md) | Critical | In Review | 4/6 | MOMO-US-102、MOMO-US-103 | 2026-12-17 |
| [MOMO-US-106 对话后整理经历，用户确认记忆变化](stories/memory/MOMO-US-106-memory-review.md) | High | In Review | 6/6 | MOMO-US-101、MOMO-US-103、MOMO-US-104、MOMO-US-105 | 2026-12-17 |
| [MOMO-US-107 纠正一次，确认后下次换种方式回应](stories/memory/MOMO-US-107-interaction.md) | High | In Review | 5/5 | MOMO-US-005、MOMO-US-006、MOMO-US-101 | 2026-12-17 |
| [MOMO-US-108 收回授权或遗忘后，伙伴的记忆副本也随之失效](stories/memory/MOMO-US-108-projection.md) | Critical | In Review | 3/4 | MOMO-US-101、MOMO-US-103 | 2026-12-17 |
| [MOMO-US-109 用另一种语言也能想起、更正和忘记同一件事](stories/memory/MOMO-US-109-language-memory.md) | High | In Review | 5/5 | MOMO-US-103、MOMO-US-104 | 2026-12-17 |

## MOMO-EPIC-003

[文本 MVP 评估与发布](epics/MOMO-EPIC-003.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-201 固定时钟回放与文本验收报告](stories/release/MOMO-US-201-evaluation.md) | High | In Review | 4/5 | — | 2026-12-17 |
| [MOMO-US-202 外部调用费用可追踪、可限制](stories/release/MOMO-US-202-budget.md) | High | Done | 5/5 | — | 2026-12-17 |
| [MOMO-US-203 试用边界与发布回退](stories/release/MOMO-US-203-release-decision.md) | Critical | In Review | 4/4 | MOMO-US-201 | 2026-12-17 |
| [MOMO-US-204 验证环境、滚动部署与回退](stories/release/MOMO-US-204-deployment.md) | High | In Review | 4/5 | — | 2026-12-17 |
| [MOMO-US-205 外部服务的数据流与隐私验证](stories/release/MOMO-US-205-data-routing.md) | Critical | Done | 5/5 | — | 2026-12-17 |
| [MOMO-US-206 文本版真实用户准入与紧急停用](stories/release/MOMO-US-206-trial-admission.md) | Critical | In Review | 3/4 | MOMO-US-003、MOMO-US-103、MOMO-US-202、MOMO-US-203、MOMO-US-204、MOMO-US-205、MOMO-US-207 | 2026-12-17 |
<<<<<<< HEAD
| [MOMO-US-207 真实模型试聊与独立双人盲评](stories/release/MOMO-US-207-chat-review.md) | Critical | In Review | 1/4 | MOMO-US-004、MOMO-US-005、MOMO-US-104、MOMO-US-105 | 2026-12-17 |
| [MOMO-US-208 对照验证 Letta 能否减少重复犯错](stories/release/MOMO-US-208-letta-evaluation.md) | High | In Review | 1/5 | — | 2026-12-17 |
=======
| [MOMO-US-207 真实模型试聊与独立双人盲评](stories/release/MOMO-US-207-chat-review.md) | Critical | In Progress | 1/4 | MOMO-US-004、MOMO-US-005、MOMO-US-104、MOMO-US-105 | 2026-12-17 |
| [MOMO-US-208 对照验证 Letta 能否减少重复犯错](stories/release/MOMO-US-208-letta-evaluation.md) | High | In Progress | 2/5 | — | 2026-12-17 |
>>>>>>> origin/main

## MOMO-EPIC-004

[可独立关闭的问候和语音](epics/MOMO-EPIC-004.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-301 站内问候可撤销](stories/beta/MOMO-US-301-greeting.md) | Medium | In Review | 6/6 | MOMO-US-002、MOMO-US-103、MOMO-US-202、MOMO-US-205 | 2026-12-17 |
| [MOMO-US-302 只朗读已提交且可见的回复](stories/beta/MOMO-US-302-speech.md) | Medium | In Review | 4/5 | MOMO-US-002、MOMO-US-103、MOMO-US-202、MOMO-US-205 | 2026-12-17 |
