# Momo 文本 MVP 技术栈

2026-12-17 · [产品计划](../../README.md) · [部署规划](deployment.md) · [决策记录](../decisions.md)

Web、会话 API、后台任务和评估程序统一用 TypeScript。下表记录首版开发选型。[开发环境](../../scripts/README.md#本地联调)已支持合成数据验证，具体版本由项目清单和 `pnpm-lock.yaml` 锁定。

## 已选技术

| 层次           | 技术                                                                                                                         | 在 Momo 中的职责                                                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工程           | Node.js 26、pnpm workspace、Nx、TypeScript、ESLint、Prettier                                                                 | 统一构建、类型检查、测试和依赖管理，版本见[根项目清单](../../package.json)                                                                                                                                                    |
| Web            | [React](https://react.dev/) 19+、Vite、React Router                                                                          | 构建静态部署的单页应用，提供聊天、记忆管理和设置页面                                                                                                                                                                          |
| 样式与交互     | Tailwind CSS、[daisyUI](https://daisyui.com/docs/install/vite/)、lucide-react                                                | Tailwind CSS 负责布局，daisyUI 负责组件样式与主题。聊天滚动、行内编辑和键盘交互目前自行实现，未引入 UI SDK                                                                                                                    |
| 前端状态       | React 本地状态与 Context、TanStack Query                                                                                     | 输入草稿和主题留在界面层。查询会话、记忆和设置时按账号隔离内存缓存                                                                                                                                                            |
| 会话 API       | [Hono](https://hono.dev/)、`@hono/node-server`、Zod、`@meetmomo/momo-contract`                                               | 契约包共享请求 schema 与响应类型，API 以 `satisfies` 核对每个响应，Web 只导入类型。服务端校验输入、身份与资源归属。[Hono RPC](https://hono.dev/docs/guides/rpc) 只用于健康探针（[D-12](../decisions.md#d-12-分层与接口契约)） |
| 通信           | HTTP、[SSE](https://hono.dev/docs/helpers/streaming)                                                                         | HTTP 负责读写及按游标恢复。SSE 只通知处理状态和结果就绪                                                                                                                                                                       |
| 数据           | PostgreSQL、[Drizzle ORM](https://orm.drizzle.team/docs/get-started-postgresql)、Drizzle Kit、`pg`（node-postgres）          | Drizzle ORM 负责表定义和事务，读写以参数化 SQL 为主，行类型由表定义推导（`Row<T>`）。Drizzle Kit 管理迁移，`pg` 提供驱动和连接池                                                                                              |
| 后台任务       | Node.js Worker、PostgreSQL 事务 outbox                                                                                       | 独立进程轮询、领取和重试记忆提取、删除清理与导出任务                                                                                                                                                                          |
| AI 与角色      | `@meetmomo/momo-core`（纯规则）、`@meetmomo/momo-llm`（Provider 与 Ollama、OpenAI 兼容、合成接收器适配），Zod 校验结构化结果 | 服务端分别调用生成与审核接口。模型只提出候选事实，记忆服务核对来源、授权和版本后写入                                                                                                                                          |
| 测试与评估     | TypeScript 测试：Vitest、`node:test`（Node 类型剥离）、Playwright；真实 PostgreSQL 容器、自研评估程序                        | 验证时间衰减、浏览器重连、账号隔离、并发事务和跨天记忆。`typecheck` 同时检查测试对被测代码的调用                                                                                                                              |
| 可观测性       | 结构化日志 `@meetmomo/momo-probe/log`、`turns.timings`、`latency_health`、`queue_health`                                     | 日志只含标识、计数、耗时和错误码。每轮记录分阶段耗时，监控按 P95 告警                                                                                                                                                         |
| 部署与持续集成 | Docker、Docker Compose、GitHub Actions                                                                                       | 本地用模拟服务和合成数据联调，API 与 Worker 独立运行，数据库迁移单独执行                                                                                                                                                      |

## 应用与数据边界

工作区包括 `apps/web`、`apps/api`、`apps/worker` 和 `apps/eval`，共享代码按职责分包（[D-12](../decisions.md#d-12-分层与接口契约)）：

| 包                                     | 内容                                                                      | 依赖                  |
| -------------------------------------- | ------------------------------------------------------------------------- | --------------------- |
| `packages/contract`                    | HTTP 契约：事实键等词汇、请求 schema、响应类型                            | 仅 zod                |
| `packages/core`                        | 纯领域规则：事实与更正、偏好、安排与习惯、意图、安全路由、VAD、文案、语言 | contract、admission   |
| `packages/llm`                         | Provider 接口与模型适配器、提示词整形、本机意图分类器                     | core、contract、probe |
| `packages/database`                    | 表定义、迁移、连接与全部读写                                              | core、contract、probe |
| `packages/admission`、`packages/probe` | 准入核验；健康探针与结构化日志                                            | —                     |

API 由 `config.ts` 解析全部环境变量，`compose.ts` 按配置装配合成与本机两种入口。Web 只导入契约类型和客户端代码，数据库驱动、模型适配器和供应商密钥留在服务端。

### 一轮聊天如何交付

1. Web 用 HTTP POST 发送消息和 `client_message_id`。重试复用同一编号。API 从登录态取得用户身份，验证会话归属后登记或查找原轮次。
2. API 在事务外完成生成和全文审核，再用同一笔 Drizzle 事务提交回复、关系状态和适用的 outbox 事件。提交成功后才通知结果就绪。SSE 不传对话正文、模型草稿或 token。
3. Web 收到通知或重新连接后，用 HTTP GET 从上次已读取的游标拉取结果。API 复查归属与可见性，只返回仍可见的已提交回复。Web 按 `reply_id` 去重。通知丢失时也能按游标补读，无需重新生成。
4. 退出登录、换号、撤权或删除时，取消受影响的请求和订阅，清除对应缓存并丢弃迟到结果。聊天和记忆正文不写入浏览器持久化缓存。按[会话恢复](../stories/conversation/MOMO-US-001-turn-recovery.md)和[删除验证表](../../docs/data-lifecycle.md#3-删除验证表)复验。

### 数据库访问与迁移

`packages/database` 集中维护 Drizzle 的 TypeScript 表定义、约束、索引和迁移文件。API 与 Worker 使用 `drizzle-orm/node-postgres`，按各自的数据库角色创建 `pg.Pool`。

- **用户隔离**　API 在每次[事务](https://orm.drizzle.team/docs/transactions)内设置仅本次有效的可信用户身份。身份设置和受行级安全策略（RLS）保护的查询共用同一 `tx`。用同一连接池轮换两个账号和无身份请求，验证身份不会残留。
- **并发控制**　读写以参数化 `sql` 模板为主，`select *` 与 `returning *` 的行类型由表定义推导（`Row<T>`，时间戳为文本）。领取 outbox 事件时通过 `tx.execute` 和[参数化 `sql` 模板](https://orm.drizzle.team/docs/sql)执行 `FOR UPDATE SKIP LOCKED`。领取后先提交，再调用外部服务。写回时另开短事务，按[事件完成条件](deployment.md#后台事件与删除)校验租约和版本。
- **结构变更**　修改表定义后用 [`drizzle-kit generate`](https://orm.drizzle.team/docs/drizzle-kit-generate) 生成迁移，按需补充自定义 SQL。评审并提交 SQL、迁移元数据和表定义。在空库和上一个发布版本上验证迁移，再由独立任务执行 [`drizzle-kit migrate`](https://orm.drizzle.team/docs/drizzle-kit-migrate)。发布顺序见[部署与验收](deployment.md#部署与验收)。

## 本机聊天与记忆

`/local` 用[选中的模型](../stories/conversation/MOMO-US-008-model-switch.md)生成并审核，可选本机 `qwen3:8b` 或配置的 OpenAI 兼容模型，`/chat` 连接模拟服务。账号档案、关系状态与授权事实由 PostgreSQL 管理。[会话方案](2026-12-17-companion.md)对照 Letta Code 的人格预设、记忆分层与轮后整理，先复用 TypeScript 会话服务和后台任务。[本地 Letta SDK](2026-12-17-letta-continuity.md)先在评估应用内验证，不接收已有账号资料。Zep 仍按时间题结果决定是否对照。只有候选路由已核验后，才能接收对应授权范围的数据。

## 需要单独验证的接入项

- **模型适配器**　`packages/llm` 自研适配器，未采用 Vercel AI SDK。适配器不自动重试，不发送正文遥测。通过模拟超时和失败，核对每次付费尝试均先[登记费用并预留预算](../stories/release/MOMO-US-202-budget.md)。新增供应商时实现 `Provider` 并声明自己的租约与超时（`timing`）。
- **供应商**　生成、审核、身份、托管数据库、静态站点、网关和私有对象存储分别选定。Supabase 和 Cloudflare 的候选服务及采用条件见[部署规划](deployment.md#身份数据流与地区)。未通过[外部数据流验证](../stories/release/MOMO-US-205-data-routing.md)的路径只使用合成数据。
- **可选能力**　首版由 Worker 直接轮询 PostgreSQL，额外调度按[调度决策](../decisions.md#d-02-后台调度待验证)评估。主动问候与情感语音默认关闭，按[独立 Beta](../epics/MOMO-EPIC-004.md)分别验收。
