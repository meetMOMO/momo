# 状态总览

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

共 14 条故事 · Backlog 0 · In Progress 5 · In Review 6 · Blocked 0 · Done 3

## EMBER-EPIC-001

[安全、可恢复的文本会话](epics/EMBER-EPIC-001.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [EMBER-US-001 会话归属、去重与断线恢复](stories/conversation/EMBER-US-001-turn-recovery.md) | Critical | Done | 8/8 | — | 2026-12-16 |
| [EMBER-US-002 危机分流与审核后交付](stories/conversation/EMBER-US-002-safe-delivery.md) | Critical | In Review | 4/5 | — | 2026-12-17 |
| [EMBER-US-003 跨会话的人格与情绪一致性](stories/conversation/EMBER-US-003-emotion.md) | High | In Review | 3/3 | EMBER-US-001、EMBER-US-002 | 2026-12-16 |

## EMBER-EPIC-002

[用户可控的长期记忆](epics/EMBER-EPIC-002.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [EMBER-US-101 后台事件可重试且库内结果只生效一次](stories/memory/EMBER-US-101-outbox.md) | Critical | Done | 7/7 | EMBER-US-001 | 2026-12-16 |
| [EMBER-US-102 事实来源、更正与记忆开关](stories/memory/EMBER-US-102-fact-history.md) | High | In Review | 8/8 | EMBER-US-002、EMBER-US-101 | 2026-12-16 |
| [EMBER-US-103 忘记、导出与删除传播](stories/memory/EMBER-US-103-deletion.md) | Critical | In Progress | 4/8 | EMBER-US-102 | 2026-12-16 |

## EMBER-EPIC-003

[文本 MVP 评估与发布](epics/EMBER-EPIC-003.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [EMBER-US-201 固定时钟回放与文本验收报告](stories/release/EMBER-US-201-evaluation.md) | High | In Progress | 4/5 | — | 2026-12-17 |
| [EMBER-US-202 外部调用费用可追踪、可限制](stories/release/EMBER-US-202-budget.md) | High | Done | 5/5 | — | 2026-12-17 |
| [EMBER-US-203 试用边界与发布回退](stories/release/EMBER-US-203-release-decision.md) | Critical | In Progress | 2/4 | EMBER-US-201 | 2026-12-17 |
| [EMBER-US-204 验证环境、滚动部署与回退](stories/release/EMBER-US-204-deployment.md) | High | In Progress | 4/5 | — | 2026-12-17 |
| [EMBER-US-205 外部服务的数据流与隐私验证](stories/release/EMBER-US-205-data-routing.md) | Critical | In Progress | 1/5 | — | 2026-12-17 |
| [EMBER-US-206 文本版真实用户准入与紧急停用](stories/release/EMBER-US-206-trial-admission.md) | Critical | In Review | 3/4 | EMBER-US-003、EMBER-US-103、EMBER-US-202、EMBER-US-203、EMBER-US-204、EMBER-US-205 | 2026-12-17 |

## EMBER-EPIC-004

[可独立关闭的问候和语音](epics/EMBER-EPIC-004.md)

| 故事 | 优先级 | 状态 | 通过 AC | 前置 / 阻塞 | 更新 |
| --- | --- | --- | --- | --- | --- |
| [EMBER-US-301 站内问候可撤销](stories/beta/EMBER-US-301-greeting.md) | Medium | In Review | 5/6 | EMBER-US-002、EMBER-US-103、EMBER-US-202、EMBER-US-205 | 2026-12-17 |
| [EMBER-US-302 只朗读已提交且可见的回复](stories/beta/EMBER-US-302-speech.md) | Medium | In Review | 3/5 | EMBER-US-002、EMBER-US-103、EMBER-US-202、EMBER-US-205 | 2026-12-17 |
