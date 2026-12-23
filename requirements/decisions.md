# 决策记录

## D-01 交付与数据边界

[技术计划](../README.md#2-总体架构)和[部署规划](plans/deployment.md#首轮部署范围)均要求模型草稿留在服务端。普通回复经过全文审核、事务提交和可见性复查后才能交付。PostgreSQL 保存业务记录，删除和撤销授权对重连、重试、后台写回及语音同样生效。

## D-02 后台调度待验证

首轮让处理器轮询 PostgreSQL outbox，保留定时补扫。需要额外调度时再对比 Trigger.dev 唤醒方式，两者共用[事件领取与写回规则](plans/deployment.md#后台事件与删除)。按[事件故事](stories/memory/MOMO-US-101-outbox.md)验证故障恢复和库内幂等，另评估延迟、费用与数据流向。

## D-03 独立 Beta

问候与语音各有独立开关、授权和验收。两个开关均关闭时应能独立验证和发布文本版。详细行为见[独立 Beta](../README.md#5-独立-beta)。

## D-04 部署环境与供应商

采用[评审后的部署规划](plans/deployment.md)。API 和后台处理器独立运行，复用同一业务数据库。Supabase 和 Cloudflare 按实际启用的服务分别评估，地区、容量和副本数由[部署演练](stories/release/MOMO-US-204-deployment.md)确定。[外部数据流验证](stories/release/MOMO-US-205-data-routing.md)覆盖正常请求、故障切换和日志导出。

## D-05 文本 MVP 技术栈与消息交付

2026-12-16 确定[技术栈](plans/tech-stack.md)。React 客户端与 Hono API 共享类型，2026-12-17 起改由契约包实现（[D-12](#d-12-分层与接口契约)）。SSE 只通知状态，浏览器通过 HTTP 按游标读取已提交的回复。首次交付与[断线恢复](stories/conversation/MOMO-US-001-turn-recovery.md)共用同一条读取路径，每次都复查当前权限和删除状态。

## D-06 数据库访问与迁移

API 和 Worker 统一使用 Drizzle ORM 与 `pg` 访问 PostgreSQL。两者共享表定义，分开授予运行权限。需要行锁和租约校验的操作在同一 Drizzle 事务内执行参数化 SQL。Drizzle Kit 生成的迁移纳入版本管理，发布时由独立任务执行。详见[数据库访问与迁移](plans/tech-stack.md#数据库访问与迁移)。

2026-12-17 补充：实际读写以 `tx.execute` 加参数化 `sql` 模板为主，查询构建器只用于少数简单写入。`select *` 和 `returning *` 的行类型由表定义推导（`Row<T>`），不再手写。

## D-07 人格情绪与长期记忆

2026-12-17 先交付可以人工试聊的单角色文本体验。参考 [Letta Code 的人格、分层记忆和轮后整理](plans/2026-12-17-companion.md#借鉴-letta-code-的部分)，允许开发环境[切换本机与 OpenAI 模型](stories/conversation/MOMO-US-008-model-switch.md)，沿用 PostgreSQL 的授权、版本、来源和删除机制。默认角色行为、用户选择的风格、当轮回应方式和已确认事实分开处理。新增经历先做可确认、可拒绝的候选。

[试聊基线](plans/2026-12-17-tryout.md#本机基线)已发现时间选择和情绪转折问题。首周在[评估应用](../apps/eval)接入本地 Letta SDK，仅使用虚构资料。按[同题对照](stories/release/MOMO-US-208-letta-evaluation.md)决定是否将持久身份与受限反思分别接入聊天。偏好须用户确认，真实数据启用前核验[副本清理](stories/memory/MOMO-US-108-projection.md)和数据流。未通过时保留现有路径。模型资料齐全时优先修回复，持续选错时间版本时再评估 Zep。

## D-08 理解层模型准确率优先

2026-12-17 确定：意图识别和人物、画像抽取按准确率选模型，不为开发机上的延迟牺牲准确率，因为正式部署的机器性能会高很多。[评估门槛](plans/2026-12-17-understanding.md#评估与门槛)中的准确率项不变；延迟项只在目标部署硬件上判定，开发机测得的延迟只作参考。在[扩充评估集](plans/2026-12-17-understanding-run.md#扩充评估集)的留出集上，`qwen3:14b` 的意图准确率并不高于 `qwen3:8b`，抽取在种子集上也没有更好。准确率相当时选更简单的方案，意图和抽取都用 `qwen3:8b`。意图模型仍需先通过准确率门槛和[评估故事 209](stories/release/MOMO-US-209-understanding-eval.md) 的数据量要求，才能在聊天中默认开启。

## D-09 Letta 只留在评估应用

2026-12-17 确定：API 不再加载 Letta 副本，删除 `companion_agents`。副本在 API 主机磁盘上保存 MemFS 仓库并按进程串行写入，与无状态、可水平扩展的 API 冲突，也扩大了删除范围。[评估应用](../apps/eval)保留 Letta 试验和[同题对照](stories/release/MOMO-US-208-letta-evaluation.md)。对照通过后如需接入，作为独立服务、独立存储重新评审，副本仍只接收 [108](stories/memory/MOMO-US-108-projection.md) 的授权投影。D-07 中"分别接入聊天"的选项以此为准。

## D-10 统一记忆条目

2026-12-17 确定：事实、记忆候选、已确认安排和交流习惯合并为一张 `memory_items` 表，以 `kind` 区分，共用来源轮次、授权版本、有效区间、状态和删除路径。删除、关闭记忆、撤回会话、导出、投影、恢复重放和删除核验都只查这一张表，新增记忆类型不再新增删除分支。合并时一并补上恢复重放的两处遗漏：撤回会话和按键删除此前都没有清除候选与安排。Worker 的权限由行级策略细分：只能读取、确认或屏蔽事实，以及插入待确认的非事实条目。[理解层](plans/2026-12-17-understanding.md#数据模型)的人物和画像作为新的 `kind` 落库，不另建人物表。

## D-11 迁移基线

2026-12-17 确定：首次部署前把迁移 0000–0026 合并为 `0000_baseline.sql`。前半部分由 drizzle-kit 按当前表定义生成，后半部分是手写的授权、安全定义函数、触发器、`recovery` 与 `safety_ops` schema 和种子行，均取各对象的最终版本。0012 与 0013 的一次性数据修复只针对旧表里的历史数据，不再保留。用旧迁移链和基线分别建库，`pg_dump --schema-only` 在列顺序归一后逐行一致，种子行一致。基线沿用旧 0026 的时间戳：已迁到 0026 的库跳过基线，更早的本地库须用 `docker compose down -v` 重建。此后只追加新迁移，不修改基线。

## D-12 分层与接口契约

2026-12-17 确定：领域规则、模型适配、数据访问和 HTTP 契约分包。`core` 只放纯函数，`llm` 放 `Provider` 接口与适配器，`database` 放表定义和全部读写，`contract` 放请求 schema 与响应类型。API 用 `satisfies` 核对每个响应，Web 只导入契约类型。未采用 Hono RPC 的 `hc<AppType>`：它要求所有路由在一条链上注册，而聊天路由按配置条件注册、循环注册，并依赖认证中间件的注册顺序。测试改为 TypeScript，`typecheck` 检查测试对被测代码的调用。

## D-13 调度、配置与观测

2026-12-17 确定：轮次调度改为每次查询一次 `ready_turn_users`，只返回有可领取轮次的账号标识，不再每秒逐个账号加锁轮询，重启后不必等用户重新登录。在途调用的复查只在确认轮次失效或准入撤销时中止，数据库瞬时错误不再占住租约。API 的全部环境变量由 `config.ts` 校验后装配，非法值直接拒绝启动。每轮记录分阶段耗时（`turns.timings`，不含内容），`latency_health` 汇总 P50 与 P95，超过发布目标时告警。日志统一为结构化 JSON，只含标识、计数、耗时和错误码。

## D-14 安全分流拆成机制与运营就绪

2026-12-21 确定：[002](stories/conversation/MOMO-US-002-safe-delivery.md) 只保留分流、降级和交付的六项机制验收。留出集验收、逐例人工复核、具名值班和故障参数五项移到 [011](stories/conversation/MOMO-US-011-safety-readiness.md)。拆分前有 22 条故事直接或间接依赖 002，功能故事只用到分流机制，却要一起等安全负责人的人工项。拆分后功能故事依赖 002，[准入 206](stories/release/MOMO-US-206-trial-admission.md)、[问候 301](stories/beta/MOMO-US-301-greeting.md) 和[朗读 302](stories/beta/MOMO-US-302-speech.md) 另外依赖 011，`pnpm test-scripts` 检查这组依赖。五项的结果和证据原样移入，未通过的仍未通过，真实用户的门槛没有降低。

随之结项的有 002、003、102、103、104、105、106、109。它们的证据大多来自合成数据和本机模型。Done 只表示验收项有证据，不表示可以向真实用户开放，开放范围仍按[准入清单](verification-report.md#真实用户准入)核对。同日按 [D-15](#d-15-安全与隐私验收须具名签字) 重新打开，等具名签字。

## D-15 安全与隐私验收须具名签字

2026-12-21 确定：按[需求评审 R16](plans/2026-12-17-requirements-review.md#r16-自证闭环)，安全与隐私相关的 AC 写进故事的 `signoff`，证据栏要有「签字：姓名，YYYY-MM-DD」才能标 ✅。自动化流程完成的检查写成「工程预审：」开头并标 ⚠️。范围和格式见[需求约定](CONVENTIONS.md#状态与证据)，`pnpm audit:requirements` 检查。

此前的 ✅ 全部出自同一个自动化流程，没有一项有具名人员签字。逐条核对 46 条故事的 293 项 AC，194 项属于这个范围，其中 127 项原为 ✅，改为 ⚠️，原证据保留在「工程预审：」之后，结果和证据都没有变。另外 67 项本来就未通过。原有 13 条 Done 故事全部改为 In Review：其中 12 条含这类验收，[003](stories/conversation/MOMO-US-003-emotion.md) 没有，但前置 001、002 回到 In Review，它也随之回到 In Review。

这一步不降低也不提高门槛，只把「有工程证据」和「有人签字」分开记。签字人按[负责人表](owners.md)由安全、隐私和数据负责人指定，不宜由写这段代码的人兼任。签字的做法见[需求约定](CONVENTIONS.md#状态与证据)，覆盖不了就保持 ⚠️ 并写明缺什么。

## D-16 下一版先做服务器调试版

2026-12-22 负责人确定：下一版把 Momo 部署到自己的服务器。先用虚构账号调试，再邀请成年人，公开注册另行决定。阶段和任务见[服务器调试版计划](plans/2026-12-22-server-version.md)。

每个模型放在哪里，见 [D-19](#d-19-聊天回复走外部模型安全检查和声音留在自己的服务器)。[D-04](#d-04-部署环境与供应商) 里的 Supabase 和 Cloudflare 候选本版不采用，[部署规划](plans/deployment.md)中关于事件、删除和迁移的规则仍然有效。

管理后台放在同一个仓库的新项目里，有自己的进程、网址和数据库角色。没有另建仓库，因为后台和主项目共用数据库结构，而数据库改动只有一条迁移链，分开后两边要同步改。

## D-17 朗读改用 MiniMax，地址由运营者配置

2026-12-22 负责人确定：朗读调用 MiniMax。用国内站还是国际站，由运营者填接口地址决定，没有默认值，缺任何一项设置就不开朗读。本机朗读保留给开发机。

一条回复只合成一次，先用整段返回的音频，因为它符合现有接口，也最省请求次数。用户的同意记着接收地址，换地址后要重新同意。具体行为见[故事 406](stories/server/MOMO-US-406-minimax-speech.md)。

## D-18 调试阶段后台可以看聊天和重置口令

2026-12-22 负责人确定：调试阶段，管理员可以查看聊天原文、记忆和处理过程，也可以重置用户口令。产品上线前再收紧。

为了以后收得回来，现在就按三条做：

- 两项共用数据库里的一个调试开关。默认关闭，只能用服务器命令打开。
- 每次查看先留下记录，再显示内容。每次重置也留记录。
- 注册时告诉用户工作人员可以看聊天和重置口令，记下同意的版本。没同意过的账号不能查看。

上线前按[故事 508](stories/admin/MOMO-US-508-launch-tightening.md) 关掉开关，口令改由用户用自己保管的[恢复码 509](stories/admin/MOMO-US-509-recovery-code.md) 找回。[014](stories/conversation/MOMO-US-014-account-lifecycle.md) 里「只有我能看」和页面上「没有人工值守」的说法，随 [502](stories/admin/MOMO-US-502-accounts.md) 和 [503](stories/admin/MOMO-US-503-chat-view.md) 一起改。

## D-19 聊天回复走外部模型，安全检查和声音留在自己的服务器

2026-12-22 负责人确定：生成回复用阿里云百炼的 `qwen-plus-character`，朗读用 MiniMax。输入检查、回复审核、语音识别和声纹放在自己的服务器上。

这样分的原因有三个。外部接口会拦截敏感内容，用户说想不开时可能正好被拒绝，所以安全检查不能依赖它。原始录音和声纹最敏感，不交给别人。生成回复是最吃模型能力的一步，外部的大模型不用租显卡也能用上。

**2026-12-23 调整。** 调试阶段起就使用邀请内测的[服务器配置](../deploy/server/env.example)。输入检查和回复审核共用自托管千问 8B，意图识别也连到这台千问，按 [209](stories/release/MOMO-US-209-understanding-eval.md) 核对指纹，未通过时用规则。语音识别只走自托管 Qwen3-ASR。原先调试时用外部检查和转写的方案取消。人物和习惯提取在调试期继续用规则。

调试仍只用虚构账号。模型分工见 [408](stories/server/MOMO-US-408-model-routing.md)，自托管服务的部署与实测见 [403](stories/server/MOMO-US-403-gpu-model.md) 和 [410](stories/server/MOMO-US-410-self-hosted-asr.md)。邀请注册的总开关仍按 [404](stories/server/MOMO-US-404-invited-signup.md) 核对。`qwen-plus-character` 的回复质量和身份边界须按 [409](stories/server/MOMO-US-409-external-eval.md) 比过，再用于真人。
