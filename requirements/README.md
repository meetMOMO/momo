# Momo 需求管理

**v0.5 验证七天陪伴体验。** 按[路线图](roadmap.md)检查[本轮修复和未验项](plans/2026-12-20-v05.md)，用[人工试聊卡](plans/2026-12-17-tryout.md)复核已审文字，再按[七天试聊](stories/release/MOMO-US-210-seven-day-trial.md)逐日核对同一虚构账号的对话。[会话方案](plans/2026-12-17-companion.md)用于定位问题，[Letta 对照](stories/release/MOMO-US-208-letta-evaluation.md)单独评估。

**下一版把 Momo 部署到自己的服务器，并加上管理后台。** 阶段、任务和前提见[服务器调试版计划](plans/2026-12-22-server-version.md)。

**再下一版接入 iPhone、安卓和小智 ESP32 设备。** 先做小智设备，再做手机，还没有开始开发，见[手机和小智设备接入计划](plans/2026-12-24-platform-access.md)。

Web、会话 API、后台任务和评估共用一套产品需求。先从[未完成需求](status-overview.md#未完成需求)区分待开发、开发中、待验收和仅等前置的故事，再从[能力矩阵](capability-matrix.md)进入具体场景、预期结果和证据。

| 要做的事           | 入口                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 了解范围和交付顺序 | [技术计划](../README.md) · [技术栈](plans/tech-stack.md) · [部署规划与评审](plans/deployment.md) · [路线图](roadmap.md) · [下一版计划](plans/2026-12-22-server-version.md) · [负责人与待交付](owners.md) · [决策记录](decisions.md)                                                                                                                                                                                     |
| 选择史诗           | [文本会话](epics/MOMO-EPIC-001.md) · [长期记忆](epics/MOMO-EPIC-002.md) · [评估与发布](epics/MOMO-EPIC-003.md) · [独立 Beta](epics/MOMO-EPIC-004.md) · [理解用户](epics/MOMO-EPIC-005.md) · [本机语音实验](epics/MOMO-EPIC-006.md) · [服务器版](epics/MOMO-EPIC-007.md) · [管理后台](epics/MOMO-EPIC-008.md) · [标准接口](epics/MOMO-EPIC-009.md) · [手机](epics/MOMO-EPIC-010.md) · [小智设备](epics/MOMO-EPIC-011.md) |
| 新建或调整需求     | [编号与状态约定](CONVENTIONS.md) · [故事模板](stories/story.template.md) · [史诗模板](epics/epic.template.md)                                                                                                                                                                                                                                                                                                           |
| 复核实现           | [验证记录](verification-report.md) · [评审问题模板](reviews/review.template.md) · [删除验证表](../docs/data-lifecycle.md#3-删除验证表) · [需求评审](plans/2026-12-17-requirements-review.md)                                                                                                                                                                                                                            |

归档[评估报告](stories/release/MOMO-US-201-evaluation.md)和[发布决定](stories/release/MOMO-US-203-release-decision.md)后，按[准入清单](verification-report.md#真实用户准入)核对真实用户范围。失败报告可归档，缺少必要证据时保持关闭。

故事文件中的 YAML `status` 是唯一的故事状态来源。史诗通过 `epic` 关联故事。每条验收标准（AC）的结果和证据写在故事正文。修改后在仓库根目录运行以下命令，将源文件与生成的视图一同提交。

```bash
pnpm audit:requirements:update
pnpm audit:requirements
```

检查会验证结构、依赖、证据格式、需求文档中的本地 Markdown 链接和生成结果。`signoff` 列出的安全与隐私验收缺少具名签字时不能标 ✅，见[需求约定](CONVENTIONS.md#状态与证据)。真实服务、跨天场景与删除效果需要按 AC 单独验证。
