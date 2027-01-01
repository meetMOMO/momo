# Momo 需求管理

**下一个目标是让第一批受邀的成年人用网页打字聊天。** 按[路线图](roadmap.md)的六个阶段推进，现在在第 0 阶段：先更换泄露的凭据，定下负责人。首批用户已定为住在中国大陆的成年熟人，见[决策 D-31](decisions.md#d-31-第一批只邀请住在中国大陆的熟人)。之后用准备上线的模型做[七天试聊](stories/release/MOMO-US-210-seven-day-trial.md)和[自由试聊](stories/release/MOMO-US-211-free-trial.md)，见[决策 D-29](decisions.md#d-29-先让受邀的成年人用网页打字聊天其他暂缓)。

**服务器版和管理后台**的代码已写好，等验收，见[服务器调试版计划](plans/2026-12-22-server-version.md)。**手机 App 和小智 ESP32 设备**的代码也已写好，停在现状，第 3 阶段再选一个做真机验收，见[接入计划](plans/2026-12-24-platform-access.md)。手机上的注册和 Apple 登录是负责人后来加的，写好了代码，见[决策 D-45](decisions.md#d-45-手机上能注册iphone-能通过-apple-登录)。**Apple Watch 和能安装的网页**也写好了代码，其中手表暂缓验收，见[决策 D-36](decisions.md#d-36-手表单独写电脑用能安装的网页)。**说一声就放音乐**的 demo 已写好，见[技能架构和放音乐](plans/2026-12-26-skills.md)。接着要做的[语音命令](plans/2027-01-01-voice-commands.md)只写了故事。**桌面宠物**在网页上能用了，Mac 上的窗口已写好，等验收，圆屏的脸已画好，等真机，见[决策 D-43](decisions.md#d-43-桌面宠物用现成的聊天页电脑上加一个-tauri-外壳)。

**在后台按区域配置模型和语音供应商**的代码已写好大半，由运维来配，服务器只有一台。还没有接过真实供应商，见[按区域管理供应商的计划](plans/2026-12-26-regional-providers.md)。

Web、会话 API、后台任务和评估共用一套产品需求。先从[未完成需求](status-overview.md#未完成需求)区分待开发、开发中、待验收、仅等前置和暂缓的故事，再从[能力矩阵](capability-matrix.md)进入具体场景、预期结果和证据。

| 要做的事           | 入口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 了解范围和交付顺序 | [技术计划](../README.md) · [技术栈](plans/tech-stack.md) · [部署规划与评审](plans/deployment.md) · [路线图](roadmap.md) · [下一版计划](plans/2026-12-22-server-version.md) · [负责人与待交付](owners.md) · [决策记录](decisions.md)                                                                                                                                                                                                                                                                                                          |
| 选择史诗           | [文本会话](epics/MOMO-EPIC-001.md) · [长期记忆](epics/MOMO-EPIC-002.md) · [评估与发布](epics/MOMO-EPIC-003.md) · [独立 Beta](epics/MOMO-EPIC-004.md) · [理解用户](epics/MOMO-EPIC-005.md) · [本机语音实验](epics/MOMO-EPIC-006.md) · [服务器版](epics/MOMO-EPIC-007.md) · [管理后台](epics/MOMO-EPIC-008.md) · [标准接口](epics/MOMO-EPIC-009.md) · [手机](epics/MOMO-EPIC-010.md) · [小智设备](epics/MOMO-EPIC-011.md) · [手表和电脑](epics/MOMO-EPIC-012.md) · [按区域管理供应商](epics/MOMO-EPIC-013.md) · [技能](epics/MOMO-EPIC-014.md) |
| 新建或调整需求     | [编号与状态约定](CONVENTIONS.md) · [故事模板](stories/story.template.md) · [史诗模板](epics/epic.template.md)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 复核实现           | [验证记录](verification-report.md) · [评审问题模板](reviews/review.template.md) · [删除验证表](../docs/data-lifecycle.md#3-删除验证表) · [需求评审](plans/2026-12-24-requirements-review.md) · [上一版评审](plans/2026-12-17-requirements-review.md)                                                                                                                                                                                                                                                                                         |

归档[评估报告](stories/release/MOMO-US-201-evaluation.md)和[发布决定](stories/release/MOMO-US-203-release-decision.md)后，按[准入清单](verification-report.md#真实用户准入)核对真实用户范围。失败报告可归档，缺少必要证据时保持关闭。

故事文件中的 YAML `status` 是唯一的故事状态来源。史诗通过 `epic` 关联故事。每条验收标准（AC）的结果和证据写在故事正文。修改后在仓库根目录运行以下命令，将源文件与生成的视图一同提交。

```bash
pnpm audit:requirements:update
pnpm audit:requirements
```

检查会验证结构、依赖、证据格式、需求文档中的本地 Markdown 链接和生成结果。`signoff` 列出的安全与隐私验收缺少具名签字时不能标 ✅，见[需求约定](CONVENTIONS.md#状态与证据)。签字人用 `pnpm audit:signoff` 取要看的验收项和空白签字单，见[按控制域签字](CONVENTIONS.md#按控制域签字)。真实服务、跨天场景与删除效果需要按 AC 单独验证。
