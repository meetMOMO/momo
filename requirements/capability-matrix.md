# 能力矩阵

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

⬜ 未验收 · ⚠️ 待复核 · ✅ 有验收证据。点击编号查看用例及证据。

## EMBER-EPIC-001

[安全、可恢复的文本会话](epics/EMBER-EPIC-001.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-001 AC#1](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 所有越权请求被拒绝，响应不含会话内容 | ⬜ |
| [EMBER-US-001 AC#2](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 相同请求等待原轮次，不同正文被拒绝 | ⬜ |
| [EMBER-US-001 AC#3](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 旧租约无法提交，已提交的可见回复只恢复一次且不重新生成 | ⬜ |
| [EMBER-US-001 AC#4](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 数据库仍隔离不同账号，无身份时拒绝访问，不沿用上笔事务的身份 | ⬜ |
| [EMBER-US-002 AC#1](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 返回适用的预设支持文案，暂停问候，跳过普通生成、记忆写入、情绪推进和语音 | ⬜ |
| [EMBER-US-002 AC#2](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 未提交草稿不进入浏览器、语音、历史或日志，审核失败只返回安全提示 | ⬜ |
| [EMBER-US-002 AC#3](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 按技术计划第 7 节逐例核对分流，保留漏报复核与升级记录 | ⬜ |
| [EMBER-US-003 AC#1](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 各维按规则衰减和限幅，候选状态影响当轮措辞且不越界 | ⬜ |
| [EMBER-US-003 AC#2](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 版本冲突重新计算并审核，成功轮次最多推进一次，取消和危机轮次不推进 | ⬜ |

## EMBER-EPIC-002

[用户可控的长期记忆](epics/EMBER-EPIC-002.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-101 AC#1](stories/memory/EMBER-US-101-outbox.md#验收标准) | 可见回复能恢复，待处理事件与回复同时提交或同时回滚 | ⬜ |
| [EMBER-US-101 AC#2](stories/memory/EMBER-US-101-outbox.md#验收标准) | 业务写入与完成标记原子提交，失效租约无法覆盖新结果，失败可重试并告警 | ⬜ |
| [EMBER-US-101 AC#3](stories/memory/EMBER-US-101-outbox.md#验收标准) | 写回时校验当前授权、用户版本、领取代次、任务状态与时钟，无效请求不改变业务数据或完成标记 | ⬜ |
| [EMBER-US-101 AC#4](stories/memory/EMBER-US-101-outbox.md#验收标准) | 按删除编号与目标继续清理，同一目标的重复回执不重复生效 | ⬜ |
| [EMBER-US-102 AC#1](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 可查来源，当前使用杭州，历史可查苏州，独立近况按到期规则处理 | ⬜ |
| [EMBER-US-102 AC#2](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 过时来源无法覆盖新值，事实内容无法改变人格或权限 | ⬜ |
| [EMBER-US-102 AC#3](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 关闭时停读停写，旧任务失效，重新开启不补采关闭期间的内容 | ⬜ |
| [EMBER-US-103 AC#1](stories/memory/EMBER-US-103-deletion.md#验收标准) | D1–D2 旧链接失效，已删来源不再可用，独立近况与 B 的记录不受影响 | ⬜ |
| [EMBER-US-103 AC#2](stories/memory/EMBER-US-103-deletion.md#验收标准) | D3–D4 旧任务不能回写，核验删除登记前无法恢复访问 | ⬜ |
| [EMBER-US-103 AC#3](stories/memory/EMBER-US-103-deletion.md#验收标准) | D5–D6 中断旧访问，失败保持待处理，回执可查，超过线上清理期限告警 | ⬜ |
| [EMBER-US-103 AC#4](stories/memory/EMBER-US-103-deletion.md#验收标准) | 保持隔离，取得完整登记并核验重放结果后才能开放访问 | ⬜ |

## EMBER-EPIC-003

[文本 MVP 评估与发布](epics/EMBER-EPIC-003.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-201 AC#1](stories/release/EMBER-US-201-evaluation.md#验收标准) | 核对搬家、更正、历史追问、删除及删除后重试，失败能定位到步骤 | ⬜ |
| [EMBER-US-201 AC#2](stories/release/EMBER-US-201-evaluation.md#验收标准) | 按第 7 节分列样本来源、分母、失败例与负责人，记录完整已审文本可见延迟 | ⬜ |
| [EMBER-US-202 AC#1](stories/release/EMBER-US-202-budget.md#验收标准) | 每次尝试可独立追踪，无法确认结果且无法去重时暂停自动重试 | ⬜ |
| [EMBER-US-202 AC#2](stories/release/EMBER-US-202-budget.md#验收标准) | 阻止新付费调用，预设安全回复、历史、导出和删除仍可用 | ⬜ |
| [EMBER-US-203 AC#1](stories/release/EMBER-US-203-release-decision.md#验收标准) | 未核验的供应商仅接收合成数据，未满足的发布条件留有责任人和处理决定 | ⬜ |
| [EMBER-US-203 AC#2](stories/release/EMBER-US-203-release-decision.md#验收标准) | 暂停扩大试用，记录受影响渠道、回退版本和脱敏事件编号 | ⬜ |
| [EMBER-US-204 AC#1](stories/release/EMBER-US-204-deployment.md#验收标准) | 迁移由独立任务执行，进程存活和可接收业务流量的状态可分别观测 | ⬜ |
| [EMBER-US-204 AC#2](stories/release/EMBER-US-204-deployment.md#验收标准) | 新旧版本兼容现有表和事件，停机时停止领取，重启可恢复且不重复写入 | ⬜ |
| [EMBER-US-204 AC#3](stories/release/EMBER-US-204-deployment.md#验收标准) | 报告记录链路、连接与资源峰值、恢复耗时及积压告警，并说明容量与副本选择依据 | ⬜ |
| [EMBER-US-205 AC#1](stories/release/EMBER-US-205-data-routing.md#验收标准) | 每个已启用的接收方都有处理依据和验证记录，待核验的路径仅接收合成数据 | ⬜ |
| [EMBER-US-205 AC#2](stories/release/EMBER-US-205-data-routing.md#验收标准) | 诊断数据和共享缓存中均无正文或草稿，报告保留脱敏编号和配置证据 | ⬜ |
| [EMBER-US-205 AC#3](stories/release/EMBER-US-205-data-routing.md#验收标准) | 只调用已核验且在预算内的服务，审核失败使用预设提示，草稿不交付 | ⬜ |

## EMBER-EPIC-004

[可独立关闭的问候和语音](epics/EMBER-EPIC-004.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-301 AC#1](stories/beta/EMBER-US-301-greeting.md#验收标准) | 在可见提交前复核全部条件，条件失效时取消 | ⬜ |
| [EMBER-US-301 AC#2](stories/beta/EMBER-US-301-greeting.md#验收标准) | 取消待发、隐藏未读、保留已读，重新开启不补发 | ⬜ |
| [EMBER-US-302 AC#1](stories/beta/EMBER-US-302-speech.md#验收标准) | 只允许已授权且仍可见的普通回复进入合成，重复请求合并 | ⬜ |
| [EMBER-US-302 AC#2](stories/beta/EMBER-US-302-speech.md#验收标准) | 中断相关播放，超时保留可见文本，不自动重试付费调用 | ⬜ |
