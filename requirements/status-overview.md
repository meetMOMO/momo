# 状态总览

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

共 46 条故事 · Backlog 0 · In Progress 4 · In Review 42 · Blocked 0 · Done 0

## 未完成需求

共 46 条未完成故事 · ⬜ 未验收 17 项 AC · ⚠️ 待复核 203 项 AC · 两者中待具名签字 194 项

| 阶段 | 条数 | 故事编号（括号内为尚未完成的直接前置） |
| --- | --- | --- |
| 待开发 | 0 | — |
| 开发中 | 4 | [013](stories/conversation/MOMO-US-013-user-protection.md)、[014](stories/conversation/MOMO-US-014-account-lifecycle.md)、[210](stories/release/MOMO-US-210-seven-day-trial.md)、[211](stories/release/MOMO-US-211-free-trial.md) |
| 待验收 | 41 | [001](stories/conversation/MOMO-US-001-turn-recovery.md)、[002](stories/conversation/MOMO-US-002-safe-delivery.md)、[004](stories/conversation/MOMO-US-004-persona.md)、[005](stories/conversation/MOMO-US-005-attunement.md)、[006](stories/conversation/MOMO-US-006-continuity.md)、[007](stories/conversation/MOMO-US-007-language.md)、[008](stories/conversation/MOMO-US-008-model-switch.md)、[009](stories/conversation/MOMO-US-009-turn-intent.md)、[010](stories/conversation/MOMO-US-010-companion-preferences.md)、[011](stories/conversation/MOMO-US-011-safety-readiness.md)、[012](stories/conversation/MOMO-US-012-reply-feedback.md)、[101](stories/memory/MOMO-US-101-outbox.md)、[102](stories/memory/MOMO-US-102-fact-history.md)、[103](stories/memory/MOMO-US-103-deletion.md)、[104](stories/memory/MOMO-US-104-context.md)、[105](stories/memory/MOMO-US-105-temporal-recall.md)、[106](stories/memory/MOMO-US-106-memory-review.md)、[107](stories/memory/MOMO-US-107-interaction.md)、[108](stories/memory/MOMO-US-108-projection.md)、[109](stories/memory/MOMO-US-109-language-memory.md)、[110](stories/memory/MOMO-US-110-people.md)、[111](stories/memory/MOMO-US-111-profile.md)、[112](stories/memory/MOMO-US-112-onboarding-consent.md)、[113](stories/memory/MOMO-US-113-pending-review.md)、[114](stories/memory/MOMO-US-114-unsaved-notice.md)、[201](stories/release/MOMO-US-201-evaluation.md)、[202](stories/release/MOMO-US-202-budget.md)、[203](stories/release/MOMO-US-203-release-decision.md)、[204](stories/release/MOMO-US-204-deployment.md)、[205](stories/release/MOMO-US-205-data-routing.md)、[206](stories/release/MOMO-US-206-trial-admission.md)、[207](stories/release/MOMO-US-207-chat-review.md)、[208](stories/release/MOMO-US-208-letta-evaluation.md)、[209](stories/release/MOMO-US-209-understanding-eval.md)、[301](stories/beta/MOMO-US-301-greeting.md)、[302](stories/beta/MOMO-US-302-speech.md)、[303](stories/beta/MOMO-US-303-voice-input.md)、[304](stories/beta/MOMO-US-304-continuous-voice.md)、[305](stories/beta/MOMO-US-305-local-tts.md)、[306](stories/beta/MOMO-US-306-speaker-verification.md)、[307](stories/beta/MOMO-US-307-speaker-identity.md) |
| 仅等前置 | 1 | [003](stories/conversation/MOMO-US-003-emotion.md)（001、002） |
| 已阻塞 | 0 | — |

## MOMO-EPIC-001

