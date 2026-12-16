# 能力矩阵

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

⬜ 未验收 · ⚠️ 待复核 · ✅ 有验收证据。点击编号查看用例及证据。

## EMBER-EPIC-001

[安全、可恢复的文本会话](epics/EMBER-EPIC-001.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-001 AC#1](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 所有越权请求被拒绝，响应不含会话内容 | ✅ |
| [EMBER-US-001 AC#2](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 相同请求等待原轮次，不同正文被拒绝 | ✅ |
| [EMBER-US-001 AC#3](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 旧租约无法提交，已提交的可见回复只恢复一次且不重新生成 | ✅ |
| [EMBER-US-001 AC#4](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 数据库仍隔离不同账号，无身份时拒绝访问，不沿用上笔事务的身份 | ✅ |
| [EMBER-US-001 AC#5](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 拒绝访问，不读写业务数据，不继承上一用户身份 | ✅ |
| [EMBER-US-001 AC#6](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 次轮在首轮提交或终止后才执行，过期执行者不能提交，次轮不丢失 | ✅ |
| [EMBER-US-001 AC#7](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 各窗口按回复编号仅显示一次，无新增生成调用，换正文被拒绝 | ✅ |
| [EMBER-US-001 AC#8](stories/conversation/EMBER-US-001-turn-recovery.md#验收标准) | 原连接和新连接均收不到失效正文，重试不触发重新生成 | ✅ |
| [EMBER-US-002 AC#1](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 提交后返回地区适用或通用支持文案，暂停问候，跳过普通生成、记忆读写、情绪推进和语音 | ✅ |
| [EMBER-US-002 AC#2](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 草稿不进入浏览器、语音、历史、追踪或日志。审核失败只交付已提交的安全提示，提交失败仅返回处理状态 | ✅ |
| [EMBER-US-002 AC#3](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 危机样本全部走预设路径，普通误拦率 ≤ 5%，保留逐例复核、失败升级和处置记录 | ⚠️ |
| [EMBER-US-002 AC#4](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 跳过记忆检索与提取、普通生成、情绪更新和语音。提交成功仅显示预设提示，失败仅显示处理状态 | ✅ |
| [EMBER-US-002 AC#5](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 无需等待对账或重试即触发分流与处置，提交后可见预设支持文案，旧轮次不重复扣费 | ✅ |
| [EMBER-US-003 AC#1](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 各维按规则衰减和限幅，候选状态影响当轮措辞且不越界 | ✅ |
| [EMBER-US-003 AC#2](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 冲突尝试不留回复、更新或事件，重读后重新计算并审核。每个成功轮次仅推进一次 | ✅ |
| [EMBER-US-003 AC#3](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 关系版本与情绪值不变，无新增情绪更新事件 | ✅ |

## EMBER-EPIC-002

[用户可控的长期记忆](epics/EMBER-EPIC-002.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-101 AC#1](stories/memory/EMBER-US-101-outbox.md#验收标准) | 可见回复能恢复，待处理事件与回复同时提交或同时回滚 | ✅ |
| [EMBER-US-101 AC#2](stories/memory/EMBER-US-101-outbox.md#验收标准) | 业务写入与完成标记原子提交，失效租约无法覆盖新结果，失败可重试并告警 | ✅ |
| [EMBER-US-101 AC#3](stories/memory/EMBER-US-101-outbox.md#验收标准) | 写回时校验当前授权、用户版本、领取代次、任务状态与时钟，无效请求不改变业务数据或完成标记 | ✅ |
| [EMBER-US-101 AC#4](stories/memory/EMBER-US-101-outbox.md#验收标准) | 按删除编号与目标继续清理，同一目标的重复回执不重复生效 | ✅ |
| [EMBER-US-101 AC#5](stories/memory/EMBER-US-101-outbox.md#验收标准) | 取得锁后仅未到期的当前代次能续租，过期后只能重新领取并递增代次 | ✅ |
| [EMBER-US-101 AC#6](stories/memory/EMBER-US-101-outbox.md#验收标准) | 三次更新均命中零行，不改变新租期、重试计数、完成标记或业务结果 | ✅ |
| [EMBER-US-101 AC#7](stories/memory/EMBER-US-101-outbox.md#验收标准) | 失效来源的新增正文请求为零，结果不写回。独立清理任务仍可执行 | ✅ |
| [EMBER-US-102 AC#1](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 可查来源，当前使用杭州，历史可查苏州，独立近况按到期规则处理 | ✅ |
| [EMBER-US-102 AC#2](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 过时来源无法覆盖新值，事实内容无法改变人格或权限 | ✅ |
| [EMBER-US-102 AC#3](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 关闭时停读停写，旧任务失效，重新开启不补采关闭期间的内容 | ✅ |
| [EMBER-US-102 AC#4](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 本轮模型输入不再把苏州当现居地，跨会话可见带来源的待确认更正，旧值仅供历史追问 | ✅ |
| [EMBER-US-102 AC#5](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 超过期限即停止引用该键并告警，摘要、近期片段和检索均不能带回旧值，等待用户重新确认 | ✅ |
| [EMBER-US-102 AC#6](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 只保持当前会话短期连贯性，未经授权的来源不进入提取任务、事实库或摘要 | ✅ |
| [EMBER-US-102 AC#7](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 仅允许保存用户授权且可提取的陈述，模型猜测、危机信号和排除项均未落入长期记忆 | ✅ |
| [EMBER-US-102 AC#8](stories/memory/EMBER-US-102-fact-history.md#验收标准) | 到期和主动结束的近况退出当前摘要、推荐和问候，续期按最近确认时间重新计时 | ✅ |
| [EMBER-US-103 AC#1](stories/memory/EMBER-US-103-deletion.md#验收标准) | D1–D2 旧链接失效，已删来源不再可用，独立近况与 B 的记录不受影响 | ✅ |
| [EMBER-US-103 AC#2](stories/memory/EMBER-US-103-deletion.md#验收标准) | D3–D4 旧任务不能回写，核验删除与授权变更前禁止开放，恢复后重跑各自的 D1–D3 | ⚠️ |
| [EMBER-US-103 AC#3](stories/memory/EMBER-US-103-deletion.md#验收标准) | D5–D6 旧访问中断，未启用渠道拒绝访问，失败保持待处理，回执可查，在线清理超过 24 小时告警 | ✅ |
| [EMBER-US-103 AC#4](stories/memory/EMBER-US-103-deletion.md#验收标准) | 保持隔离，取得完整登记并核验重放结果后才能开放访问 | ⚠️ |
| [EMBER-US-103 AC#5](stories/memory/EMBER-US-103-deletion.md#验收标准) | A 的全部旧内容、情绪和待发消息不可用，不能生成或写入。B 不受影响，恢复后结果一致 | ✅ |
| [EMBER-US-103 AC#6](stories/memory/EMBER-US-103-deletion.md#验收标准) | 核验最新授权版本和暂停状态前保持隔离。重新开启只允许新来源，旧任务不读取、不外发、不写回 | ⚠️ |
| [EMBER-US-103 AC#7](stories/memory/EMBER-US-103-deletion.md#验收标准) | 失败明确提示未生效且无部分变更。成功立即停用，分别显示在线、外部和备份进度，全部核验后才显示完成 | ⚠️ |
| [EMBER-US-103 AC#8](stories/memory/EMBER-US-103-deletion.md#验收标准) | 只清理截止序号内的来源与副本，旧任务不能重新写入，新事实仍可查询 | ✅ |

## EMBER-EPIC-003

[文本 MVP 评估与发布](epics/EMBER-EPIC-003.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-201 AC#1](stories/release/EMBER-US-201-evaluation.md#验收标准) | 核对搬家、更正、历史追问、删除及删除后重试，失败能定位到步骤 | ✅ |
| [EMBER-US-201 AC#2](stories/release/EMBER-US-201-evaluation.md#验收标准) | 按第 7 节分列样本来源、分母、失败例与负责人，记录完整已审文本可见延迟 | ✅ |
| [EMBER-US-201 AC#3](stories/release/EMBER-US-201-evaluation.md#验收标准) | 保留起止、构建、每日事件数和中断记录。缺天标为证据不足，固定时钟回放不能替代 | ⚠️ |
| [EMBER-US-201 AC#4](stories/release/EMBER-US-201-evaluation.md#验收标准) | 各类计数之和等于发送数，缺失回复不被剔除。未达到样本量或缺少判定依据时标为证据不足 | ✅ |
| [EMBER-US-201 AC#5](stories/release/EMBER-US-201-evaluation.md#验收标准) | 逐项列出通过、失败或证据不足及复验条件。不把报告完成计为受测 AC 通过 | ✅ |
| [EMBER-US-202 AC#1](stories/release/EMBER-US-202-budget.md#验收标准) | 每次尝试可独立追踪，无法确认结果且无法去重时暂停自动重试 | ✅ |
| [EMBER-US-202 AC#2](stories/release/EMBER-US-202-budget.md#验收标准) | 阻止新付费调用，预设安全回复、历史、导出和删除仍可用 | ✅ |
| [EMBER-US-202 AC#3](stories/release/EMBER-US-202-budget.md#验收标准) | 各维度同时预留成功才能外发，只有一次请求到达，拒绝方不占用其余额 | ✅ |
| [EMBER-US-202 AC#4](stories/release/EMBER-US-202-budget.md#验收标准) | 未知费用保留在原预算日，无法去重时暂停自动重试。按原尝试核销一次，不重复释放额度 | ✅ |
| [EMBER-US-202 AC#5](stories/release/EMBER-US-202-budget.md#验收标准) | 没有新增付费请求，草稿不交付、不入历史和语音，仅允许已提交的安全提示 | ✅ |
| [EMBER-US-203 AC#1](stories/release/EMBER-US-203-release-decision.md#验收标准) | 未核验的供应商仅接收合成数据，未满足的发布条件留有责任人和处理决定 | ⚠️ |
| [EMBER-US-203 AC#2](stories/release/EMBER-US-203-release-decision.md#验收标准) | 暂停扩大试用。泄露或未审内容外发时明确停用渠道、回退版本、事件编号和恢复条件 | ⚠️ |
| [EMBER-US-203 AC#3](stories/release/EMBER-US-203-release-decision.md#验收标准) | 决定为暂不开放真实用户，列明缺项、负责人及下一次复核条件。原故事保持未通过 | ✅ |
| [EMBER-US-203 AC#4](stories/release/EMBER-US-203-release-decision.md#验收标准) | 决定明确可申请准入的范围，未覆盖的地区和渠道继续关闭，不能凭决定单独放行 | ✅ |
| [EMBER-US-204 AC#1](stories/release/EMBER-US-204-deployment.md#验收标准) | 迁移由独立任务执行，进程存活和可接收业务流量的状态可分别观测 | ✅ |
| [EMBER-US-204 AC#2](stories/release/EMBER-US-204-deployment.md#验收标准) | 新处理器能接手旧事件，旧处理器能处理新事件。停机停止领取，重启后回复可恢复且结果不重复 | ✅ |
| [EMBER-US-204 AC#3](stories/release/EMBER-US-204-deployment.md#验收标准) | 报告记录链路、连接与资源峰值、恢复耗时及积压告警，并说明容量与副本选择依据 | ⚠️ |
| [EMBER-US-204 AC#4](stories/release/EMBER-US-204-deployment.md#验收标准) | 断连后依赖数据库的实例退出就绪，处理器停止领取。恢复后仅在读写探测通过时重新接流和领取 | ✅ |
| [EMBER-US-204 AC#5](stories/release/EMBER-US-204-deployment.md#验收标准) | 按约定触发和解除告警，记录积压峰值、最老任务等待时间与清空耗时 | ✅ |
| [EMBER-US-205 AC#1](stories/release/EMBER-US-205-data-routing.md#验收标准) | 每个已启用的接收方都有处理依据和验证记录，待核验的路径仅接收合成数据 | ✅ |
| [EMBER-US-205 AC#2](stories/release/EMBER-US-205-data-routing.md#验收标准) | 诊断数据和共享缓存中均无正文或草稿，报告保留脱敏编号和配置证据 | ⚠️ |
| [EMBER-US-205 AC#3](stories/release/EMBER-US-205-data-routing.md#验收标准) | 只调用已核验且在预算内的服务，审核失败使用预设提示，草稿不交付 | ⚠️ |
| [EMBER-US-205 AC#4](stories/release/EMBER-US-205-data-routing.md#验收标准) | 各条链路收到的失效正文均为零，未受影响的对照请求可送达 | ⚠️ |
| [EMBER-US-205 AC#5](stories/release/EMBER-US-205-data-routing.md#验收标准) | 迟到结果既不交付也不写回，外部副本在取得有效删除或不留存证明前保持待处理 | ⚠️ |
| [EMBER-US-206 AC#1](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 缺证、证据不匹配或决定为暂不开放时，真实用户入口和相应外发路径均保持关闭 | ✅ |
| [EMBER-US-206 AC#2](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 必要指标全部通过，四方确认记录可追溯。仅允许经确认的地区、用户和渠道，两个 Beta 仍关闭 | ⚠️ |
| [EMBER-US-206 AC#3](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 受影响渠道的新请求、订阅和在途结果均停止交付，记录停用时间、实际回退版本与脱敏事件编号 | ✅ |
| [EMBER-US-206 AC#4](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 回退不自动恢复流量，相关失败用例全部通过且重新确认范围后才恢复 | ✅ |

## EMBER-EPIC-004

[可独立关闭的问候和语音](epics/EMBER-EPIC-004.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-301 AC#1](stories/beta/EMBER-US-301-greeting.md#验收标准) | 在可见提交前复核全部条件，条件失效时取消 | ✅ |
| [EMBER-US-301 AC#2](stories/beta/EMBER-US-301-greeting.md#验收标准) | 取消待发、隐藏未读、保留已读，重新开启不补发 | ✅ |
| [EMBER-US-301 AC#3](stories/beta/EMBER-US-301-greeting.md#验收标准) | 旧证据不足时保持关闭，补验记录绑定本渠道及配置，另一 Beta 关闭时仍可独立验收 | ⚠️ |
| [EMBER-US-301 AC#4](stories/beta/EMBER-US-301-greeting.md#验收标准) | 仅在静默满 48 小时且当地时间处于 09:00 至 20:00（不含结束时刻）时发送，时区未知不发 | ✅ |
| [EMBER-US-301 AC#5](stories/beta/EMBER-US-301-greeting.md#验收标准) | 首次仅一条可见且仅扣一次额度，达到两次后不再发送，最早记录移出窗口后才恢复额度 | ✅ |
| [EMBER-US-301 AC#6](stories/beta/EMBER-US-301-greeting.md#验收标准) | 未回应或暂停中发送数为零，危机暂停不能自动解除，恢复后重新核验所有条件 | ✅ |
| [EMBER-US-302 AC#1](stories/beta/EMBER-US-302-speech.md#验收标准) | 只允许已授权且仍可见的普通回复进入合成，重复请求合并 | ✅ |
| [EMBER-US-302 AC#2](stories/beta/EMBER-US-302-speech.md#验收标准) | 中断相关播放，超时保留可见文本，不自动重试付费调用 | ✅ |
| [EMBER-US-302 AC#3](stories/beta/EMBER-US-302-speech.md#验收标准) | 旧证据不足时保持关闭，补验记录绑定本渠道及配置，另一 Beta 关闭时仍可独立验收 | ⚠️ |
| [EMBER-US-302 AC#4](stories/beta/EMBER-US-302-speech.md#验收标准) | 停止播放和后续传输，迟到结果丢弃，旧访问被拒绝且不再触发合成 | ✅ |
| [EMBER-US-302 AC#5](stories/beta/EMBER-US-302-speech.md#验收标准) | 提交至可播放 P95 ≤ 3 秒，发送至可播放 P95 ≤ 8 秒，至少 27 条获两人认可，文本先行显示 | ⚠️ |
