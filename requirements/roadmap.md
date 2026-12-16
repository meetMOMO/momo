# 交付路线图

按[12 周实施计划](../README.md#6-12-周实施计划)组织验证顺序。故事可以并行准备，完成时再核对硬依赖。进度见[状态总览](status-overview.md)。

| 周期       | 工作与退出条件                                                                                                                                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第 1–2 周  | 用合成数据打通[会话归属与恢复](stories/conversation/EMBER-US-001-turn-recovery.md)，注入审核和提交故障。建立时钟与费用基线，演练删除 D1 和 D3，按[部署规划](plans/deployment.md)验证轮询、数据库角色隔离和[外部数据流](stories/release/EMBER-US-205-data-routing.md)。 |
| 第 3–4 周  | 验证[危机分流](stories/conversation/EMBER-US-002-safe-delivery.md)和[情绪更新](stories/conversation/EMBER-US-003-emotion.md)，复核并发与重试下的可见结果和[预算限制](stories/release/EMBER-US-202-budget.md)。                                                         |
| 第 5–6 周  | 连通[后台事件](stories/memory/EMBER-US-101-outbox.md)、[事实更正](stories/memory/EMBER-US-102-fact-history.md)和[删除](stories/memory/EMBER-US-103-deletion.md)，从第 5 周末开始连续七天回放，交付内部文本版记录。                                                     |
| 第 7–8 周  | 按[数据地图](../docs/data-lifecycle.md)核对已接入的存储及外部副本，执行隔离备份恢复演练，优先修复回归。                                                                                                                                                                |
| 第 9–12 周 | 交付[评估报告](stories/release/EMBER-US-201-evaluation.md)，完成[滚动部署与回退演练](stories/release/EMBER-US-204-deployment.md)，作出[发布决定](stories/release/EMBER-US-203-release-decision.md)。[两个 Beta](epics/EMBER-EPIC-004.md)按各自证据决定是否开启。       |