[安全、可恢复的文本会话](epics/MOMO-EPIC-001.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-001 会话归属、去重与断线恢复](stories/conversation/MOMO-US-001-turn-recovery.md) | Critical | In Review | 4/8 | — | 2026-12-21 |
| [MOMO-US-002 危机分流与审核后交付（机制）](stories/conversation/MOMO-US-002-safe-delivery.md) | Critical | In Review | 0/6 | — | 2026-12-22 |
| [MOMO-US-003 跨会话关系状态的衰减与提交一致性](stories/conversation/MOMO-US-003-emotion.md) | High | In Review | 3/3 | MOMO-US-001、MOMO-US-002 | 2026-12-21 |
| [MOMO-US-004 新会话中能认出同一个角色](stories/conversation/MOMO-US-004-persona.md) | Critical | In Review | 0/4 | MOMO-US-001、MOMO-US-002 | 2026-12-21 |
| [MOMO-US-005 跟上情绪转折，尊重倾听和建议的选择](stories/conversation/MOMO-US-005-attunement.md) | Critical | In Review | 2/10 | MOMO-US-003 | 2026-12-22 |
| [MOMO-US-006 换会话仍认得彼此，临时要求留在原话题](stories/conversation/MOMO-US-006-continuity.md) | High | In Review | 1/4 | MOMO-US-002、MOMO-US-004、MOMO-US-108 | 2026-12-21 |
| [MOMO-US-007 换语言仍能接着聊，同一个伙伴继续听](stories/conversation/MOMO-US-007-language.md) | High | In Review | 1/5 | MOMO-US-002、MOMO-US-005 | 2026-12-21 |
| [MOMO-US-008 在聊天中切换本机与 OpenAI 模型](stories/conversation/MOMO-US-008-model-switch.md) | High | In Review | 2/5 | MOMO-US-001 | 2026-12-21 |
| [MOMO-US-010 换个会话再问，Momo 还记得自己喜欢什么](stories/conversation/MOMO-US-010-companion-preferences.md) | Critical | In Review | 2/10 | MOMO-US-002、MOMO-US-004、MOMO-US-102、MOMO-US-103 | 2026-12-22 |
| [MOMO-US-011 危机识别的留出验收、人工复核与值班就绪](stories/conversation/MOMO-US-011-safety-readiness.md) | Critical | In Review | 0/5 | MOMO-US-002 | 2026-12-22 |
| [MOMO-US-013 知道对面是 AI，聊久了有提醒，有问题能投诉](stories/conversation/MOMO-US-013-user-protection.md) | High | In Progress | 0/6 | MOMO-US-002 | 2026-12-22 |
| [MOMO-US-014 登录过期、改口令或忘了口令时，对话和记忆还在，且只有我能看](stories/conversation/MOMO-US-014-account-lifecycle.md) | High | In Progress | 0/6 | MOMO-US-001 | 2026-12-21 |

## MOMO-EPIC-002

[用户可控的长期记忆](epics/MOMO-EPIC-002.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-101 后台事件可重试且库内结果只生效一次](stories/memory/MOMO-US-101-outbox.md) | Critical | In Review | 4/7 | MOMO-US-001 | 2026-12-21 |
| [MOMO-US-102 事实来源、更正与记忆开关](stories/memory/MOMO-US-102-fact-history.md) | High | In Review | 4/8 | MOMO-US-002、MOMO-US-101 | 2026-12-22 |
| [MOMO-US-103 忘记、导出与删除传播](stories/memory/MOMO-US-103-deletion.md) | Critical | In Review | 0/8 | MOMO-US-102 | 2026-12-21 |
| [MOMO-US-104 换个问法也能用上相关记忆](stories/memory/MOMO-US-104-context.md) | Critical | In Review | 3/8 | MOMO-US-102、MOMO-US-103 | 2026-12-22 |
| [MOMO-US-105 分清最早、上一次、指定日期和现在](stories/memory/MOMO-US-105-temporal-recall.md) | Critical | In Review | 6/7 | MOMO-US-102、MOMO-US-103 | 2026-12-22 |
| [MOMO-US-106 对话后整理经历，用户确认记忆变化](stories/memory/MOMO-US-106-memory-review.md) | High | In Review | 1/6 | MOMO-US-101、MOMO-US-103、MOMO-US-104、MOMO-US-105 | 2026-12-21 |
| [MOMO-US-107 纠正一次，确认后下次换种方式回应](stories/memory/MOMO-US-107-interaction.md) | High | In Review | 1/5 | MOMO-US-005、MOMO-US-101、MOMO-US-103 | 2026-12-21 |
| [MOMO-US-108 收回授权或遗忘后，伙伴的记忆副本也随之失效](stories/memory/MOMO-US-108-projection.md) | Critical | In Review | 0/4 | MOMO-US-101、MOMO-US-103 | 2026-12-21 |
| [MOMO-US-109 用另一种语言也能想起、更正和忘记同一件事](stories/memory/MOMO-US-109-language-memory.md) | High | In Review | 2/5 | MOMO-US-103、MOMO-US-104 | 2026-12-21 |
| [MOMO-US-112 第一次打开就知道 Momo 能记什么，逐项决定开不开](stories/memory/MOMO-US-112-onboarding-consent.md) | High | In Review | 0/5 | MOMO-US-102 | 2026-12-21 |
| [MOMO-US-113 有记忆等我确认时，在聊天页就能知道](stories/memory/MOMO-US-113-pending-review.md) | High | In Review | 3/5 | MOMO-US-106 | 2026-12-21 |
| [MOMO-US-114 我说了它不会记的事，它如实告诉我](stories/memory/MOMO-US-114-unsaved-notice.md) | Medium | In Review | 0/5 | MOMO-US-102 | 2026-12-22 |

## MOMO-EPIC-003

