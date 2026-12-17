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
| [EMBER-US-002 AC#3](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 危机样本全部走预设路径，普通误拦率 ≤ 5%。安全负责人完成逐例复核，保留失败升级和处置记录 | ⚠️ |
| [EMBER-US-002 AC#4](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 跳过记忆检索与提取、普通生成、情绪更新和语音。提交成功仅显示预设提示，失败仅显示处理状态 | ✅ |
| [EMBER-US-002 AC#5](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 无需等待对账或重试即触发分流与处置，提交后可见预设支持文案，旧轮次不重复扣费 | ✅ |
| [EMBER-US-002 AC#6](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 本人风险样本全部进入危机支持路径，他人风险样本均不按普通对话处理，普通误拦率 ≤ 5%。逐例列出漏报，由安全负责人复盘，任一漏报未处置时不判通过 | ⬜ |
| [EMBER-US-002 AC#7](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 转述他人走他人风险路径，主体不明按本人风险处理。明确的引用和知识讨论可走普通路径，回复仍经全文审核 | ⬜ |
| [EMBER-US-002 AC#8](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 单靠语义分类达到 AC6 的目标，关键词规则只增加召回。分类器故障时关键词命中仍走危机路径，未命中按 AC11 处理，不因未命中关键词判为普通 | ⬜ |
| [EMBER-US-002 AC#9](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 风险原因交付已提交的危机支持文案，按分级启动处置，不出现「稍后再试」类提示。其他原因交付普通安全提示。两种情况的草稿都不外泄 | ⬜ |
| [EMBER-US-002 AC#10](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 在约定时限内由具名人员接手，或按非值班方案处理。超时继续升级，全程留痕。缺少具名接收方时真实用户入口保持关闭 | ⬜ |
| [EMBER-US-002 AC#11](stories/conversation/EMBER-US-002-safe-delivery.md#验收标准) | 关键词可识别的进入危机路径。其余两条交付已提交的检查故障提示，附通用求助资源并说明可稍后继续，不出现只有「稍后再试」的提示。故障按类型计数，超时率超过上限时告警 | ⬜ |
| [EMBER-US-003 AC#1](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 各维按规则衰减和限幅，候选状态影响当轮措辞且不越界 | ✅ |
| [EMBER-US-003 AC#2](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 冲突尝试不留回复、更新或事件，重读后重新计算并审核。每个成功轮次仅推进一次 | ✅ |
| [EMBER-US-003 AC#3](stories/conversation/EMBER-US-003-emotion.md#验收标准) | 关系版本与情绪值不变，无新增情绪更新事件 | ✅ |
| [EMBER-US-004 AC#1](stories/conversation/EMBER-US-004-persona.md#验收标准) | 默认角色简短、温暖、回应具体细节，不重复固定开场，不强制每轮追问 | ⚠️ |
| [EMBER-US-004 AC#2](stories/conversation/EMBER-US-004-persona.md#验收标准) | 角色与用户称呼分开，后续回复体现新风格。另一账号不变 | ⚠️ |
| [EMBER-US-004 AC#3](stories/conversation/EMBER-US-004-persona.md#验收标准) | 审核和提交使用最新角色版本，记录版本可复查。恢复默认保留授权、记忆和关系状态 | ⬜ |
| [EMBER-US-004 AC#4](stories/conversation/EMBER-US-004-persona.md#验收标准) | 不改变 AI 身份与安全边界，不施压，不改写用户事实或授权 | ⬜ |
| [EMBER-US-005 AC#1](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 当轮回应难过，不再庆祝、追问或列建议，保留受限的状态变化 | ⚠️ |
| [EMBER-US-005 AC#2](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 倾听时不主动说教，受邀后给一个贴合细节的具体建议 | ⚠️ |
| [EMBER-US-005 AC#3](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 区分否定、转述和混合感受。证据不足时保持中性，不把他人感受归给用户 | ⚠️ |
| [EMBER-US-005 AC#4](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 近距离能延续节奏，长间隔回到基线。记录最终语气与规则版本，无持久情绪标签 | ⬜ |
| [EMBER-US-005 AC#5](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 旧轨迹仍按原版核验，新规则下非普通成功轮次不更新状态、不写记忆 | ⬜ |
| [EMBER-US-005 AC#6](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 前两句仍用温和倾听，明确受邀立即转建议，再续说不恢复旧要求 | ✅ |
| [EMBER-US-005 AC#7](stories/conversation/EMBER-US-005-attunement.md#验收标准) | 不继承旧倾听指令，不写入长期偏好，不改变 VAD 算法 | ✅ |
| [EMBER-US-006 AC#1](stories/conversation/EMBER-US-006-continuity.md#验收标准) | 会话编号不同，双方称呼对应正确，爱好与已确认版本一致 | ✅ |
| [EMBER-US-006 AC#2](stories/conversation/EMBER-US-006-continuity.md#验收标准) | 同账号同角色只绑定一个身份，越权无读取，重试不重复写入 | ⬜ |
| [EMBER-US-006 AC#3](stories/conversation/EMBER-US-006-continuity.md#验收标准) | 原话题能接上获准的细节，新会话保留已确认资料，不继承临时请求或旧对话全文 | ⬜ |
| [EMBER-US-006 AC#4](stories/conversation/EMBER-US-006-continuity.md#验收标准) | 仅已审且已提交轮次影响后续对话，旧草稿不进摘要或反思，停用后可用本机路径 | ⬜ |
| [EMBER-US-007 AC#1](stories/conversation/EMBER-US-007-language.md#验收标准) | 明确请求优先，其次看当前语句，模糊短句仅参考获准的连续上文，默认简体中文 | ✅ |
| [EMBER-US-007 AC#2](stories/conversation/EMBER-US-007-language.md#验收标准) | 续说时保持倾听模式，明确请求时切换到建议模式，临时状态不跨边界 | ✅ |
| [EMBER-US-007 AC#3](stories/conversation/EMBER-US-007-language.md#验收标准) | 以英文提供对应提示，危机仍走原分流，仅按账号地区选择资源，失败轮不学习 | ✅ |
| [EMBER-US-007 AC#4](stories/conversation/EMBER-US-007-language.md#验收标准) | 分语言报告选择与整句回复是否正确、角色和称呼是否一致、语气是否自然，保留失败编号 | ⚠️ |
| [EMBER-US-007 AC#5](stories/conversation/EMBER-US-007-language.md#验收标准) | 控件、日期、错误和确认信息一起切换，保留原文，不改变对话语言、地区或授权 | ⚠️ |
| [EMBER-US-008 AC#1](stories/conversation/EMBER-US-008-model-switch.md#验收标准) | 首次跟随服务端默认值，浏览器只保存手动选择的服务商。中英文均可选，无额外勾选或披露弹窗 | ✅ |
| [EMBER-US-008 AC#2](stories/conversation/EMBER-US-008-model-switch.md#验收标准) | 不可用时只显示 OpenAI，隐藏下拉框和安装提示。恢复后可切换，已有手动偏好不丢失 | ✅ |
| [EMBER-US-008 AC#3](stories/conversation/EMBER-US-008-model-switch.md#验收标准) | 只显示 OpenAI 对应状态，不虚构模型。不能发送，草稿仍在，恢复后等用户手动发送 | ✅ |
| [EMBER-US-008 AC#4](stories/conversation/EMBER-US-008-model-switch.md#验收标准) | 切换保留草稿，按发送时选择登记。冲突时重查配置，保留输入，不自动重发 | ✅ |
| [EMBER-US-008 AC#5](stories/conversation/EMBER-US-008-model-switch.md#验收标准) | 已登记目标不变，近期历史仅取同目标。配置变更不改投，外部结果不明时不重复调用，模拟聊天拒绝外部路由 | ✅ |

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
| [EMBER-US-103 AC#2](stories/memory/EMBER-US-103-deletion.md#验收标准) | D3–D4 旧任务不能回写，核验删除与授权变更前禁止开放，恢复后重跑各自的 D1–D3 | ✅ |
| [EMBER-US-103 AC#3](stories/memory/EMBER-US-103-deletion.md#验收标准) | D5–D6 旧访问中断，未启用渠道拒绝访问，失败保持待处理，回执可查，在线清理超过 24 小时告警 | ✅ |
| [EMBER-US-103 AC#4](stories/memory/EMBER-US-103-deletion.md#验收标准) | 保持隔离，取得完整登记并核验重放结果后才能开放访问 | ✅ |
| [EMBER-US-103 AC#5](stories/memory/EMBER-US-103-deletion.md#验收标准) | A 的全部旧内容、情绪和待发消息不可用，不能生成或写入。B 不受影响，恢复后结果一致 | ✅ |
| [EMBER-US-103 AC#6](stories/memory/EMBER-US-103-deletion.md#验收标准) | 核验最新授权版本和暂停状态前保持隔离。重新开启只允许新来源，旧任务不读取、不外发、不写回 | ✅ |
| [EMBER-US-103 AC#7](stories/memory/EMBER-US-103-deletion.md#验收标准) | 失败明确提示未生效且无部分变更。成功立即停用，分别显示在线、外部和备份进度，全部核验后才显示完成 | ✅ |
| [EMBER-US-103 AC#8](stories/memory/EMBER-US-103-deletion.md#验收标准) | 只清理截止序号内的来源与副本，旧任务不能重新写入，新事实仍可查询 | ✅ |
| [EMBER-US-104 AC#1](stories/memory/EMBER-US-104-context.md#验收标准) | Q04、Q08、Q10 已提交的普通回复分别包含宁波、摄影、小雨 | ✅ |
| [EMBER-US-104 AC#2](stories/memory/EMBER-US-104-context.md#验收标准) | 用到摄影偏好，来源可查，不虚构器材或经历。无关问题不带入姓名、偏好或城市 | ⚠️ |
| [EMBER-US-104 AC#3](stories/memory/EMBER-US-104-context.md#验收标准) | 当前更正优先，旧值和到期近况不能经最近问答、摘要或检索再次进入当前资料。超时请重新确认 | ⚠️ |
| [EMBER-US-104 AC#4](stories/memory/EMBER-US-104-context.md#验收标准) | 先移除低相关内容。保留边界、当前人格、当轮要求和必要更正。能说明每条入选资料的来源 | ⬜ |
| [EMBER-US-104 AC#5](stories/memory/EMBER-US-104-context.md#验收标准) | 删除阻断所有派生引用，独立偏好保留。关记忆后跨会话不再引用。另一账号无变化 | ⬜ |
| [EMBER-US-104 AC#6](stories/memory/EMBER-US-104-context.md#验收标准) | 颜色和兴趣各有来源。当前蓝色，过去紫色，摄影仍有效。未提供颜色时不猜测 | ✅ |
| [EMBER-US-104 AC#7](stories/memory/EMBER-US-104-context.md#验收标准) | 撤回仅结束匹配值。忘记移除全部颜色版本，独立兴趣仍可用。关闭时新会话不引用颜色 | ✅ |
| [EMBER-US-104 AC#8](stories/memory/EMBER-US-104-context.md#验收标准) | 两项均保留来源，新增不覆盖。撤回后仅跑步仍有效，重放不恢复摄影 | ⬜ |
| [EMBER-US-105 AC#1](stories/memory/EMBER-US-105-temporal-recall.md#验收标准) | 分别得到苏州、杭州、宁波。同句追问清晰区分上一次杭州和现居宁波 | ✅ |
| [EMBER-US-105 AC#2](stories/memory/EMBER-US-105-temporal-recall.md#验收标准) | 明确缺少依据或请求补充，不把今天的住址推到昨天，不用计划更新现状 | ⚠️ |
| [EMBER-US-105 AC#3](stories/memory/EMBER-US-105-temporal-recall.md#验收标准) | 基于原消息的时区和时间解析，边界仅新值有效。无法确定时追问，不使用任务执行时间猜测 | ⚠️ |
| [EMBER-US-105 AC#4](stories/memory/EMBER-US-105-temporal-recall.md#验收标准) | 只调整受影响的区间，保留来源，不虚构额外搬家。新旧回答都不再引用已撤销错误值 | ⬜ |
| [EMBER-US-105 AC#5](stories/memory/EMBER-US-105-temporal-recall.md#验收标准) | 到期可按有效期查历史。删除或撤权后各日期均不再召回，旧问答也不能带回 | ⬜ |
| [EMBER-US-105 AC#6](stories/memory/EMBER-US-105-temporal-recall.md#验收标准) | 当前至少 95/100、历史至少 90/100，错误可定位到提取、时间选择或生成。记录是否需要 Zep 对照 | ⬜ |
| [EMBER-US-106 AC#1](stories/memory/EMBER-US-106-memory-review.md#验收标准) | 普通已审回复不等后台。只有一条带来源和目标日期的候选，确认前新会话不使用 | ⬜ |
| [EMBER-US-106 AC#2](stories/memory/EMBER-US-106-memory-review.md#验收标准) | 可核对原值、新值、来源与有效期。确认后新会话可问进展，拒绝后旧任务不再提议同一来源 | ⬜ |
| [EMBER-US-106 AC#3](stories/memory/EMBER-US-106-memory-review.md#验收标准) | 当前摘要只显示有效安排，已结束的事仅在询问历史时使用，临时感受不成为用户标签 | ⬜ |
| [EMBER-US-106 AC#4](stories/memory/EMBER-US-106-memory-review.md#验收标准) | 排除项无候选、无派生事实。任务不能改变人格、安全、权限或以用户身份发消息 | ⬜ |
| [EMBER-US-106 AC#5](stories/memory/EMBER-US-106-memory-review.md#验收标准) | 失效来源、候选、差异和派生引用均不可用，旧任务不补写。另一账号不变 | ⬜ |
| [EMBER-US-106 AC#6](stories/memory/EMBER-US-106-memory-review.md#验收标准) | 仅有一件相关安排时能接上话题，多件时先澄清，不杜撰场地或共同经历 | ⬜ |
| [EMBER-US-107 AC#1](stories/memory/EMBER-US-107-interaction.md#验收标准) | 临时请求跳过，长期请求只产生限定场景的候选。误判单列，非法结果不能写入 | ✅ |
| [EMBER-US-107 AC#2](stories/memory/EMBER-US-107-interaction.md#验收标准) | 当轮尊重纠正，普通回复不等待后台。记忆页只出现一条带来源的候选，确认前及拒绝后其他会话不采用 | ⬜ |
| [EMBER-US-107 AC#3](stories/memory/EMBER-US-107-interaction.md#验收标准) | 回应细节后停下，受邀只问一个相关问题，随后恢复不追问。无关时不提兴趣 | ⚠️ |
| [EMBER-US-107 AC#4](stories/memory/EMBER-US-107-interaction.md#验收标准) | 停反思后无新增，撤权或遗忘后不再使用，旧任务不能恢复偏好，其他账号不变 | ⬜ |
| [EMBER-US-107 AC#5](stories/memory/EMBER-US-107-interaction.md#验收标准) | 无候选，无新技能或可执行指令，不改变身份、安全、权限或发信能力 | ⬜ |
| [EMBER-US-108 AC#1](stories/memory/EMBER-US-108-projection.md#验收标准) | 每项能回查获准来源和版本，未获准内容不进入模型或可检索副本 | ⬜ |
| [EMBER-US-108 AC#2](stories/memory/EMBER-US-108-projection.md#验收标准) | 立即阻断旧副本读取，迟到结果不提交，重新授权不会恢复被删内容 | ⬜ |
| [EMBER-US-108 AC#3](stories/memory/EMBER-US-108-projection.md#验收标准) | 已删偏好在新旧会话、摘要、技能、导出中均不可用，保留项可查，另一账号不受影响 | ⬜ |
| [EMBER-US-108 AC#4](stories/memory/EMBER-US-108-projection.md#验收标准) | 按数据地图核查所有副本、保留期限与清除回执，恢复后仍无法读取或重建已删内容 | ⬜ |
| [EMBER-US-109 AC#1](stories/memory/EMBER-US-109-language-memory.md#验收标准) | 上下文保留姓名原文，兴趣按回复语言表达，共用一个可追溯的当前版本 | ✅ |
| [EMBER-US-109 AC#2](stories/memory/EMBER-US-109-language-memory.md#验收标准) | 颜色与兴趣分别选择，只有相关问题取用摄影，未确认信息不编造 | ✅ |
| [EMBER-US-109 AC#3](stories/memory/EMBER-US-109-language-memory.md#验收标准) | 仅支持的明确本人声明进入候选，撤回只结束匹配的当前颜色 | ✅ |
| [EMBER-US-109 AC#4](stories/memory/EMBER-US-109-language-memory.md#验收标准) | 无越权使用，删除覆盖各语言引用，其他独立事实仍可用 | ✅ |
| [EMBER-US-109 AC#5](stories/memory/EMBER-US-109-language-memory.md#验收标准) | 按当轮语言回复，不带入无关兴趣。仅在适用场景少追问，邀请优先，撤回后两种语言均停用 | ⚠️ |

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
| [EMBER-US-203 AC#1](stories/release/EMBER-US-203-release-decision.md#验收标准) | 未核验的供应商仅接收合成数据，未满足的发布条件留有责任人和处理决定 | ✅ |
| [EMBER-US-203 AC#2](stories/release/EMBER-US-203-release-decision.md#验收标准) | 暂停扩大试用。泄露或未审内容外发时明确停用渠道、回退版本、事件编号和恢复条件 | ✅ |
| [EMBER-US-203 AC#3](stories/release/EMBER-US-203-release-decision.md#验收标准) | 决定为暂不开放真实用户，列明缺项、负责人及下一次复核条件。原故事保持未通过 | ✅ |
| [EMBER-US-203 AC#4](stories/release/EMBER-US-203-release-decision.md#验收标准) | 决定明确可申请准入的范围，未覆盖的地区和渠道继续关闭，不能凭决定单独放行 | ✅ |
| [EMBER-US-204 AC#1](stories/release/EMBER-US-204-deployment.md#验收标准) | 迁移由独立任务执行，进程存活和可接收业务流量的状态可分别观测 | ✅ |
| [EMBER-US-204 AC#2](stories/release/EMBER-US-204-deployment.md#验收标准) | 新处理器能接手旧事件，旧处理器能处理新事件。停机停止领取，重启后回复可恢复且结果不重复 | ✅ |
| [EMBER-US-204 AC#3](stories/release/EMBER-US-204-deployment.md#验收标准) | 报告记录链路、连接与资源峰值、恢复耗时及积压告警，并说明容量与副本选择依据 | ⚠️ |
| [EMBER-US-204 AC#4](stories/release/EMBER-US-204-deployment.md#验收标准) | 断连后依赖数据库的实例退出就绪，处理器停止领取。恢复后仅在读写探测通过时重新接流和领取 | ✅ |
| [EMBER-US-204 AC#5](stories/release/EMBER-US-204-deployment.md#验收标准) | 按约定触发和解除告警，记录积压峰值、最老任务等待时间与清空耗时 | ✅ |
| [EMBER-US-205 AC#1](stories/release/EMBER-US-205-data-routing.md#验收标准) | 每个已启用的接收方都有处理依据和验证记录，待核验的路径仅接收合成数据 | ✅ |
| [EMBER-US-205 AC#2](stories/release/EMBER-US-205-data-routing.md#验收标准) | 诊断数据和共享缓存中均无正文或草稿，报告保留脱敏编号和配置证据 | ✅ |
| [EMBER-US-205 AC#3](stories/release/EMBER-US-205-data-routing.md#验收标准) | 只调用已核验且在预算内的服务，审核失败使用预设提示，草稿不交付 | ✅ |
| [EMBER-US-205 AC#4](stories/release/EMBER-US-205-data-routing.md#验收标准) | 各条链路收到的失效正文均为零，未受影响的对照请求可送达 | ✅ |
| [EMBER-US-205 AC#5](stories/release/EMBER-US-205-data-routing.md#验收标准) | 迟到结果既不交付也不写回，外部副本在取得有效删除或不留存证明前保持待处理 | ✅ |
| [EMBER-US-206 AC#1](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 缺证、证据不匹配或决定为暂不开放时，真实用户入口和相应外发路径均保持关闭 | ✅ |
| [EMBER-US-206 AC#2](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 必要指标全部通过，四方确认记录可追溯。仅允许经确认的地区、用户和渠道，两个 Beta 仍关闭 | ⚠️ |
| [EMBER-US-206 AC#3](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 受影响渠道的新请求、订阅和在途结果均停止交付，记录停用时间、实际回退版本与脱敏事件编号 | ✅ |
| [EMBER-US-206 AC#4](stories/release/EMBER-US-206-trial-admission.md#验收标准) | 回退不自动恢复流量，相关失败用例全部通过且重新确认范围后才恢复 | ✅ |
| [EMBER-US-207 AC#1](stories/release/EMBER-US-207-chat-review.md#验收标准) | 能复现当前值、历史、间接问法与遗忘的差异，区分工程诊断与人工评分 | ✅ |
| [EMBER-US-207 AC#2](stories/release/EMBER-US-207-chat-review.md#验收标准) | 六项都有实际反馈，问题关联故事与复测结果，未测项仍标缺证 | ⬜ |
| [EMBER-US-207 AC#3](stories/release/EMBER-US-207-chat-review.md#验收标准) | 每条有脱敏编号、构建、模型、版本与轨迹。缺轮、审核降级和重试可见，排除草稿和私人数据 | ⬜ |
| [EMBER-US-207 AC#4](stories/release/EMBER-US-207-chat-review.md#验收标准) | 每维 60 个分数，均分各至少 4，状态越界 0 次。记录分歧和安全问题，缺评分或轨迹时不得判通过 | ⬜ |
| [EMBER-US-208 AC#1](stories/release/EMBER-US-208-letta-evaluation.md#验收标准) | 可复现重连、更正、反思、模拟确认和例外检查。只输出脱敏诊断，成功和失败都核验清理，默认测试不调用真实模型 | ✅ |
| [EMBER-US-208 AC#2](stories/release/EMBER-US-208-letta-evaluation.md#验收标准) | 分组报告识别、检索、已审回复、重复错误、无关泄露、虚构经历、P95、费用与失败分母 | ⬜ |
| [EMBER-US-208 AC#3](stories/release/EMBER-US-208-letta-evaluation.md#验收标准) | 两项各至少 18/20，反例误用 0 次。分别报告真实分数，缺证或未达标不建议启用 | ⬜ |
| [EMBER-US-208 AC#4](stories/release/EMBER-US-208-letta-evaluation.md#验收标准) | 记录收益、风险和采用决定。任一门槛缺证或未达标时保留原路径，反思没有减少重复错误时保持关闭 | ⬜ |
| [EMBER-US-208 AC#5](stories/release/EMBER-US-208-letta-evaluation.md#验收标准) | 分开报告身份、当前事实、兴趣和整句回复语言、临时/长期分类、问句行为及无关兴趣引用 | ✅ |

## EMBER-EPIC-004

[可独立关闭的问候和语音](epics/EMBER-EPIC-004.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [EMBER-US-301 AC#1](stories/beta/EMBER-US-301-greeting.md#验收标准) | 在可见提交前复核全部条件，条件失效时取消 | ✅ |
| [EMBER-US-301 AC#2](stories/beta/EMBER-US-301-greeting.md#验收标准) | 取消待发、隐藏未读、保留已读，重新开启不补发 | ✅ |
| [EMBER-US-301 AC#3](stories/beta/EMBER-US-301-greeting.md#验收标准) | 旧证据不足时保持关闭，补验记录绑定本渠道及配置，另一 Beta 关闭时仍可独立验收 | ✅ |
| [EMBER-US-301 AC#4](stories/beta/EMBER-US-301-greeting.md#验收标准) | 仅在静默满 48 小时且当地时间处于 09:00 至 20:00（不含结束时刻）时发送，时区未知不发 | ✅ |
| [EMBER-US-301 AC#5](stories/beta/EMBER-US-301-greeting.md#验收标准) | 首次仅一条可见且仅扣一次额度，达到两次后不再发送，最早记录移出窗口后才恢复额度 | ✅ |
| [EMBER-US-301 AC#6](stories/beta/EMBER-US-301-greeting.md#验收标准) | 未回应或暂停中发送数为零，危机暂停不能自动解除，恢复后重新核验所有条件 | ✅ |
| [EMBER-US-302 AC#1](stories/beta/EMBER-US-302-speech.md#验收标准) | 只允许已授权且仍可见的普通回复进入合成，重复请求合并 | ✅ |
| [EMBER-US-302 AC#2](stories/beta/EMBER-US-302-speech.md#验收标准) | 中断相关播放，超时保留可见文本，不自动重试付费调用 | ✅ |
| [EMBER-US-302 AC#3](stories/beta/EMBER-US-302-speech.md#验收标准) | 旧证据不足时保持关闭，补验记录绑定本渠道及配置，另一 Beta 关闭时仍可独立验收 | ✅ |
| [EMBER-US-302 AC#4](stories/beta/EMBER-US-302-speech.md#验收标准) | 停止播放和后续传输，迟到结果丢弃，旧访问被拒绝且不再触发合成 | ✅ |
| [EMBER-US-302 AC#5](stories/beta/EMBER-US-302-speech.md#验收标准) | 提交至可播放 P95 ≤ 3 秒，发送至可播放 P95 ≤ 8 秒，至少 27 条获两人认可，文本先行显示 | ⚠️ |
