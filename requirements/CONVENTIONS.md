# 需求约定

## 编号与归属

| 目录                    | 编号段              | 覆盖范围                   |
| ----------------------- | ------------------- | -------------------------- |
| `stories/conversation/` | EMBER-US-001 至 099 | 会话、审核、人格与情绪     |
| `stories/memory/`       | EMBER-US-101 至 199 | 记忆、授权、删除与后台事件 |
| `stories/release/`      | EMBER-US-201 至 299 | 回放、费用与发布           |
| `stories/beta/`         | EMBER-US-301 至 399 | 主动问候与语音             |

1. 复制[故事模板](stories/story.template.md)到 `stories/<domain>/EMBER-US-NNN-<slug>.md`。选未使用的三位编号，英文短名用小写连字符。多个应用协作交付同一能力时，共用同一条故事。
2. 填写用户收益、范围边界、验收表和依据。`priority` 使用 `Critical`、`High`、`Medium` 或 `Low`。`created` 和 `updated` 用 `YYYY-MM-DD`。`dependsOn` 只列完成本故事必须先验收的故事，普通关联用正文链接。
3. 新的交付目标可以用[史诗模板](epics/epic.template.md)创建 `epics/EMBER-EPIC-NNN.md`。史诗按目标分组，故事归属由 `epic` 指定，清单自动生成。
4. 大故事在同一文件内按交付阶段说明 AC 范围，保留一张连续编号的表。范围转移要在两条故事中写明关联和原因，未验收项保持未通过。计划与运行记录可放 `plans/`，评审问题放 `reviews/`。

## 状态与证据

| 故事状态      | 含义                                                              |
| ------------- | ----------------------------------------------------------------- |
| `Backlog`     | 已登记，尚未开始                                                  |
| `In Progress` | 正在实现                                                          |
| `In Review`   | 实现已完成，仍有验收项或前置故事待确认                            |
| `Blocked`     | 暂时无法继续，用 `blockedBy` 写明原因和解锁条件，恢复时删除该字段 |
| `Done`        | 每条 AC 已通过并有相应证据，前置故事全部为 Done                   |

- AC 从 1 连续编号，分别记录前置条件、操作、可观察的预期结果、状态和证据。⬜ 表示未验收，⚠️ 表示待复核，✅ 表示通过。
- ✅ 的证据栏写 Markdown 链接或行内命令，例如 `pnpm nx test @aiao/ember-requirements`。需要外部服务的 AC 应链接到相同环境的脱敏报告。工具只检查格式，评审人复核证据是否覆盖实际场景。
- 故事正文写当前结论。证据中保留构建、环境和复验步骤，不粘贴用户原话、模型草稿、令牌或密钥。发现问题后可按[评审模板](reviews/review.template.md)记录复现和回归结果。

## 提交与检查

修改故事时同步 `updated`，运行 `pnpm audit:requirements:update` 后检查两份视图的差异，再运行 `pnpm test-all`。提交或 PR 用 `Refs: EMBER-US-001` 关联需求。故事编号与 GitHub issue 编号分开管理。