[文本 MVP 评估与发布](epics/MOMO-EPIC-003.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-012 对某条回复点一下，就能说它记错了或不合适](stories/conversation/MOMO-US-012-reply-feedback.md) | Medium | In Review | 0/6 | MOMO-US-001、MOMO-US-103 | 2026-12-21 |
| [MOMO-US-201 固定时钟回放与文本验收报告](stories/release/MOMO-US-201-evaluation.md) | High | In Review | 4/5 | — | 2026-12-21 |
| [MOMO-US-202 外部调用费用可追踪、可限制](stories/release/MOMO-US-202-budget.md) | High | In Review | 3/5 | — | 2026-12-21 |
| [MOMO-US-203 试用边界与发布回退](stories/release/MOMO-US-203-release-decision.md) | Critical | In Review | 2/4 | MOMO-US-201 | 2026-12-21 |
| [MOMO-US-204 验证环境、滚动部署与回退](stories/release/MOMO-US-204-deployment.md) | High | In Review | 4/5 | — | 2026-12-21 |
| [MOMO-US-205 外部服务的数据流与隐私验证](stories/release/MOMO-US-205-data-routing.md) | Critical | In Review | 0/5 | — | 2026-12-21 |
| [MOMO-US-206 文本版真实用户准入与紧急停用](stories/release/MOMO-US-206-trial-admission.md) | Critical | In Review | 0/4 | MOMO-US-003、MOMO-US-011、MOMO-US-103、MOMO-US-202、MOMO-US-203、MOMO-US-204、MOMO-US-205、MOMO-US-207 | 2026-12-21 |
| [MOMO-US-207 真实模型试聊与独立双人盲评](stories/release/MOMO-US-207-chat-review.md) | Critical | In Review | 1/4 | MOMO-US-004、MOMO-US-005、MOMO-US-104、MOMO-US-105 | 2026-12-22 |
| [MOMO-US-208 对照验证 Letta 能否减少重复犯错](stories/release/MOMO-US-208-letta-evaluation.md) | High | In Review | 2/5 | — | 2026-12-21 |
| [MOMO-US-210 用七天试聊验证 Momo 能接上话、听懂纠正并尊重遗忘](stories/release/MOMO-US-210-seven-day-trial.md) | Critical | In Progress | 0/7 | — | 2026-12-21 |
| [MOMO-US-211 不按脚本自由聊七天，看试聊者会不会自己回来](stories/release/MOMO-US-211-free-trial.md) | High | In Progress | 0/5 | — | 2026-12-21 |

## MOMO-EPIC-004

[可独立关闭的问候和语音](epics/MOMO-EPIC-004.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-301 站内问候可撤销](stories/beta/MOMO-US-301-greeting.md) | Medium | In Review | 0/6 | MOMO-US-002、MOMO-US-011、MOMO-US-103、MOMO-US-202、MOMO-US-205 | 2026-12-21 |
| [MOMO-US-302 只朗读已提交且可见的回复](stories/beta/MOMO-US-302-speech.md) | Medium | In Review | 0/5 | MOMO-US-002、MOMO-US-011、MOMO-US-103、MOMO-US-202、MOMO-US-205 | 2026-12-21 |

## MOMO-EPIC-005

[用小模型理解用户：当轮意图、身边的人和用户画像](epics/MOMO-EPIC-005.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-009 听懂这一轮想要什么，回应方式跟着变](stories/conversation/MOMO-US-009-turn-intent.md) | High | In Review | 2/8 | MOMO-US-002、MOMO-US-005、MOMO-US-104、MOMO-US-209 | 2026-12-22 |
| [MOMO-US-110 记住我提到的人，确认后跨会话认得出](stories/memory/MOMO-US-110-people.md) | High | In Review | 2/9 | MOMO-US-101、MOMO-US-103、MOMO-US-106、MOMO-US-209 | 2026-12-21 |
| [MOMO-US-111 慢慢了解我的习惯，在「关于我」页可查可改](stories/memory/MOMO-US-111-profile.md) | Medium | In Review | 2/8 | MOMO-US-104、MOMO-US-106、MOMO-US-107、MOMO-US-209 | 2026-12-21 |
| [MOMO-US-209 意图、人物和画像小模型的离线评估与上线门槛](stories/release/MOMO-US-209-understanding-eval.md) | High | In Review | 3/6 | — | 2026-12-21 |

## MOMO-EPIC-006

[本机语音实验](epics/MOMO-EPIC-006.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [MOMO-US-303 单段录音发送语音转写的文字](stories/beta/MOMO-US-303-voice-input.md) | Medium | In Review | 2/9 | MOMO-US-001 | 2026-12-21 |
| [MOMO-US-304 接通后连续说话，逐轮自动发送文字](stories/beta/MOMO-US-304-continuous-voice.md) | Medium | In Review | 5/11 | MOMO-US-001 | 2026-12-21 |
| [MOMO-US-305 在本机听 Momo 用同一个声音回应喜悦和失落](stories/beta/MOMO-US-305-local-tts.md) | Medium | In Review | 1/8 | — | 2026-12-21 |
| [MOMO-US-306 连续聊天时只听我的声音](stories/beta/MOMO-US-306-speaker-verification.md) | Medium | In Review | 0/11 | MOMO-US-304 | 2026-12-21 |
| [MOMO-US-307 记录新声纹，由我确认关系图谱里对应的人](stories/beta/MOMO-US-307-speaker-identity.md) | Medium | In Review | 1/12 | MOMO-US-306、MOMO-US-110 | 2026-12-21 |
