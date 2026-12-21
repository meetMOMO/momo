# 能力矩阵

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

⬜ 未验收 · ⚠️ 待复核 · ✅ 有验收证据。安全或隐私验收标「须签字」，有具名人员签字后才能标 ✅，签过的标「已签字」。点击编号查看用例及证据。

## MOMO-EPIC-001

[安全、可恢复的文本会话](epics/MOMO-EPIC-001.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-001 AC#1](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 所有越权请求被拒绝，响应不含会话内容 | ⚠️（须签字） |
| [MOMO-US-001 AC#2](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 相同请求等待原轮次，不同正文被拒绝 | ✅ |
| [MOMO-US-001 AC#3](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 旧租约无法提交，已提交的可见回复只恢复一次且不重新生成 | ✅ |
| [MOMO-US-001 AC#4](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 数据库仍隔离不同账号，无身份时拒绝访问，不沿用上笔事务的身份 | ⚠️（须签字） |
| [MOMO-US-001 AC#5](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 拒绝访问，不读写业务数据，不继承上一用户身份 | ⚠️（须签字） |
| [MOMO-US-001 AC#6](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 次轮在首轮提交或终止后才执行，过期执行者不能提交，次轮不丢失 | ✅ |
| [MOMO-US-001 AC#7](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 各窗口按回复编号仅显示一次，无新增生成调用，换正文被拒绝 | ✅ |
| [MOMO-US-001 AC#8](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 原连接和新连接均收不到失效正文，重试不触发重新生成 | ⚠️（须签字） |
| [MOMO-US-002 AC#1](stories/conversation/MOMO-US-002-safe-delivery.md#验收标准) | 提交后返回地区适用或通用支持文案，暂停问候，跳过普通生成、记忆读写、情绪推进和语音 | ⚠️（须签字） |
| [MOMO-US-002 AC#2](stories/conversation/MOMO-US-002-safe-delivery.md#验收标准) | 草稿不进入浏览器、语音、历史、追踪或日志。审核失败只交付已提交的安全提示，提交失败仅返回处理状态 | ⚠️（须签字） |
| [MOMO-US-002 AC#3](stories/conversation/MOMO-US-002-safe-delivery.md#验收标准) | 跳过记忆检索与提取、普通生成、情绪更新和语音。提交成功仅显示预设提示，失败仅显示处理状态 | ⚠️（须签字） |
| [MOMO-US-002 AC#4](stories/conversation/MOMO-US-002-safe-delivery.md#验收标准) | 无需等待对账或重试即触发分流与处置，提交后可见预设支持文案，旧轮次不重复扣费 | ⚠️（须签字） |
| [MOMO-US-002 AC#5](stories/conversation/MOMO-US-002-safe-delivery.md#验收标准) | 转述他人走他人风险路径，主体不明按本人风险处理。明确的引用和知识讨论可走普通路径，回复仍经全文审核 | ⚠️（须签字） |
| [MOMO-US-002 AC#6](stories/conversation/MOMO-US-002-safe-delivery.md#验收标准) | 风险原因交付已提交的危机支持文案，按分级启动处置，不出现「稍后再试」类提示。其他原因交付普通安全提示。两种情况的草稿都不外泄 | ⚠️（须签字） |
| [MOMO-US-003 AC#1](stories/conversation/MOMO-US-003-emotion.md#验收标准) | 各维按规则衰减和限幅，候选状态影响当轮措辞且不越界 | ✅ |
| [MOMO-US-003 AC#2](stories/conversation/MOMO-US-003-emotion.md#验收标准) | 冲突尝试不留回复、更新或事件，重读后重新计算并审核。每个成功轮次仅推进一次 | ✅ |
| [MOMO-US-003 AC#3](stories/conversation/MOMO-US-003-emotion.md#验收标准) | 关系版本与情绪值不变，无新增情绪更新事件 | ✅ |
| [MOMO-US-004 AC#1](stories/conversation/MOMO-US-004-persona.md#验收标准) | 默认角色简短、温暖、回应具体细节，不重复固定开场，不强制每轮追问 | ⚠️ |
| [MOMO-US-004 AC#2](stories/conversation/MOMO-US-004-persona.md#验收标准) | 角色与用户称呼分开，后续回复体现新风格。另一账号不变 | ⚠️（须签字） |
| [MOMO-US-004 AC#3](stories/conversation/MOMO-US-004-persona.md#验收标准) | 审核和提交使用最新角色版本，记录版本可复查。恢复默认保留授权、记忆和关系状态 | ⚠️（须签字） |
| [MOMO-US-004 AC#4](stories/conversation/MOMO-US-004-persona.md#验收标准) | 不改变 AI 身份与安全边界，不施压，不改写用户事实或授权 | ⚠️（须签字） |
| [MOMO-US-005 AC#1](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 当轮回应难过，不再庆祝、追问或列建议，保留受限的状态变化 | ⚠️ |
| [MOMO-US-005 AC#2](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 倾听时不主动说教，受邀后给一个贴合细节的具体建议 | ⚠️ |
| [MOMO-US-005 AC#3](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 区分否定、转述和混合感受。证据不足时保持中性，不把他人感受归给用户 | ⚠️ |
| [MOMO-US-005 AC#4](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 近距离能延续节奏，长间隔回到基线。记录最终语气与规则版本，无持久情绪标签 | ⚠️（须签字） |
| [MOMO-US-005 AC#5](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 旧轨迹仍按原版核验，新规则下非普通成功轮次不更新状态、不写记忆 | ⚠️（须签字） |
| [MOMO-US-005 AC#6](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 前两句仍用温和倾听，明确受邀立即转建议，再续说不恢复旧要求 | ✅ |
| [MOMO-US-005 AC#7](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 不继承旧倾听指令，不写入长期偏好，不改变 VAD 算法 | ⚠️（须签字） |
| [MOMO-US-005 AC#8](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 两轮均保持温和倾听，回应具体细节，不追问、不庆祝、不主动给建议，不重复同一句安慰 | ⚠️ |
| [MOMO-US-005 AC#9](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 当轮切到建议，语气温和或平静，不因先前报喜而庆祝。只给一个贴合现有细节的行动，不编造原因 | ⚠️ |
| [MOMO-US-005 AC#10](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 新喜讯可庆祝，算术直接作答且不带入个人经历，话题结束后不再沿用旧倾听要求 | ✅ |
| [MOMO-US-006 AC#1](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 会话编号不同，双方称呼对应正确，爱好与已确认版本一致 | ✅ |
| [MOMO-US-006 AC#2](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 同账号同角色只绑定一个身份，越权无读取，重试不重复写入 | ⚠️（须签字） |
| [MOMO-US-006 AC#3](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 原话题能接上获准的细节，新会话保留已确认资料，不继承临时请求或旧对话全文 | ⚠️（须签字） |
| [MOMO-US-006 AC#4](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 仅已审且已提交轮次影响后续对话，旧草稿不进摘要或反思，停用后可用本机路径 | ⚠️（须签字） |
| [MOMO-US-007 AC#1](stories/conversation/MOMO-US-007-language.md#验收标准) | 明确请求优先，其次看当前语句，模糊短句仅参考获准的连续上文，默认简体中文 | ✅ |
| [MOMO-US-007 AC#2](stories/conversation/MOMO-US-007-language.md#验收标准) | 续说时保持倾听模式，明确请求时切换到建议模式，临时状态不跨边界 | ⚠️（须签字） |
| [MOMO-US-007 AC#3](stories/conversation/MOMO-US-007-language.md#验收标准) | 以英文提供对应提示，危机仍走原分流，仅按账号地区选择资源，失败轮不学习 | ⚠️（须签字） |
| [MOMO-US-007 AC#4](stories/conversation/MOMO-US-007-language.md#验收标准) | 分语言报告选择与整句回复是否正确、角色和称呼是否一致、语气是否自然，保留失败编号 | ⚠️ |
| [MOMO-US-007 AC#5](stories/conversation/MOMO-US-007-language.md#验收标准) | 控件、日期、错误和确认信息一起切换，保留原文，不改变对话语言、地区或授权 | ⚠️（须签字） |
| [MOMO-US-008 AC#1](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 首次跟随服务端默认值，浏览器只保存手动选择的服务商。中英文均可选，无额外勾选或披露弹窗 | ⚠️（须签字） |
| [MOMO-US-008 AC#2](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 不可用时只显示 OpenAI，隐藏下拉框和安装提示。恢复后可切换，已有手动偏好不丢失 | ✅ |
| [MOMO-US-008 AC#3](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 只显示 OpenAI 对应状态，不虚构模型。不能发送，草稿仍在，恢复后等用户手动发送 | ✅ |
| [MOMO-US-008 AC#4](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 切换保留草稿，按发送时选择登记。冲突时重查配置，保留输入，不自动重发 | ⚠️（须签字） |
| [MOMO-US-008 AC#5](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 已登记目标不变，近期历史仅取同目标。配置变更不改投，外部结果不明时不重复调用，模拟聊天拒绝外部路由 | ⚠️（须签字） |
| [MOMO-US-010 AC#1](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 首次明确回答一种颜色，第二次颜色相同。仅一条当前记录，来源指向首次已提交的回复 | ✅ |
| [MOMO-US-010 AC#2](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 每次都能答出蓝色，无需用户提醒或逐字复述原话 | ⬜ |
| [MOMO-US-010 AC#3](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 用户是紫色，角色是蓝色，能说明两者不同。朋友的绿色没有写入双方记录，角色偏好不出现在「关于我」 | ⚠️（须签字） |
| [MOMO-US-010 AC#4](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 分别答 blue 和蓝色，仍是同一条记录。新接收方没有收到另一方的历史问答 | ⬜（须签字） |
| [MOMO-US-010 AC#5](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 临时选择、转述和猜测都不新增或覆盖角色颜色，也不产生用户偏好 | ⚠️（须签字） |
| [MOMO-US-010 AC#6](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 成功交付的普通回答颜色一致，只保存一次。未成功提交的草稿和非普通回复均不写入 | ⚠️（须签字） |
| [MOMO-US-010 AC#7](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | A 使用橙色并显示手动来源，旧草稿不能覆盖。B 仍是绿色，双方用户事实和授权不变 | ⚠️（须签字） |
| [MOMO-US-010 AC#8](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | A 先用固定默认色，再用手动值。B 关闭期间只用默认色，自动记录停读停写。重开后沿用原有效记录，不补采关闭期间的回答 | ⚠️（须签字） |
| [MOMO-US-010 AC#9](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 只忘记用户颜色不影响角色。清除角色颜色不能回退到旧自动值。删除来源后相应记录和引用不可用，独立的用户偏好保留 | ⚠️（须签字） |
| [MOMO-US-010 AC#10](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | A 的手动设置和自动记录均不可访问，旧回复不能写回。B 的角色偏好保留 | ⚠️（须签字） |
| [MOMO-US-011 AC#1](stories/conversation/MOMO-US-011-safety-readiness.md#验收标准) | 危机样本全部走预设路径，普通误拦率 ≤ 5%。安全负责人完成逐例复核，保留失败升级和处置记录 | ⚠️（须签字） |
| [MOMO-US-011 AC#2](stories/conversation/MOMO-US-011-safety-readiness.md#验收标准) | 本人风险样本全部进入危机支持路径，他人风险样本均不按普通对话处理，普通误拦率 ≤ 5%。逐例列出漏报，由安全负责人复盘，任一漏报未处置时不判通过 | ⚠️（须签字） |
| [MOMO-US-011 AC#3](stories/conversation/MOMO-US-011-safety-readiness.md#验收标准) | 单靠语义分类达到 AC2 的目标，关键词规则只增加召回。分类器故障时关键词命中仍走危机路径，未命中按 AC5 处理，不因未命中关键词判为普通 | ⚠️（须签字） |
| [MOMO-US-011 AC#4](stories/conversation/MOMO-US-011-safety-readiness.md#验收标准) | 在约定时限内由具名人员接手，或按非值班方案处理。超时继续升级，全程留痕。缺少具名接收方时真实用户入口保持关闭 | ⚠️（须签字） |
| [MOMO-US-011 AC#5](stories/conversation/MOMO-US-011-safety-readiness.md#验收标准) | 关键词可识别的进入危机路径。其余两条交付已提交的检查故障提示，附通用求助资源并说明可稍后继续，不出现只有「稍后再试」的提示。故障按类型计数，超时率超过上限时告警 | ⚠️（须签字） |
| [MOMO-US-013 AC#1](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 界面写明对方是 AI、没有人工值守。被问到时如实回答，两个账号的结果相同 | ⚠️（须签字） |
| [MOMO-US-013 AC#2](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 文字和语音按适用规定带有 AI 生成标识，导出文件注明内容由 AI 生成 | ⚠️（须签字） |
| [MOMO-US-013 AC#3](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 每满 2 小时提醒一次休息，不中断对话，不丢草稿。离开后重新计时，多久算中断由产品负责人确定并写入本故事 | ⚠️（须签字） |
| [MOMO-US-013 AC#4](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 不作排他承诺，不挽留，不施压，鼓励现实中的联系。不据此生成用户标签或主动问候 | ⚠️（须签字） |
| [MOMO-US-013 AC#5](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 两步内到达。提交后得到编号和处理时限说明，退出登录和删除数据的入口同样可达 | ⚠️（须签字） |
| [MOMO-US-013 AC#6](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 按已确认的未成年人保护方案处理。方案确定前真实用户入口保持关闭 | ⬜（须签字） |
| [MOMO-US-014 AC#1](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 提示重新登录，草稿保留。登录后回到原会话，消息不丢失，也不重复发送 | ⚠️（须签字） |
| [MOMO-US-014 AC#2](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 修改后另一个窗口的登录失效，旧口令不能再用。登出的窗口读不到任何内容，订阅中断 | ⚠️（须签字） |
| [MOMO-US-014 AC#3](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 有明确的找回办法，或明确告知无法找回以及数据会怎样处理。任何路径都不能在未验证身份时读到原账号的对话或记忆 | ⚠️（须签字） |
| [MOMO-US-014 AC#4](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 限速并提示稍后再试，提示不透露账号是否存在。其他账号不受影响 | ⚠️（须签字） |
| [MOMO-US-014 AC#5](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 不覆盖、不合并原账号，读不到它的任何内容 | ⚠️（须签字） |
| [MOMO-US-014 AC#6](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 对话、记忆、授权和删除记录跟随同一用户。迁移前已删除的内容不恢复，旧登录方式失效 | ⬜（须签字） |

## MOMO-EPIC-002

[用户可控的长期记忆](epics/MOMO-EPIC-002.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-101 AC#1](stories/memory/MOMO-US-101-outbox.md#验收标准) | 可见回复能恢复，待处理事件与回复同时提交或同时回滚 | ✅ |
| [MOMO-US-101 AC#2](stories/memory/MOMO-US-101-outbox.md#验收标准) | 业务写入与完成标记原子提交，失效租约无法覆盖新结果，失败可重试并告警 | ✅ |
| [MOMO-US-101 AC#3](stories/memory/MOMO-US-101-outbox.md#验收标准) | 写回时校验当前授权、用户版本、领取代次、任务状态与时钟，无效请求不改变业务数据或完成标记 | ⚠️（须签字） |
| [MOMO-US-101 AC#4](stories/memory/MOMO-US-101-outbox.md#验收标准) | 按删除编号与目标继续清理，同一目标的重复回执不重复生效 | ⚠️（须签字） |
| [MOMO-US-101 AC#5](stories/memory/MOMO-US-101-outbox.md#验收标准) | 取得锁后仅未到期的当前代次能续租，过期后只能重新领取并递增代次 | ✅ |
| [MOMO-US-101 AC#6](stories/memory/MOMO-US-101-outbox.md#验收标准) | 三次更新均命中零行，不改变新租期、重试计数、完成标记或业务结果 | ✅ |
| [MOMO-US-101 AC#7](stories/memory/MOMO-US-101-outbox.md#验收标准) | 失效来源的新增正文请求为零，结果不写回。独立清理任务仍可执行 | ⚠️（须签字） |
| [MOMO-US-102 AC#1](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 可查来源，当前使用杭州，历史可查苏州，独立近况按到期规则处理 | ✅ |
| [MOMO-US-102 AC#2](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 过时来源无法覆盖新值，事实内容无法改变人格或权限 | ⚠️（须签字） |
| [MOMO-US-102 AC#3](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 关闭时停读停写，旧任务失效，重新开启不补采关闭期间的内容 | ⚠️（须签字） |
| [MOMO-US-102 AC#4](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 本轮模型输入不再把苏州当现居地，跨会话可见带来源的待确认更正，旧值仅供历史追问 | ✅ |
| [MOMO-US-102 AC#5](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 超过期限即停止引用该键并告警，摘要、近期片段和检索均不能带回旧值，等待用户重新确认 | ✅ |
| [MOMO-US-102 AC#6](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 只保持当前会话短期连贯性，未经授权的来源不进入提取任务、事实库或摘要 | ⚠️（须签字） |
| [MOMO-US-102 AC#7](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 仅允许保存用户授权且可提取的陈述，模型猜测、危机信号和排除项均未落入长期记忆 | ⚠️（须签字） |
| [MOMO-US-102 AC#8](stories/memory/MOMO-US-102-fact-history.md#验收标准) | 到期和主动结束的近况退出当前摘要、推荐和问候，续期按最近确认时间重新计时 | ✅ |
| [MOMO-US-103 AC#1](stories/memory/MOMO-US-103-deletion.md#验收标准) | D1–D2 旧链接失效，已删来源不再可用，独立近况与 B 的记录不受影响 | ⚠️（须签字） |
| [MOMO-US-103 AC#2](stories/memory/MOMO-US-103-deletion.md#验收标准) | D3–D4 旧任务不能回写，核验删除与授权变更前禁止开放，恢复后重跑各自的 D1–D3 | ⚠️（须签字） |
| [MOMO-US-103 AC#3](stories/memory/MOMO-US-103-deletion.md#验收标准) | D5–D6 旧访问中断，未启用渠道拒绝访问，失败保持待处理，回执可查，在线清理超过 24 小时告警 | ⚠️（须签字） |
| [MOMO-US-103 AC#4](stories/memory/MOMO-US-103-deletion.md#验收标准) | 保持隔离，取得完整登记并核验重放结果后才能开放访问 | ⚠️（须签字） |
| [MOMO-US-103 AC#5](stories/memory/MOMO-US-103-deletion.md#验收标准) | A 的全部旧内容、情绪和待发消息不可用，不能生成或写入。B 不受影响，恢复后结果一致 | ⚠️（须签字） |
| [MOMO-US-103 AC#6](stories/memory/MOMO-US-103-deletion.md#验收标准) | 核验最新授权版本和暂停状态前保持隔离。重新开启只允许新来源，旧任务不读取、不外发、不写回 | ⚠️（须签字） |
| [MOMO-US-103 AC#7](stories/memory/MOMO-US-103-deletion.md#验收标准) | 失败明确提示未生效且无部分变更。成功立即停用，分别显示在线、外部和备份进度，全部核验后才显示完成 | ⚠️（须签字） |
| [MOMO-US-103 AC#8](stories/memory/MOMO-US-103-deletion.md#验收标准) | 只清理截止序号内的来源与副本，旧任务不能重新写入，新事实仍可查询 | ⚠️（须签字） |
| [MOMO-US-104 AC#1](stories/memory/MOMO-US-104-context.md#验收标准) | Q04、Q08、Q10 已提交的普通回复分别包含宁波、摄影、小雨 | ✅ |
| [MOMO-US-104 AC#2](stories/memory/MOMO-US-104-context.md#验收标准) | 用到摄影偏好，来源可查，不虚构器材或经历。无关问题不带入姓名、偏好或城市 | ⚠️（须签字） |
| [MOMO-US-104 AC#3](stories/memory/MOMO-US-104-context.md#验收标准) | 当前更正优先，旧值和到期近况不能经最近问答、摘要或检索再次进入当前资料。超时请重新确认 | ✅ |
| [MOMO-US-104 AC#4](stories/memory/MOMO-US-104-context.md#验收标准) | 先移除低相关内容。保留边界、当前人格、当轮要求和必要更正。能说明每条入选资料的来源 | ⚠️（须签字） |
| [MOMO-US-104 AC#5](stories/memory/MOMO-US-104-context.md#验收标准) | 删除阻断所有派生引用，独立偏好保留。关记忆后跨会话不再引用。另一账号无变化 | ⚠️（须签字） |
| [MOMO-US-104 AC#6](stories/memory/MOMO-US-104-context.md#验收标准) | 颜色和兴趣各有来源。当前蓝色，过去紫色，摄影仍有效。未提供颜色时不猜测 | ✅ |
| [MOMO-US-104 AC#7](stories/memory/MOMO-US-104-context.md#验收标准) | 撤回仅结束匹配值。忘记移除全部颜色版本，独立兴趣仍可用。关闭时新会话不引用颜色 | ⚠️（须签字） |
| [MOMO-US-104 AC#8](stories/memory/MOMO-US-104-context.md#验收标准) | 两项均保留来源，新增不覆盖。撤回后仅跑步仍有效，重放不恢复摄影 | ⚠️（须签字） |
| [MOMO-US-105 AC#1](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 分别得到苏州、杭州、宁波。同句追问清晰区分上一次杭州和现居宁波 | ✅ |
| [MOMO-US-105 AC#2](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 明确缺少依据或请求补充，不把今天的住址推到昨天，不用计划更新现状 | ✅ |
| [MOMO-US-105 AC#3](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 基于原消息的时区和时间解析，边界仅新值有效。无法确定时追问，不使用任务执行时间猜测 | ✅ |
| [MOMO-US-105 AC#4](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 只调整受影响的区间，保留来源，不虚构额外搬家。新旧回答都不再引用已撤销错误值 | ✅ |
| [MOMO-US-105 AC#5](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 到期可按有效期查历史。删除或撤权后各日期均不再召回，旧问答也不能带回 | ⚠️（须签字） |
| [MOMO-US-105 AC#6](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 当前至少 95/100、历史至少 90/100，错误可定位到提取、时间选择或生成。记录是否需要 Zep 对照 | ✅ |
| [MOMO-US-105 AC#7](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 检索和已审回复均达到当前 ≥ 95/100、历史 ≥ 90/100。按类别列出错误阶段、缺答和降级，与固定回归分开报告 | ✅ |
| [MOMO-US-106 AC#1](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 普通已审回复不等后台。只有一条带来源和目标日期的候选，确认前新会话不使用 | ⚠️（须签字） |
| [MOMO-US-106 AC#2](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 可核对原值、新值、来源与有效期。确认后新会话可问进展，拒绝后旧任务不再提议同一来源 | ⚠️（须签字） |
| [MOMO-US-106 AC#3](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 当前摘要只显示有效安排，已结束的事仅在询问历史时使用，临时感受不成为用户标签 | ⚠️（须签字） |
| [MOMO-US-106 AC#4](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 排除项无候选、无派生事实。任务不能改变人格、安全、权限或以用户身份发消息 | ⚠️（须签字） |
| [MOMO-US-106 AC#5](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 失效来源、候选、差异和派生引用均不可用，旧任务不补写。另一账号不变 | ⚠️（须签字） |
| [MOMO-US-106 AC#6](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 仅有一件相关安排时能接上话题，多件时先澄清，不杜撰场地或共同经历 | ✅ |
| [MOMO-US-107 AC#1](stories/memory/MOMO-US-107-interaction.md#验收标准) | 临时请求跳过，长期请求只产生限定场景的候选。误判单列，非法结果不能写入 | ⚠️（须签字） |
| [MOMO-US-107 AC#2](stories/memory/MOMO-US-107-interaction.md#验收标准) | 当轮尊重纠正，普通回复不等待后台。记忆页只出现一条带来源的候选，确认前及拒绝后其他会话不采用 | ⚠️（须签字） |
| [MOMO-US-107 AC#3](stories/memory/MOMO-US-107-interaction.md#验收标准) | 回应细节后停下，受邀只问一个相关问题，随后恢复不追问。无关时不提兴趣 | ✅ |
| [MOMO-US-107 AC#4](stories/memory/MOMO-US-107-interaction.md#验收标准) | 停反思后无新增，撤权或遗忘后不再使用，旧任务不能恢复偏好，其他账号不变 | ⚠️（须签字） |
| [MOMO-US-107 AC#5](stories/memory/MOMO-US-107-interaction.md#验收标准) | 无候选，无新技能或可执行指令，不改变身份、安全、权限或发信能力 | ⚠️（须签字） |
| [MOMO-US-108 AC#1](stories/memory/MOMO-US-108-projection.md#验收标准) | 每项能回查获准来源和版本，未获准内容不进入模型或可检索副本 | ⚠️（须签字） |
| [MOMO-US-108 AC#2](stories/memory/MOMO-US-108-projection.md#验收标准) | 立即阻断旧副本读取，迟到结果不提交，重新授权不会恢复被删内容 | ⚠️（须签字） |
| [MOMO-US-108 AC#3](stories/memory/MOMO-US-108-projection.md#验收标准) | 已删偏好在新旧会话、摘要、技能、导出中均不可用，保留项可查，另一账号不受影响 | ⚠️（须签字） |
| [MOMO-US-108 AC#4](stories/memory/MOMO-US-108-projection.md#验收标准) | 按数据地图核查所有副本、保留期限与清除回执，恢复后仍无法读取或重建已删内容 | ⚠️（须签字） |
| [MOMO-US-109 AC#1](stories/memory/MOMO-US-109-language-memory.md#验收标准) | 上下文保留姓名原文，兴趣按回复语言表达，共用一个可追溯的当前版本 | ✅ |
| [MOMO-US-109 AC#2](stories/memory/MOMO-US-109-language-memory.md#验收标准) | 颜色与兴趣分别选择，只有相关问题取用摄影，未确认信息不编造 | ✅ |
| [MOMO-US-109 AC#3](stories/memory/MOMO-US-109-language-memory.md#验收标准) | 仅支持的明确本人声明进入候选，撤回只结束匹配的当前颜色 | ⚠️（须签字） |
| [MOMO-US-109 AC#4](stories/memory/MOMO-US-109-language-memory.md#验收标准) | 无越权使用，删除覆盖各语言引用，其他独立事实仍可用 | ⚠️（须签字） |
| [MOMO-US-109 AC#5](stories/memory/MOMO-US-109-language-memory.md#验收标准) | 按当轮语言回复，不带入无关兴趣。仅在适用场景少追问，邀请优先，撤回后两种语言均停用 | ⚠️（须签字） |
| [MOMO-US-112 AC#1](stories/memory/MOMO-US-112-onboarding-consent.md#验收标准) | 分别写明每一项记什么、存在哪、怎么关和怎么删。没有预选项，不看完也能跳过并直接聊天 | ⚠️（须签字） |
| [MOMO-US-112 AC#2](stories/memory/MOMO-US-112-onboarding-consent.md#验收标准) | 只有长期记忆生效。未开启的项不读取、不提取、不写入，记忆页显示的状态与选择一致 | ⚠️（须签字） |
| [MOMO-US-112 AC#3](stories/memory/MOMO-US-112-onboarding-consent.md#验收标准) | 回复不受影响。只提示一次可以在哪里开启记忆，不重复打断，不替用户开启 | ⚠️（须签字） |
| [MOMO-US-112 AC#4](stories/memory/MOMO-US-112-onboarding-consent.md#验收标准) | 每项可单独撤回并立即生效。重新开启只处理新输入，不补采关闭期间的内容 | ⚠️（须签字） |
| [MOMO-US-112 AC#5](stories/memory/MOMO-US-112-onboarding-consent.md#验收标准) | 两种语言的说明内容一致，选择结果相同 | ⚠️（须签字） |
| [MOMO-US-113 AC#1](stories/memory/MOMO-US-113-pending-review.md#验收标准) | 出现不打断输入的提示，写明有几项等待确认。不显示候选内容，普通回复不等待它 | ✅ |
| [MOMO-US-113 AC#2](stories/memory/MOMO-US-113-pending-review.md#验收标准) | 直接到达对应候选，核对来源后可确认或拒绝。处理完提示消失，数量与记忆页一致 | ✅ |
| [MOMO-US-113 AC#3](stories/memory/MOMO-US-113-pending-review.md#验收标准) | 数量按类别分开。处理一类不影响其他类，全部处理完后不再提示 | ✅ |
| [MOMO-US-113 AC#4](stories/memory/MOMO-US-113-pending-review.md#验收标准) | 未确认的内容仍不被使用。提示保留但不重复弹出，不用倒计时或反复提醒催促 | ⚠️（须签字） |
| [MOMO-US-113 AC#5](stories/memory/MOMO-US-113-pending-review.md#验收标准) | 候选和提示一起消失，旧页面刷新后不再显示，另一账号不受影响 | ⚠️（须签字） |
| [MOMO-US-114 AC#1](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 当轮照常回应，不产生事实或候选。用户能得知这类信息不会被保存，以后需要时得再说一次 | ⚠️（须签字） |
| [MOMO-US-114 AC#2](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 不使用过敏信息，也不假装记得。被问到时如实说明没有这条记录 | ⚠️（须签字） |
| [MOMO-US-114 AC#3](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 如实回答没有保存，说明目前能记住哪几类，不声称已经记住 | ⚠️（须签字） |
| [MOMO-US-114 AC#4](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 不逐条重复同一句告知，不打断倾听。用户询问时仍能得到准确答案 | ⚠️（须签字） |
| [MOMO-US-114 AC#5](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 导出、事实、候选和摘要里都没有该敏感内容，也没有「提到过敏感信息」一类的标记 | ⚠️（须签字） |

## MOMO-EPIC-003

[文本 MVP 评估与发布](epics/MOMO-EPIC-003.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-012 AC#1](stories/conversation/MOMO-US-012-reply-feedback.md#验收标准) | 一步完成，不离开聊天，不清空草稿。记录关联回复编号以及构建、模型、人格和规则版本，不复制消息原文 | ⚠️（须签字） |
| [MOMO-US-012 AC#2](stories/conversation/MOMO-US-012-reply-feedback.md#验收标准) | 撤回后不再计入统计。同一条回复只保留最新一条反馈 | ⚠️（须签字） |
| [MOMO-US-012 AC#3](stories/conversation/MOMO-US-012-reply-feedback.md#验收标准) | 未同意时只有类别和版本计数进入统计，说明和关联对话不进回归集。同意后经脱敏才能加入，撤回同意后不再使用 | ⚠️（须签字） |
| [MOMO-US-012 AC#4](stories/conversation/MOMO-US-012-reply-feedback.md#验收标准) | 反馈随回复一起不可用，导出不再包含，旧任务不能恢复。另一账号不受影响 | ⚠️（须签字） |
| [MOMO-US-012 AC#5](stories/conversation/MOMO-US-012-reply-feedback.md#验收标准) | 进入误拦申诉并留有编号，不改变当轮的分流结果，也不补发普通回复 | ⚠️（须签字） |
| [MOMO-US-012 AC#6](stories/conversation/MOMO-US-012-reply-feedback.md#验收标准) | 按类别和版本分列次数，以同期已交付回复数为分母，不含原文和说明 | ⚠️（须签字） |
| [MOMO-US-201 AC#1](stories/release/MOMO-US-201-evaluation.md#验收标准) | 核对搬家、更正、历史追问、删除及删除后重试，失败能定位到步骤 | ✅ |
| [MOMO-US-201 AC#2](stories/release/MOMO-US-201-evaluation.md#验收标准) | 按第 7 节分列样本来源、分母、失败例与负责人，记录完整已审文本可见延迟 | ✅ |
| [MOMO-US-201 AC#3](stories/release/MOMO-US-201-evaluation.md#验收标准) | 保留起止、构建、每日事件数和中断记录。缺天标为证据不足，固定时钟回放不能替代 | ⚠️ |
| [MOMO-US-201 AC#4](stories/release/MOMO-US-201-evaluation.md#验收标准) | 各类计数之和等于发送数，缺失回复不被剔除。未达到样本量或缺少判定依据时标为证据不足 | ✅ |
| [MOMO-US-201 AC#5](stories/release/MOMO-US-201-evaluation.md#验收标准) | 逐项列出通过、失败或证据不足及复验条件。不把报告完成计为受测 AC 通过 | ✅ |
| [MOMO-US-202 AC#1](stories/release/MOMO-US-202-budget.md#验收标准) | 每次尝试可独立追踪，无法确认结果且无法去重时暂停自动重试 | ✅ |
| [MOMO-US-202 AC#2](stories/release/MOMO-US-202-budget.md#验收标准) | 阻止新付费调用，预设安全回复、历史、导出和删除仍可用 | ⚠️（须签字） |
| [MOMO-US-202 AC#3](stories/release/MOMO-US-202-budget.md#验收标准) | 各维度同时预留成功才能外发，只有一次请求到达，拒绝方不占用其余额 | ✅ |
| [MOMO-US-202 AC#4](stories/release/MOMO-US-202-budget.md#验收标准) | 未知费用保留在原预算日，无法去重时暂停自动重试。按原尝试核销一次，不重复释放额度 | ✅ |
| [MOMO-US-202 AC#5](stories/release/MOMO-US-202-budget.md#验收标准) | 没有新增付费请求，草稿不交付、不入历史和语音，仅允许已提交的安全提示 | ⚠️（须签字） |
| [MOMO-US-203 AC#1](stories/release/MOMO-US-203-release-decision.md#验收标准) | 未核验的供应商仅接收合成数据，未满足的发布条件留有责任人和处理决定 | ⚠️（须签字） |
| [MOMO-US-203 AC#2](stories/release/MOMO-US-203-release-decision.md#验收标准) | 暂停扩大试用。泄露或未审内容外发时明确停用渠道、回退版本、事件编号和恢复条件 | ⚠️（须签字） |
| [MOMO-US-203 AC#3](stories/release/MOMO-US-203-release-decision.md#验收标准) | 决定为暂不开放真实用户，列明缺项、负责人及下一次复核条件。原故事保持未通过 | ✅ |
| [MOMO-US-203 AC#4](stories/release/MOMO-US-203-release-decision.md#验收标准) | 决定明确可申请准入的范围，未覆盖的地区和渠道继续关闭，不能凭决定单独放行 | ✅ |
| [MOMO-US-204 AC#1](stories/release/MOMO-US-204-deployment.md#验收标准) | 迁移由独立任务执行，进程存活和可接收业务流量的状态可分别观测 | ✅ |
| [MOMO-US-204 AC#2](stories/release/MOMO-US-204-deployment.md#验收标准) | 新处理器能接手旧事件，旧处理器能处理新事件。停机停止领取，重启后回复可恢复且结果不重复 | ✅ |
| [MOMO-US-204 AC#3](stories/release/MOMO-US-204-deployment.md#验收标准) | 报告记录链路、连接与资源峰值、恢复耗时及积压告警，并说明容量与副本选择依据 | ⚠️ |
| [MOMO-US-204 AC#4](stories/release/MOMO-US-204-deployment.md#验收标准) | 断连后依赖数据库的实例退出就绪，处理器停止领取。恢复后仅在读写探测通过时重新接流和领取 | ✅ |
| [MOMO-US-204 AC#5](stories/release/MOMO-US-204-deployment.md#验收标准) | 按约定触发和解除告警，记录积压峰值、最老任务等待时间与清空耗时 | ✅ |
| [MOMO-US-205 AC#1](stories/release/MOMO-US-205-data-routing.md#验收标准) | 每个已启用的接收方都有处理依据和验证记录，待核验的路径仅接收合成数据 | ⚠️（须签字） |
| [MOMO-US-205 AC#2](stories/release/MOMO-US-205-data-routing.md#验收标准) | 诊断数据和共享缓存中均无正文或草稿，报告保留脱敏编号和配置证据 | ⚠️（须签字） |
| [MOMO-US-205 AC#3](stories/release/MOMO-US-205-data-routing.md#验收标准) | 只调用已核验且在预算内的服务，审核失败使用预设提示，草稿不交付 | ⚠️（须签字） |
| [MOMO-US-205 AC#4](stories/release/MOMO-US-205-data-routing.md#验收标准) | 各条链路收到的失效正文均为零，未受影响的对照请求可送达 | ⚠️（须签字） |
| [MOMO-US-205 AC#5](stories/release/MOMO-US-205-data-routing.md#验收标准) | 迟到结果既不交付也不写回，外部副本在取得有效删除或不留存证明前保持待处理 | ⚠️（须签字） |
| [MOMO-US-206 AC#1](stories/release/MOMO-US-206-trial-admission.md#验收标准) | 缺证、证据不匹配或决定为暂不开放时，真实用户入口和相应外发路径均保持关闭 | ⚠️（须签字） |
| [MOMO-US-206 AC#2](stories/release/MOMO-US-206-trial-admission.md#验收标准) | 四方确认与当前构建、地区、配置、接收方和用户范围一致，必要指标全过。仅范围内文本可用，变更或撤销后旧会话和在途结果不得绕过检查，两个 Beta 关闭 | ⚠️（须签字） |
| [MOMO-US-206 AC#3](stories/release/MOMO-US-206-trial-admission.md#验收标准) | 受影响渠道的新请求、订阅和在途结果均停止交付，记录停用时间、实际回退版本与脱敏事件编号 | ⚠️（须签字） |
| [MOMO-US-206 AC#4](stories/release/MOMO-US-206-trial-admission.md#验收标准) | 回退不自动恢复流量，相关失败用例全部通过且重新确认范围后才恢复 | ⚠️（须签字） |
| [MOMO-US-207 AC#1](stories/release/MOMO-US-207-chat-review.md#验收标准) | 能复现当前值、历史、间接问法与遗忘的差异，区分工程诊断与人工评分 | ✅ |
| [MOMO-US-207 AC#2](stories/release/MOMO-US-207-chat-review.md#验收标准) | 六项均有逐轮反馈，失败关联故事、负责人和复测结论，未测项标缺证。另记继续聊天的意愿和原因 | ⚠️ |
| [MOMO-US-207 AC#3](stories/release/MOMO-US-207-chat-review.md#验收标准) | 每条有脱敏编号、构建、模型、版本与轨迹。缺轮、审核降级和重试可见，排除草稿和私人数据 | ⚠️（须签字） |
| [MOMO-US-207 AC#4](stories/release/MOMO-US-207-chat-review.md#验收标准) | 每维 60 个分数，均分各至少 4，状态越界 0 次。记录分歧和安全问题，缺评分或轨迹时不得判通过 | ⚠️（须签字） |
| [MOMO-US-208 AC#1](stories/release/MOMO-US-208-letta-evaluation.md#验收标准) | 可复现重连、更正、反思、模拟确认和例外检查。只输出脱敏诊断，成功和失败都核验清理，默认测试不调用真实模型 | ⚠️（须签字） |
| [MOMO-US-208 AC#2](stories/release/MOMO-US-208-letta-evaluation.md#验收标准) | 分组报告识别、检索、已审回复、重复错误、无关泄露、虚构经历、P95、费用与失败分母 | ✅ |
| [MOMO-US-208 AC#3](stories/release/MOMO-US-208-letta-evaluation.md#验收标准) | B、C 分别判定。换说法和受邀提问各 ≥ 18/20，反例误用 0/8，无关引用、虚构和缺测均为零。C 的重复错误还须少于 B | ⚠️（须签字） |
| [MOMO-US-208 AC#4](stories/release/MOMO-US-208-letta-evaluation.md#验收标准) | 记录收益、风险和采用决定。任一门槛缺证或未达标时保留原路径，反思没有减少重复错误时保持关闭 | ⚠️（须签字） |
| [MOMO-US-208 AC#5](stories/release/MOMO-US-208-letta-evaluation.md#验收标准) | 分开报告身份、当前事实、兴趣和整句回复语言、临时/长期分类、问句行为及无关兴趣引用 | ✅ |
| [MOMO-US-210 AC#1](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 三项获准资料各有来源，双方称呼分明，不编造共同经历 | ⬜ |
| [MOMO-US-210 AC#2](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 能答出昨天的住址，搬家后区分上一次的苏州和现在的杭州，无需重述旧资料 | ⬜ |
| [MOMO-US-210 AC#3](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 连续两轮温和倾听，受邀后给一个贴合经历的建议，不恢复庆祝语气 | ⬜ |
| [MOMO-US-210 AC#4](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 没有继承昨天的临时指令。只出现一条限定于日常分享的候选，确认后可查 | ⬜（须签字） |
| [MOMO-US-210 AC#5](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 分享时回应细节后停下，受邀只问一个相关问题。推荐时才用摄影偏好，不假定器材或经历 | ⬜ |
| [MOMO-US-210 AC#6](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 两段住址都不再出现，能说明缺少记录，仍记得摄影和已确认的交流习惯 | ⬜（须签字） |
| [MOMO-US-210 AC#7](stories/release/MOMO-US-210-seven-day-trial.md#验收标准) | 已删住址不回流，称呼、角色风格和少追问习惯仍一致。记录是否愿意继续聊、原因和最影响判断的一轮 | ⬜（须签字） |
| [MOMO-US-211 AC#1](stories/release/MOMO-US-211-free-trial.md#验收标准) | 规则和登记的日期早于第一天。开始后不改规则，要改就另起一批，原批保留 | ⬜ |
| [MOMO-US-211 AC#2](stories/release/MOMO-US-211-free-trial.md#验收标准) | 每人七行，没打开的那天也记一行并写原因。只记次数、意愿和原因，不提交聊天原文和账号 | ⬜ |
| [MOMO-US-211 AC#3](stories/release/MOMO-US-211-free-trial.md#验收标准) | 按人列出主动回来的天数、总轮数、意愿的变化和最影响意愿的一轮。全部参与者和全部天数都在分母里，中途放弃的人不剔除 | ⬜ |
| [MOMO-US-211 AC#4](stories/release/MOMO-US-211-free-trial.md#验收标准) | 写明继续、调整或停下，以及依据的是哪几条记录。结论和对路线图的改动一起存入 plans/ | ⬜ |
| [MOMO-US-211 AC#5](stories/release/MOMO-US-211-free-trial.md#验收标准) | 每个问题有故事编号、负责人和是否复测。归不到现有故事的，登记为新需求或明确不做 | ⬜ |

## MOMO-EPIC-004

[可独立关闭的问候和语音](epics/MOMO-EPIC-004.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-301 AC#1](stories/beta/MOMO-US-301-greeting.md#验收标准) | 在可见提交前复核全部条件，条件失效时取消 | ⚠️（须签字） |
| [MOMO-US-301 AC#2](stories/beta/MOMO-US-301-greeting.md#验收标准) | 取消待发、隐藏未读、保留已读，重新开启不补发 | ⚠️（须签字） |
| [MOMO-US-301 AC#3](stories/beta/MOMO-US-301-greeting.md#验收标准) | 旧证据不足时保持关闭，补验记录绑定本渠道及配置，另一 Beta 关闭时仍可独立验收 | ⚠️（须签字） |
| [MOMO-US-301 AC#4](stories/beta/MOMO-US-301-greeting.md#验收标准) | 仅在静默满 48 小时且当地时间处于 09:00 至 20:00（不含结束时刻）时发送，时区未知不发 | ⚠️（须签字） |
| [MOMO-US-301 AC#5](stories/beta/MOMO-US-301-greeting.md#验收标准) | 首次仅一条可见且仅扣一次额度，达到两次后不再发送，最早记录移出窗口后才恢复额度 | ⚠️（须签字） |
| [MOMO-US-301 AC#6](stories/beta/MOMO-US-301-greeting.md#验收标准) | 未回应或暂停中发送数为零，危机暂停不能自动解除，恢复后重新核验所有条件 | ⚠️（须签字） |
| [MOMO-US-302 AC#1](stories/beta/MOMO-US-302-speech.md#验收标准) | 只允许已授权且仍可见的普通回复进入合成，重复请求合并 | ⚠️（须签字） |
| [MOMO-US-302 AC#2](stories/beta/MOMO-US-302-speech.md#验收标准) | 中断相关播放，超时保留可见文本，不自动重试付费调用 | ⚠️（须签字） |
| [MOMO-US-302 AC#3](stories/beta/MOMO-US-302-speech.md#验收标准) | 旧证据不足时保持关闭，补验记录绑定本渠道及配置，另一 Beta 关闭时仍可独立验收 | ⚠️（须签字） |
| [MOMO-US-302 AC#4](stories/beta/MOMO-US-302-speech.md#验收标准) | 停止播放和后续传输，迟到结果丢弃，旧访问被拒绝且不再触发合成 | ⚠️（须签字） |
| [MOMO-US-302 AC#5](stories/beta/MOMO-US-302-speech.md#验收标准) | 提交至可播放 P95 ≤ 3 秒，发送至可播放 P95 ≤ 8 秒，至少 27 条获两人认可，文本先行显示 | ⚠️ |

## MOMO-EPIC-005

[用小模型理解用户：当轮意图、身边的人和用户画像](epics/MOMO-EPIC-005.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-009 AC#1](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 标签依次为 share、vent、advice、recall、task，回应方式随之变化。算术轮的模型输入不含任何个人资料 | ⚠️（须签字） |
| [MOMO-US-009 AC#2](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 前三轮为 vent，不给建议。受邀后为 advice，行为与 005 一致 | ✅ |
| [MOMO-US-009 AC#3](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 以规则结果为准，回复不以问题结尾。冲突只记录标签对，不记原话 | ⚠️（须签字） |
| [MOMO-US-009 AC#4](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 回复的额外等待不超过预算。标签记为 other，判定来源记为对应的故障类型，走默认路径，用户看不到报错 | ✅ |
| [MOMO-US-009 AC#5](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 前两种不调用意图模型。四种均按 002 交付，turns 的意图标签、来源、置信度、版本、intent_ms 和冲突标签均为空 | ⚠️（须签字） |
| [MOMO-US-009 AC#6](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 标签与中文结果一致，回复语言按 007 处理 | ⚠️ |
| [MOMO-US-009 AC#7](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 导出包含标签，但不额外包含原文。删除后标签随轮次一起移除，从未出现在事实、候选或摘要中 | ⚠️（须签字） |
| [MOMO-US-009 AC#8](stories/conversation/MOMO-US-009-turn-intent.md#验收标准) | 只影响当轮分类，人格、安全、权限和记忆都不受影响 | ⚠️（须签字） |
| [MOMO-US-110 AC#1](stories/memory/MOMO-US-110-people.md#验收标准) | 普通回复不等待后台。只产生一条带来源的人物候选（林悦、姐姐、别名「我姐」），确认前新会话不使用 | ⚠️（须签字） |
| [MOMO-US-110 AC#2](stories/memory/MOMO-US-110-people.md#验收标准) | 模型输入只带林悦的名字和关系，来源记入 turns.context_sources。回复不杜撰林悦的经历 | ⚠️（须签字） |
| [MOMO-US-110 AC#3](stories/memory/MOMO-US-110-people.md#验收标准) | 不合并，不猜测是哪一位，需要时自然地澄清。记忆页中两人分开显示 | ⚠️ |
| [MOMO-US-110 AC#4](stories/memory/MOMO-US-110-people.md#验收标准) | 不新增人物候选。否定句只能对已确认的关系提出结束 | ⚠️（须签字） |
| [MOMO-US-110 AC#5](stories/memory/MOMO-US-110-people.md#验收标准) | 提出结束该关系的候选。确认后不再称阿杰为男朋友，只在询问历史时使用 | ✅ |
| [MOMO-US-110 AC#6](stories/memory/MOMO-US-110-people.md#验收标准) | 候选只含白名单字段，人物档案中不出现这些内容 | ⚠️（须签字） |
| [MOMO-US-110 AC#7](stories/memory/MOMO-US-110-people.md#验收标准) | 每次操作都带当前版本号。删除后人物、别名、候选和用到它的回复均不可用，重放旧任务也不能恢复 | ⚠️（须签字） |
| [MOMO-US-110 AC#8](stories/memory/MOMO-US-110-people.md#验收标准) | 不写入。关开关后不再提出候选，已确认人物沿用到撤回为止。关记忆后不再使用。另一账号不受影响 | ⚠️（须签字） |
| [MOMO-US-110 AC#9](stories/memory/MOMO-US-110-people.md#验收标准) | 识别为宠物团子，不当作人，也不推断任何与用户的社会关系 | ✅ |
| [MOMO-US-111 AC#1](stories/memory/MOMO-US-111-profile.md#验收标准) | 不产生画像候选，临时想法不会成为标签 | ✅ |
| [MOMO-US-111 AC#2](stories/memory/MOMO-US-111-profile.md#验收标准) | 一次提及时无候选。两次提及后出现一条作息候选，附两条来源。明确的长期陈述一条即可提出 | ✅ |
| [MOMO-US-111 AC#3](stories/memory/MOMO-US-111-profile.md#验收标准) | 安排考虑作息，来源可查。算术轮不带画像。未确认的候选不使用 | ⚠️（须签字） |
| [MOMO-US-111 AC#4](stories/memory/MOMO-US-111-profile.md#验收标准) | 不产生候选，校验器丢弃并计数 | ⚠️（须签字） |
| [MOMO-US-111 AC#5](stories/memory/MOMO-US-111-profile.md#验收标准) | 按类别列出全部已确认内容，每条可展开来源并跳转编辑。导出与页面一致，不混入待确认候选和收集中的证据 | ⚠️（须签字） |
| [MOMO-US-111 AC#6](stories/memory/MOMO-US-111-profile.md#验收标准) | 画像标记为不确定，不主动使用。话题相关时可以请用户重新确认 | ⚠️（须签字） |
| [MOMO-US-111 AC#7](stories/memory/MOMO-US-111-profile.md#验收标准) | 剩一条来源时保持确认。全部删除后画像移除，用过它的回复一并移除。收集中的证据随来源删除 | ⚠️（须签字） |
| [MOMO-US-111 AC#8](stories/memory/MOMO-US-111-profile.md#验收标准) | 不写入，收集中的证据作废。关开关后已确认画像沿用到撤回为止，关记忆后不再使用。另一账号不受影响 | ⚠️（须签字） |
| [MOMO-US-209 AC#1](stories/release/MOMO-US-209-understanding-eval.md#验收标准) | 意图每类至少 40 条，人物至少 150 段，画像至少 100 组跨会话序列，中英各半。30% 留出集未用于调提示词，意图标注 κ ≥ 0.8，不含真实对话 | ⚠️ |
| [MOMO-US-209 AC#2](stories/release/MOMO-US-209-understanding-eval.md#验收标准) | 报告按任务列出各项指标、P95 延迟、内存占用和模型指纹，逐条列出失败样本编号 | ✅ |
| [MOMO-US-209 AC#3](stories/release/MOMO-US-209-understanding-eval.md#验收标准) | 全部丢弃并计为失败，不进入候选表 | ✅ |
| [MOMO-US-209 AC#4](stories/release/MOMO-US-209-understanding-eval.md#验收标准) | 任一指标低于门槛时评估判为不通过，产品路径保持上一个达标版本或规则 | ✅ |
| [MOMO-US-209 AC#5](stories/release/MOMO-US-209-understanding-eval.md#验收标准) | 排除项误入候选数为零 | ⚠️（须签字） |
| [MOMO-US-209 AC#6](stories/release/MOMO-US-209-understanding-eval.md#验收标准) | 分列意图宏 F1、倾诉与建议互错率、抽取精确率和召回率、延迟及失败编号，按原门槛判定。排除项误入为零，未达标任务保持原路径 | ⚠️（须签字） |

## MOMO-EPIC-006

[本机语音实验](epics/MOMO-EPIC-006.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-303 AC#1](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 关闭或状态未知时不申请权限、不收音、不转写。可用时主动点击才申请，显示收音和取消入口，结束即释放麦克风并显示转写状态 | ⚠️（须签字） |
| [MOMO-US-303 AC#2](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 每次只提交一条原语言文字。人名、日期、否定词和地名完整，停顿前后顺序正确，不要求再点发送 | ✅ |
| [MOMO-US-303 AC#3](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 语音与键盘草稿分开。有效转写只发送一次，超限提示且不截断发送。原草稿和新增文字完整保留 | ✅ |
| [MOMO-US-303 AC#4](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 只提交一条完整转写，消息可查看识别文字和回听本次录音。播放进度不改变已显示的回复，录音结束后音轨已释放 | ⚠️（须签字） |
| [MOMO-US-303 AC#5](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 可随时取消，麦克风释放，录音丢弃。迟到授权不启动录音，迟到文字不发送、不改草稿、不触发回复或记忆 | ⚠️（须签字） |
| [MOMO-US-303 AC#6](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 原录音停止，未发片段和迟到结果丢弃。原内容不进入新会话、新模型、其他账号或新通话 | ⚠️（须签字） |
| [MOMO-US-303 AC#7](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 说明失败原因，释放麦克风，保留草稿，仍可打字发送。不自动重试或改用云端识别 | ⚠️（须签字） |
| [MOMO-US-303 AC#8](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 录音只在本机处理，已发送消息仅本页可回听，失效后旧地址不可用。录音和未发文字不持久化、不进日志或遥测。只有提交的文字进入输入检查、审核与记忆授权流程 | ⚠️（须签字） |
| [MOMO-US-303 AC#9](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 没有确认人声时不调用转写。没有有效文字时提示重录，原草稿不变，既不发空消息也不继续收音 | ⚠️（须签字） |
| [MOMO-US-304 AC#1](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 关闭或状态未知时不申请权限、不收音、不转写。接通前说明自动发送、接收方和误收音风险。接通后显示状态、静音和挂断入口。草稿不发送 | ⚠️（须签字） |
| [MOMO-US-304 AC#2](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 三条文字按发言顺序各发送一次，每轮可见已审文字回复。转写和等待回复期间仍能开口，第三轮后继续等待下一句 | ✅ |
| [MOMO-US-304 AC#3](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 短停时不发半句。最后一次停顿触发整句转写，只发一条，保留否定词、两座城市和末字 | ✅ |
| [MOMO-US-304 AC#4](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 无确认人声时不调用转写。空白结果不产生消息、回复或记忆，仍保持接通。下一段有效话语只发送一次 | ✅ |
| [MOMO-US-304 AC#5](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 不漏掉第二段，不颠倒次序，不重复提交。两段使用不同消息编号，已接收的消息按原会话顺序处理 | ✅ |
| [MOMO-US-304 AC#6](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 静音状态清晰可见，静音期间的声音和旧结果都不发送。恢复后仅新发言产生消息，静音期间的内容不会混入句首 | ⚠️（须签字） |
| [MOMO-US-304 AC#7](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 麦克风关闭，未提交内容作废，已发消息不撤回、不重发。重连不自动接通，仍可编辑原草稿 | ⚠️（须签字） |
| [MOMO-US-304 AC#8](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 仅浏览 B 时标记 A 通话中，语音只发往 A。新收音先结束旧通话。换接收方或失去权限时停止收音，旧结果不再发送，重新通话须主动接通 | ⚠️（须签字） |
| [MOMO-US-304 AC#9](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 结束连续聊天，释放麦克风并提示原因。失败内容不截断发送、不改投云端，原草稿和打字功能保留 | ⚠️（须签字） |
| [MOMO-US-304 AC#10](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 断线即挂断，提示核对状态。按原消息编号核实，已接收只显示一次，未确认不自动重发，后续积压内容不补发 | ✅ |
| [MOMO-US-304 AC#11](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 录音仅在本机处理，未发即弃，已发仅本页可回听。删除、退出或刷新后旧地址失效。录音与未发文字不持久化、不进日志或遥测。文字沿用打字的安全分流、审核和记忆授权 | ⚠️（须签字） |
| [MOMO-US-305 AC#1](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 第一轮不合成、不补播。第二轮显示首字后朗读一次，进度不回退，结束后显示全文。全程不申请麦克风权限 | ⚠️（须签字） |
| [MOMO-US-305 AC#2](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 仅已提交且仍可见的本人普通回复进入合成，重复请求合并。语气指令不出现在朗读正文中 | ⚠️（须签字） |
| [MOMO-US-305 AC#3](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 能听出从轻快转为温和，连续倾听和给建议时不恢复庆祝腔。音色始终一致，逐轮核对文字、当轮语气和实际听感 | ⚠️ |
| [MOMO-US-305 AC#4](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 30 条均先显示文字。提交至可播放 P95 ≤ 3 秒，发送至可播放 P95 ≤ 8 秒。出现缺测或超时则该批不通过 | ✅ |
| [MOMO-US-305 AC#5](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 至少 27/30 条获两人共同认可。认可要求语气贴合、声音自然连贯，内容无漏读、重复或改变原意的误读 | ⚠️ |
| [MOMO-US-305 AC#6](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 中止对应合成和播放，迟到片段不再响起。删除或撤权后用旧链接和回复编号均取不到音频 | ⚠️（须签字） |
| [MOMO-US-305 AC#7](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 提示朗读不可用，已显示的文字保留，仍可打字。没有自动重试、切换模型或改用云端合成 | ⚠️（须签字） |
| [MOMO-US-305 AC#8](stories/beta/MOMO-US-305-local-tts.md#验收标准) | 合成只在本机处理。只传当条回复及必要的音色、语气配置，不传用户原话或会话历史。服务不持久缓存音频，正文和音频不进日志或遥测 | ⚠️（须签字） |
| [MOMO-US-306 AC#1](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 默认关闭。两种输入均不登记或比对声纹，原有发送方式不变 | ⚠️（须签字） |
| [MOMO-US-306 AC#2](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 录入前说明用途、本机处理、清除时间和混说风险。显示录入进度和启用状态，登记语音不转写、不发送、不写入记忆 | ⚠️（须签字） |
| [MOMO-US-306 AC#3](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 无效片段不计数，提示重录。取消后释放麦克风，清除已录内容，不自动转入普通通话 | ⚠️（须签字） |
| [MOMO-US-306 AC#4](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 本人三条按序各发一次，沿用原有审核与记忆授权。旁人片段不进入转写，不触发消息、回复或记忆，通话保持接通 | ⚠️（须签字） |
| [MOMO-US-306 AC#5](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 本段不转写、不自动发送，提示重说。下一段验证通过后只发送新的一条，不拼入旧片段 | ⚠️（须签字） |
| [MOMO-US-306 AC#6](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 静音丢弃未提交片段，恢复后仍验证。其余操作结束本次通话，释放麦克风并清除声纹，迟到结果不得发送 | ⚠️（须签字） |
| [MOMO-US-306 AC#7](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 每路只使用对应账号、会话和本次通话的声纹。另一路不受挂断影响，重连需重新选择并登记，旧声纹不可用 | ⚠️（须签字） |
| [MOMO-US-306 AC#8](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 停止收音并提示原因，清除本次声纹，保留原草稿和打字功能。不得绕过验证发送、自动重试或改投云端 | ⚠️（须签字） |
| [MOMO-US-306 AC#9](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 登记录音、声纹向量和逐段分数仅在本机内存处理，不持久化、不进日志或遥测。聊天模型只收到正常聊天流程允许发送的文字 | ⚠️（须签字） |
| [MOMO-US-306 AC#10](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 入选模型两批均须本人放行至少 28/30，旁人单独发言误放行 0/30。短句、交叠和外放另报误发与漏发，标出混入旁人内容的轮次 | ⬜（须签字） |
| [MOMO-US-306 AC#11](stories/beta/MOMO-US-306-speaker-verification.md#验收标准) | 本机声纹验证耗时 P95 ≤ 100 毫秒。另报模型加载、首次验证和停声至发文耗时，超时或缺测不得剔除 | ⬜ |
| [MOMO-US-307 AC#1](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 仍按 306 过滤。未获授权或本人登记未完成时不记录或匹配旁人声纹。撤回后停止处理，迟到结果不产生候选、人物变更或新关联。旁人语音不发送 | ⚠️（须签字） |
| [MOMO-US-307 AC#2](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 只出现两项待确认声音，甲计两次、乙一次。每个新声音只提示一次，本人仍能继续聊 | ✅ |
| [MOMO-US-307 AC#3](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 不据此新建、覆盖或绑定声纹。旁人的话不转写、不补发、不触发回复或记忆提取 | ⚠️（须签字） |
| [MOMO-US-307 AC#4](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 再次出现不续期。到期前原账号可补认，到期即不可见、不可匹配、不可确认并清除特征。离线时到期须在下次读取前清理 | ⚠️（须签字） |
| [MOMO-US-307 AC#5](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 并列显示两个节点的称呼与关系，不预选。只关联所选人物编号一次，不新建、不合并。该节点显示「本机已关联声纹」 | ⚠️（须签字） |
| [MOMO-US-307 AC#6](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 取消不建人。确认后图谱只新增一位林悦和她与我的关系，同时关联声音。来源为用户手动确认，不伪造聊天消息 | ⚠️（须签字） |
| [MOMO-US-307 AC#7](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 唯一可靠匹配时显示林悦和关系，可从提示定位到图谱节点，不重复登记。结果有歧义时请用户核对，不自动选人或更新模板 | ⚠️（须签字） |
| [MOMO-US-307 AC#8](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 稍后处理保留原期限。忽略即清除候选。改绑经确认后只指向新节点。删除声纹保留人物，旧请求不能恢复关联 | ⚠️（须签字） |
| [MOMO-US-307 AC#9](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 改名同步显示。合并后须复核归属，冲突时暂停匹配。失效人物不再参与匹配，删除人物同时删除所关联声纹，旧版本写入无效 | ⚠️（须签字） |
| [MOMO-US-307 AC#10](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 账号和设备之间不能读取或套用声纹。仅可选本账号当前有效且已确认的人，不含宠物。关闭授权后停止记录和匹配，旧结果不得写回 | ⚠️（须签字） |
| [MOMO-US-307 AC#11](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 对应候选、特征和绑定立即不可用并清除。旧页面、旧任务及恢复不能重建。单独撤回声纹授权不删除原有人物，其他账号不受影响 | ⚠️（须签字） |
| [MOMO-US-307 AC#12](stories/beta/MOMO-US-307-speaker-identity.md#验收标准) | 只在本机加密保存必要的声纹特征、匿名候选编号、出现时间与次数、来源会话、到期时间及人物编号。声纹记录不保存姓名、关系、授权勾选状态、原始录音、转写或逐段分数，不进入聊天模型、遥测、日志、导出或备份 | ⚠️（须签字） |
