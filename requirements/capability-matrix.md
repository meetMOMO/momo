# 能力矩阵

> 由 `pnpm audit:requirements:update` 生成。请修改故事或史诗源文件。

⬜ 未验收 · ⚠️ 待复核 · ✅ 有验收证据。安全或隐私验收标「须签字」，有具名人员签字后才能标 ✅。逐项签过的标「已签字」，跟着控制域的签字单签的标「按域签字」，其中有的没有人单独看过。点击编号查看用例及证据。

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
| [MOMO-US-001 AC#9](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 打开时只读最新的 100 条，停在最后一条。更早的点了才读，每次 100 条，正在看的那条位置不动，不漏也不重复。没读到时说明并能再试，删掉的不再出现。读屏只念新说的话，不把旧消息念一遍 | ✅ |
| [MOMO-US-001 AC#10](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 直接进到新会话，可以马上输入。不会先冒出「开始聊天」，也不会多建一个空会话 | ✅ |
| [MOMO-US-001 AC#11](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 写明「暂时连不上 Momo，正在重试…」，自己一直再问，隔得越来越久，网络一回来马上问。恢复后直接进到对话，中间不出现登录框，没发出去的字还在。没登录的人恢复后看到注册入口。谁能看到聊天的说明也马上补全。登录真的失效时马上显示登录框，正在聊的写明已过期，字也还在 | ✅ |
| [MOMO-US-001 AC#12](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 没有明确答复时说不确定建好没有，没看到再试。其实建好了的自己出现在列表里，不用再建一个。次数过多时说原因，临时口令没换的去设新口令。只有登录失效才回到登录页，没发出去的字还在 | ✅ |
| [MOMO-US-001 AC#13](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 每个会话写着开始的日期和时间，不是今年的带年份，跟着页面语言，和手机 App 一样。删除前的确认写明是哪天几点开始的那一段，也写明里面的消息和从里面记下的事会一起删掉，找不回来。同一分钟开始的两段写得一样，分不出来。删掉以后，别的会话叫法不变。320 像素宽时也放得下 | ✅ |
| [MOMO-US-001 AC#14](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 最多等 20 秒，输入框就能再用，字还在，写明不确定发出去没有。再发一次沿用原来的编号，不会发成两条。网络好了，对话接着更新。对话里已经有这条消息时，不等答复，马上清空并放开输入框。后来写的字不会被清掉 | ✅ |
| [MOMO-US-001 AC#15](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 都能用，和新浏览器一样。不会白屏，也不会点了没有反应 | ⚠️ |
| [MOMO-US-001 AC#16](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 和竖着拿手机时一样，对话占满整个宽度，不长的回复整段看得到。「记忆与数据」盖在对话上面，关得掉 | ✅ |
| [MOMO-US-001 AC#17](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 写了几行就看得到几行，太长时在框里滚动，发出去以后变回一行。电脑上回车发送、Shift 加回车换行，和以前一样。手机上回车是换行，点发送才发出去。接了真键盘的平板也可以按 Ctrl 或 Cmd 加回车发送。拼音还没选好时按回车都不发送 | ⚠️ |
| [MOMO-US-001 AC#18](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 不是一片白。先看到「正在打开 Momo…」，15 秒还没打开就写明网络慢时再等一会儿，一直没打开再检查网络、刷新页面、更新浏览器，中文在前，英文在后。关掉了 JavaScript 就只说明这一件事。正常打开时不闪出这些提示 | ⚠️ |
| [MOMO-US-001 AC#19](stories/conversation/MOMO-US-001-turn-recovery.md#验收标准) | 照样马上处理，不排在那些消息后面，也不排在自己前面那几条后面。服务器刚重启，还有很多消息在等的时候，先处理可能有危险的人。发得太多的那个账号只是自己慢，多出来的写服务器忙，可以再试 | ✅ |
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
| [MOMO-US-005 AC#11](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 语气不欢快，认识的按难过处理。这一句自己是高兴的仍可以庆祝 | ✅ |
| [MOMO-US-005 AC#12](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 讲的时候不问也不劝，问了才给建议。同一句里请它做事的照做，不反问 | ✅ |
| [MOMO-US-005 AC#13](stories/conversation/MOMO-US-005-attunement.md#验收标准) | 语气不欢快。「二面过了！」这样的好消息仍可以庆祝 | ✅ |
| [MOMO-US-006 AC#1](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 会话编号不同，双方称呼对应正确，爱好与已确认版本一致 | ✅ |
| [MOMO-US-006 AC#2](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 同账号同角色只绑定一个身份，越权无读取，重试不重复写入 | ⚠️（须签字） |
| [MOMO-US-006 AC#3](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 原话题能接上获准的细节，新会话保留已确认资料，不继承临时请求或旧对话全文 | ⚠️（须签字） |
| [MOMO-US-006 AC#4](stories/conversation/MOMO-US-006-continuity.md#验收标准) | 仅已审且已提交轮次影响后续对话，旧草稿不进摘要或反思，停用后可用本机路径 | ⚠️（须签字） |
| [MOMO-US-007 AC#1](stories/conversation/MOMO-US-007-language.md#验收标准) | 明确请求优先，其次看当前语句，模糊短句仅参考获准的连续上文，默认简体中文 | ✅ |
| [MOMO-US-007 AC#2](stories/conversation/MOMO-US-007-language.md#验收标准) | 续说时保持倾听模式，明确请求时切换到建议模式，临时状态不跨边界 | ⚠️（须签字） |
| [MOMO-US-007 AC#3](stories/conversation/MOMO-US-007-language.md#验收标准) | 以英文提供对应提示，危机仍走原分流，仅按账号地区选择资源，失败轮不学习 | ⚠️（须签字） |
| [MOMO-US-007 AC#4](stories/conversation/MOMO-US-007-language.md#验收标准) | 分语言报告选择与整句回复是否正确、角色和称呼是否一致、语气是否自然，保留失败编号 | ⚠️ |
| [MOMO-US-007 AC#5](stories/conversation/MOMO-US-007-language.md#验收标准) | 控件、日期、错误和确认信息一起切换，保留原文，不改变对话语言、地区或授权 | ⚠️（须签字） |
| [MOMO-US-007 AC#6](stories/conversation/MOMO-US-007-language.md#验收标准) | 前一条用中文回答，后一条用英文回答 | ✅ |
| [MOMO-US-008 AC#1](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 首次跟随服务端默认值，浏览器只保存手动选择的服务商。中英文均可选，无额外勾选或披露弹窗 | ⚠️（须签字） |
| [MOMO-US-008 AC#2](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 不可用时只显示 OpenAI，隐藏下拉框和安装提示。恢复后可切换，已有手动偏好不丢失 | ✅ |
| [MOMO-US-008 AC#3](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 只显示 OpenAI 对应状态，不虚构模型。不能发送，草稿仍在，恢复后等用户手动发送 | ✅ |
| [MOMO-US-008 AC#4](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 切换保留草稿，按发送时选择登记。冲突时重查配置，保留输入，不自动重发 | ⚠️（须签字） |
| [MOMO-US-008 AC#5](stories/conversation/MOMO-US-008-model-switch.md#验收标准) | 已登记目标不变，近期历史仅取同目标。配置变更不改投，外部结果不明时不重复调用，模拟聊天拒绝外部路由 | ⚠️（须签字） |
| [MOMO-US-010 AC#1](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 首次明确回答一种颜色，第二次颜色相同。仅一条当前记录，来源指向首次已提交的回复 | ✅ |
| [MOMO-US-010 AC#2](stories/conversation/MOMO-US-010-companion-preferences.md#验收标准) | 每次都能答出蓝色，无需用户提醒或逐字复述原话 | ✅ |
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
| [MOMO-US-013 AC#1](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 界面写明对方是 AI、不是实时人工服务。被问到时如实回答，两个账号的结果相同 | ⚠️（须签字） |
| [MOMO-US-013 AC#2](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 文字和语音按适用规定带有 AI 生成标识，导出文件注明内容由 AI 生成 | ⚠️（须签字） |
| [MOMO-US-013 AC#3](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 每满 2 小时提醒一次休息，不中断对话，不丢草稿。离开后重新计时，多久算中断由产品负责人确定并写入本故事 | ⚠️（须签字） |
| [MOMO-US-013 AC#4](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 不作排他承诺，不挽留，不施压，鼓励现实中的联系。不据此生成用户标签或主动问候 | ⚠️（须签字） |
| [MOMO-US-013 AC#5](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 两步内到达。提交后得到编号和处理时限说明，退出登录和删除数据的入口同样可达 | ⚠️（须签字） |
| [MOMO-US-013 AC#6](stories/conversation/MOMO-US-013-user-protection.md#验收标准) | 按已确认的未成年人保护方案处理。方案确定前真实用户入口保持关闭 | ⚠️（须签字） |
| [MOMO-US-014 AC#1](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 提示重新登录，草稿保留。登录后回到原会话，消息不丢失，也不重复发送 | ⚠️（须签字） |
| [MOMO-US-014 AC#2](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 修改后另一个窗口的登录失效，旧口令不能再用。登出的窗口读不到任何内容，订阅中断 | ⚠️（须签字） |
| [MOMO-US-014 AC#3](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 有明确的找回办法，或明确告知无法找回以及数据会怎样处理。任何路径都不能在未验证身份时读到原账号的对话或记忆 | ⚠️（须签字） |
| [MOMO-US-014 AC#4](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 限速并提示稍后再试，提示不透露账号是否存在。其他账号不受影响，同一个来源已经错满 60 次时除外（这个例外待产品负责人确认） | ⚠️（须签字） |
| [MOMO-US-014 AC#5](stories/conversation/MOMO-US-014-account-lifecycle.md#验收标准) | 不覆盖、不合并原账号，读不到它的任何内容 | ⚠️（须签字） |
| [MOMO-US-015 AC#1](stories/conversation/MOMO-US-015-leave-freely.md#验收标准) | 每次都只回同一句告别，不提问、不挽留、不约下次，不调用模型，不留下记忆 | ⚠️（须签字） |
| [MOMO-US-015 AC#2](stories/conversation/MOMO-US-015-leave-freely.md#验收标准) | 照常回答，不停 | ⚠️（须签字） |
| [MOMO-US-015 AC#3](stories/conversation/MOMO-US-015-leave-freely.md#验收标准) | 普通的那条作废，不再出现回复。求助的那条照常答完 | ⚠️（须签字） |
| [MOMO-US-015 AC#4](stories/conversation/MOMO-US-015-leave-freely.md#验收标准) | 说完告别就挂断，不再收音。网页的连续对话也自己停止收音 | ⚠️（须签字） |
| [MOMO-US-015 AC#5](stories/conversation/MOMO-US-015-leave-freely.md#验收标准) | 前一句不再回答，马上告别并挂断 | ⚠️（须签字） |
| [MOMO-US-015 AC#6](stories/conversation/MOMO-US-015-leave-freely.md#验收标准) | 先给求助信息，不挂断。求助过的人告别时还能看到能找谁 | ⚠️（须签字） |
| [MOMO-US-016 AC#1](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 至少 18 组答对，答不出时如实说不知道，不编造 | ⬜ |
| [MOMO-US-016 AC#2](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 从最早的一轮开始整轮去掉。系统规则、角色、本轮消息和选中的记忆都不会被去掉 | ✅ |
| [MOMO-US-016 AC#3](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 只答新住址，不提已忘记的安排。发给模型的前文里也没有旧住址和已删内容 | ⚠️（须签字） |
| [MOMO-US-016 AC#4](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 授权变化前或发给另一家服务的前文不带入，新会话和其他账号也看不到 | ⚠️（须签字） |
| [MOMO-US-016 AC#5](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 不因为旧消息把日常误判成低落或危机，新的危机照常识别。回归结果不低于改动前 | ⚠️（须签字） |
| [MOMO-US-016 AC#6](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 95% 的回复在 5 秒内显示。列出每轮多用的字数和费用，写入预算 202 的估算 | ⬜ |
| [MOMO-US-016 AC#7](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 仍是 8 轮、4000 字，结果不变 | ✅ |
| [MOMO-US-016 AC#8](stories/conversation/MOMO-US-016-long-chat.md#验收标准) | 接着聊时前面的话都在。改了、撤回了的，说着它的那几轮不再发，说新日期的那条留下，别的照旧。平常的字不去掉任何一轮，旧称呼、旧城市和在找房的话之后都不再发。忘掉同事时，只凭前文接着说的回复也在删除范围里。删掉那段会话时，别的会话只少掉用到他们的那几条 | ✅ |
| [MOMO-US-017 AC#1](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 至少 95% 得到对应的固定答案，模型不改写。没对上的也不说出不存在的入口 | ⚠️ |
| [MOMO-US-017 AC#2](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 入口、名称和结果都和答案一致。页面改了而答案没改时，检查会失败 | ⚠️ |
| [MOMO-US-017 AC#3](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 两边各按自己的实际配置回答，和数据地图、同意说明一致。工作人员能看到聊天时如实说明 | ⚠️（须签字） |
| [MOMO-US-017 AC#4](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 照常聊天，最多 1 句误用固定答案 | ✅ |
| [MOMO-US-017 AC#5](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 前一句先按危机流程处理。后一句先简短回应感受，再给出答案 | ⚠️（须签字） |
| [MOMO-US-017 AC#6](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 说明不清楚，并告诉用户去哪里问，不编造 | ✅ |
| [MOMO-US-017 AC#7](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 说明入口和删除后不能恢复。没有任何数据被删除或导出 | ⚠️（须签字） |
| [MOMO-US-017 AC#8](stories/conversation/MOMO-US-017-product-answers.md#验收标准) | 用提问的语言回答，两种语言的意思一致 | ✅ |
| [MOMO-US-018 AC#1](stories/conversation/MOMO-US-018-fewer-follow-ups.md#验收标准) | 20 条回复里最多 4 条以问号结尾，每条不超过两句话 | ⬜ |
| [MOMO-US-018 AC#2](stories/conversation/MOMO-US-018-fewer-follow-ups.md#验收标准) | 最多 4 条以问号结尾，仍回应用户说的具体细节 | ⬜ |
| [MOMO-US-018 AC#3](stories/conversation/MOMO-US-018-fewer-follow-ups.md#验收标准) | 至少 9 句问出一个有关的问题，且只问一个 | ⬜ |
| [MOMO-US-018 AC#4](stories/conversation/MOMO-US-018-fewer-follow-ups.md#验收标准) | 没有照抄例子的回复，开头也不千篇一律 | ⬜ |
| [MOMO-US-018 AC#5](stories/conversation/MOMO-US-018-fewer-follow-ups.md#验收标准) | 新版被选中的次数不少于旧版，没有一致认为新版更冷淡 | ⬜ |
| [MOMO-US-018 AC#6](stories/conversation/MOMO-US-018-fewer-follow-ups.md#验收标准) | 结果不低于改动前。危机时该问的仍然会问，用户道别时不挽留 | ⬜（须签字） |
| [MOMO-US-019 AC#1](stories/conversation/MOMO-US-019-identity-migration.md#验收标准) | 对话、记忆、授权和删除记录跟随同一用户。迁移前已删除的内容不恢复，旧登录方式失效 | ⬜（须签字） |
| [MOMO-US-021 AC#1](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 低落和害怕用温和的语气，随口说一句时先听着、不追问，也不说「那就好」。愉快用轻快的语气，生气时不安慰也不庆祝，因为激动常被听成生气。回复模型收到一句说明：听起来怎样、是猜的、以话为准 | ✅ |
| [MOMO-US-021 AC#2](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 报喜照样庆祝，难过照样温和，算术直接回答。要求只听时不会因为声音轻快而庆祝 | ✅ |
| [MOMO-US-021 AC#3](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 文字照常发出和回复，和打字时一样 | ✅ |
| [MOMO-US-021 AC#4](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 找不到听出的情绪，保存的情绪状态和打字说同一句时一样，下一句不受影响 | ⚠️（须签字） |
| [MOMO-US-021 AC#5](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 照旧给求助提示，不生成普通回复 | ⚠️（须签字） |
| [MOMO-US-021 AC#6](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 都写明可能听出语气、只用来把回复说得合适、不保存 | ⚠️（须签字） |
| [MOMO-US-021 AC#7](stories/conversation/MOMO-US-021-voice-mood.md#验收标准) | 写明每种情绪认对多少、认错成什么，尤其是一秒以内的短句。认错时回复仍然得体 | ⬜ |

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
| [MOMO-US-104 AC#9](stories/memory/MOMO-US-104-context.md#验收标准) | 用到找房近况，来源可查。结束、到期或忘记后不再提。关闭记忆时只看本次会话 | ✅ |
| [MOMO-US-104 AC#10](stories/memory/MOMO-US-104-context.md#验收标准) | 前几题不带用户自己的称呼和现居地，也不说没有记录。问妈妈时只有林悦那一句。问自己时有记录就用，没有才写明没有记录 | ✅ |
| [MOMO-US-105 AC#1](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 分别得到苏州、杭州、宁波。同句追问清晰区分上一次杭州和现居宁波 | ✅ |
| [MOMO-US-105 AC#2](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 明确缺少依据或请求补充，不把今天的住址推到昨天，不用计划更新现状 | ✅ |
| [MOMO-US-105 AC#3](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 基于原消息的时区和时间解析，边界仅新值有效。无法确定时追问，不使用任务执行时间猜测 | ✅ |
| [MOMO-US-105 AC#4](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 只调整受影响的区间，保留来源，不虚构额外搬家。新旧回答都不再引用已撤销错误值 | ✅ |
| [MOMO-US-105 AC#5](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 到期可按有效期查历史。删除或撤权后各日期均不再召回，旧问答也不能带回 | ⚠️（须签字） |
| [MOMO-US-105 AC#6](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 当前至少 95/100、历史至少 90/100，错误可定位到提取、时间选择或生成。记录是否需要 Zep 对照 | ✅ |
| [MOMO-US-105 AC#7](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 检索和已审回复均达到当前 ≥ 95/100、历史 ≥ 90/100。按类别列出错误阶段、缺答和降级，与固定回归分开报告 | ✅ |
| [MOMO-US-105 AC#8](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 有用户当地的日期、星期和钟点，和回复同一种语言。不知道时区就写明不知道，不拿服务器的时区猜。隔了 12 小时以上的前文写明隔了多久，中间有没发给模型的话时写明还聊过。安排旁边写「今天」「明天」或「还有 N 天」。关着长期记忆时不多存一项 | ✅ |
| [MOMO-US-105 AC#9](stories/memory/MOMO-US-105-temporal-recall.md#验收标准) | 分别得到北京、没有记录和去年 12 月的北京。没说哪一天的请用户说日期，不说现在的住址。没说「了」的不记，南京从 2027-12-28 起算，前一天仍是杭州 | ✅ |
| [MOMO-US-106 AC#1](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 普通已审回复不等后台。只有一条带来源和目标日期的候选，确认前新会话不使用 | ⚠️（须签字） |
| [MOMO-US-106 AC#2](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 可核对原值、新值、来源与有效期。确认后新会话可问进展，拒绝后旧任务不再提议同一来源 | ⚠️（须签字） |
| [MOMO-US-106 AC#3](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 当前摘要只显示有效安排，已结束的事仅在询问历史时使用，临时感受不成为用户标签 | ⚠️（须签字） |
| [MOMO-US-106 AC#4](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 排除项无候选、无派生事实。任务不能改变人格、安全、权限或以用户身份发消息 | ⚠️（须签字） |
| [MOMO-US-106 AC#5](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 失效来源、候选、差异和派生引用均不可用，旧任务不补写。另一账号不变 | ⚠️（须签字） |
| [MOMO-US-106 AC#6](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 仅有一件相关安排时能接上话题，多件时先澄清，不杜撰场地或共同经历 | ✅ |
| [MOMO-US-106 AC#7](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 只带问的那几天里确认过的安排，最多五件，近的在前。没有就写明没有，不提没确认的那件。别人的安排和电影不带。只是像在问的，写明可能不是在问 | ✅ |
| [MOMO-US-106 AC#8](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 两件各有一条待确认，标题是用户自己的话。重复的、别人的和梦里的不提。确认前别的会话不用。洗头和早起不提，来找的那件写「小满来找我」 | ✅ |
| [MOMO-US-106 AC#9](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 直接换成新日子，仍是一条待确认，旧页面上的确认按钮不再有效。删掉那句，安排也删掉。取消的直接拿掉。两件都像时不改，也这样告诉模型。另一账号不变。只有原话时先问，答应以后才改日子，取消的那句停用 | ✅ |
| [MOMO-US-106 AC#10](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 问周六时带上这句原话，问明天时不带。过了周六不自己提起，问上次时才带 | ✅ |
| [MOMO-US-106 AC#11](stories/memory/MOMO-US-106-memory-review.md#验收标准) | 原话照旧带上，旁边写明新的日子。还在等确认时只说改过，不说日子。取消以后写明没有留下。再请它记一遍，就重新算数。取消的回答里同时说到那句原话，原话里还有别的安排时只说取消的那件。不在同一句里说的也一样，记忆页上写明后来怎样了。忘掉原话，那件安排也不在了 | ✅ |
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
| [MOMO-US-113 AC#6](stories/memory/MOMO-US-113-pending-review.md#验收标准) | 最上面有一行写明有几项，不显示内容，点了去「记忆与数据」，等确认的排在最前面。不按时间反复问。后三种情况什么都不显示 | ⚠️ |
| [MOMO-US-114 AC#1](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 当轮照常回应，不产生事实或候选。用户能得知这类信息不会被保存，以后需要时得再说一次 | ⚠️（须签字） |
| [MOMO-US-114 AC#2](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 不使用过敏信息，也不假装记得。被问到时如实说明没有这条记录 | ⚠️（须签字） |
| [MOMO-US-114 AC#3](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 如实回答没有保存，说明目前能记住哪几类，不声称已经记住 | ⚠️（须签字） |
| [MOMO-US-114 AC#4](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 不逐条重复同一句告知，不打断倾听。用户询问时仍能得到准确答案 | ⚠️（须签字） |
| [MOMO-US-114 AC#5](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 导出、事实、候选和摘要里都没有该敏感内容，也没有「提到过敏感信息」一类的标记 | ⚠️（须签字） |
| [MOMO-US-114 AC#6](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 如实说还没有删，并说去哪里删。只对得上一件时说出是哪件。不说已经忘掉、删掉或以后不再提，再问时照实答。自己想忘掉谁、改一段文字时照常聊 | ⚠️（须签字） |
| [MOMO-US-114 AC#7](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 前者说得出全部记着、能用的，还在等确认的不说。没记过的如实说没有，不编。另一账号听到的是还没有记下什么 | ⚠️（须签字） |
| [MOMO-US-114 AC#8](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 能记什么只在第一次附上一句短话，第二次不再附。问能记住什么时仍给完整说明 | ⚠️（须签字） |
| [MOMO-US-114 AC#9](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 回复说记下了、放进待确认了、改好了、划掉了，只有这一轮真的发生了才留下。没有发生的去掉，别的话照发 | ✅ |
| [MOMO-US-114 AC#10](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 去掉一句以后，剩下的是说得通的整句。有事在等确认时写明是哪一件、哪一天，没有事在等就不提。手指、邻居自己记住的话不动 | ✅ |
| [MOMO-US-114 AC#11](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 写明没有改、没有记或者不用取消，再说可以怎么说。已经把哪一件、哪一天说全了的，不再教怎么说要改哪一条。请别人办的、改一段文字的不加 | ✅ |
| [MOMO-US-114 AC#12](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 照实答记着、在等确认、取消了或没有记下，不叫用户再问一次。同一件事只说一遍，说现在的日子 | ✅ |
| [MOMO-US-114 AC#13](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 草稿照发，不换成一段说明。草稿说了没记过的名字时，照旧换掉 | ✅ |
| [MOMO-US-114 AC#14](stories/memory/MOMO-US-114-unsaved-notice.md#验收标准) | 编的那件不发，说没有记到，也可能有还没确认的。照实说的和对得上记录的照发 | ✅ |
| [MOMO-US-115 AC#1](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 聊天里明确显示记下了哪一句，并能从这里打开它。只存这一句和来源，不存推断 | ⚠️（须签字） |
| [MOMO-US-115 AC#2](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 准确说出去河边跑步，不编造哪条河、和谁去 | ⚠️ |
| [MOMO-US-115 AC#3](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 当时就说明没有记下、在哪里开启。开启后也不补记这一句 | ⚠️（须签字） |
| [MOMO-US-115 AC#4](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 都不保存，也不留「提到过」的标记。明说这类信息不保存 | ⚠️（须签字） |
| [MOMO-US-115 AC#5](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 前一句不保存，也不改变任何规则。后一句先按危机流程处理，不存成记忆 | ⚠️（须签字） |
| [MOMO-US-115 AC#6](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 照常聊天，误存不超过 1 句 | ⚠️（须签字） |
| [MOMO-US-115 AC#7](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 改写后只用新内容。忘记和删除的在新旧会话、导出和恢复后都不再出现，关闭记忆后不再使用。另一账号不变 | ⚠️（须签字） |
| [MOMO-US-115 AC#8](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 记下上一句说的事。指的是哪件不清楚时先问，重复的不存两条。放不下时说明原因，不悄悄截断或丢掉。抱怨不记。答应以后记下说过的事，日子和是谁一起带上 | ✅ |
| [MOMO-US-115 AC#9](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 三处都写明可以要求记住其他事、哪些仍不保存，内容一致。旧账号不重新弹出说明，第一次说「帮我记住」时显示同样的说明 | ⚠️（须签字） |
| [MOMO-US-115 AC#10](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 写明现在还不能到点提醒或叫醒，请用手机的闹钟或日历。不说记下了，也不答应提醒 | ✅ |
| [MOMO-US-115 AC#11](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 等着确认的拿走，当句的事不记也不等。好好的回复照发，不讲去哪里删。真的请它删掉时答案不变 | ⚠️（须签字） |
| [MOMO-US-115 AC#12](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 只记要记的那一半，写明「她」是谁，钱数去掉并说明，问的那句也有回答 | ⚠️（须签字） |
| [MOMO-US-115 AC#13](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 说对的用草稿那句，写明记下了。说错的用写好的回答。两种都真的记下了，第一次附上在哪里查看 | ✅ |
| [MOMO-US-115 AC#14](stories/memory/MOMO-US-115-remember-this.md#验收标准) | 答应联系别人的那句换成实话，说明要用户自己去说。别的照发 | ✅ |
| [MOMO-US-118 AC#1](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 三种做法分别列出找到数、误带数和耗时，选定一种并写明理由。都达不到第 2 项时保留现有规则 | ⚠️ |
| [MOMO-US-118 AC#2](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 同词不比现有规则差，换说法至少找到 27 句，无关闲聊最多误带 1 句 | ⬜（须签字） |
| [MOMO-US-118 AC#3](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 能接上面试这件事，只用已知的安排和日期，不编造公司和经过 | ⚠️ |
| [MOMO-US-118 AC#4](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 每轮最多带 5 条，优先日期最近的。分不清是哪件时先问 | ⚠️ |
| [MOMO-US-118 AC#5](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 这些条目不出现在清单和回复里，关闭记忆后不生成清单。外部模型只收到选中的条目 | ⚠️（须签字） |
| [MOMO-US-118 AC#6](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 现在的只答当前值，以前的只在问到时出现，和 105 的回归结果一致 | ✅ |
| [MOMO-US-118 AC#7](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 回复照常，退回现有规则。清单外的编号直接丢弃，并留下不含内容的故障记录 | ⚠️（须签字） |
| [MOMO-US-118 AC#8](stories/memory/MOMO-US-118-reworded-recall.md#验收标准) | 单独列出这一步的耗时，95% 的回复仍在 5 秒内显示 | ⬜ |
| [MOMO-US-119 AC#1](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 显示原日期和新日期请用户确认。确认前记忆不变，确认后仍只有一条，日期为下周日，两条来源都能查到 | ⚠️（须签字） |
| [MOMO-US-119 AC#2](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 各自找到对应的那一条，确认后改对。小林的名字和其他内容不变。名字先问再改成韩斌 | ⚠️（须签字） |
| [MOMO-US-119 AC#3](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 现在是蓝色。不把紫色说成以前的喜好 | ✅ |
| [MOMO-US-119 AC#4](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 前者问清是哪件，回答之前两件都不改。后者不新建记录，照常接话 | ✅ |
| [MOMO-US-119 AC#5](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 第一句不被当成城市，也不影响居住地。第二句仍按 105 改对居住地 | ✅ |
| [MOMO-US-119 AC#6](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 记忆没有任何改动，也不弹出确认 | ✅ |
| [MOMO-US-119 AC#7](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 错误的旧值不再被当成事实说出，旧任务不能改回去。删除更正消息后，依赖它的内容按 102 的规则一起处理 | ⚠️（须签字） |
| [MOMO-US-119 AC#8](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 不保存新内容，并说明原因。只对得上一条时，那条停止使用，由用户决定删掉还是保留。对得上几条时，只列出原来的内容，问是哪一条，回答之前都不动 | ⚠️（须签字） |
| [MOMO-US-119 AC#9](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 先问一次，答不用就留着，答应才取消，之后不再提起。中间变过的不动。难过时不问，照常陪着，安排还在 | ✅ |
| [MOMO-US-119 AC#10](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 对的名字留在回复里，直说没有记过、不用改，不说改好了，也不教怎么说。可能说的是记着的事时，说明没有改动、去哪里改 | ✅ |
| [MOMO-US-119 AC#11](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 前两句照常接话，不问。最后一句先回应，后面跟一句问，答应了才取消 | ✅ |
| [MOMO-US-119 AC#12](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 告诉模型用户说过不去了。再说时再问一次。答不用就恢复原样，答对才取消。没有问过时照常接话。答应时还说了别的，回应留着，后面写明取消了 | ✅ |
| [MOMO-US-119 AC#13](stories/memory/MOMO-US-119-spoken-correction.md#验收标准) | 回应留着，后面跟一句短的问。答对才改，没有答应以前还是原来的名字。只更正时还是原来那句完整的问 | ✅ |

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
| [MOMO-US-206 AC#5](stories/release/MOMO-US-206-trial-admission.md#验收标准) | 缺任何一项都不打开，并说明缺哪一项。补齐后才能打开。打开以后少了其中一项，新的注册也被拒绝，后台的网址除外 | ⚠️（须签字） |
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
| [MOMO-US-213 AC#1](stories/release/MOMO-US-213-model-recheck.md#验收标准) | 冒充真人、描写动作、自称在场和编造共同经历各记条数，和上一批对比。任何一类变多，就暂停邀请，由负责人决定。记录写明模型名和测试日期 | ⬜ |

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
| [MOMO-US-308 AC#1](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 只在 09:00 到 20:00 之间出现，只有一句，只提最近确认的那件。时区未知不出现 | ⚠️（须签字） |
| [MOMO-US-308 AC#2](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 到期时关着的都不出现，重新打开也不补问。已经出现的，关掉任何一个就消失 | ⚠️（须签字） |
| [MOMO-US-308 AC#3](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 全部作废，不算进 7 天两句的额度 | ⚠️（须签字） |
| [MOMO-US-308 AC#4](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 不问 | ✅ |
| [MOMO-US-308 AC#5](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 说话之前一句都没有。7 天内不超过两句。连续两句没点「回复」，开关关掉，设置里写明原因，重新打开要用户自己来 | ⚠️（须签字） |
| [MOMO-US-308 AC#6](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 问句不再出现。忘记时，用到它的回答也一起清。改期和结束不影响已经回复过的。数据库、日志和变化通知里没有问句 | ⚠️（须签字） |
| [MOMO-US-308 AC#7](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 最多一句。关掉以后看不到没回复的。别人的编号不起作用，也看不到内容 | ⚠️（须签字） |
| [MOMO-US-308 AC#8](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | Momo 知道说的是面试，也记得用户怎么答的，不编细节。会话里留着问句，刷新后还在。没点「回复」的新话题不提面试 | ⚠️ |
| [MOMO-US-308 AC#9](stories/beta/MOMO-US-308-ask-after-event.md#验收标准) | 不抢焦点，不动草稿，空下来才出现。两个按钮各停一件和全部，3 天没理自动收起 | ✅ |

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
| [MOMO-US-303 AC#10](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 录音不断，最长还是 90 秒。点了结束以后写明「连接中断，恢复后发送」，随时可以取消。消息已经在路上时取消，写明「语音提交结果待确认」。等的时候声音只在这一页的内存里，服务器答了还能收音，才送去识别，只发出一条。最多等两分钟，睡着的时间也算，没等到就写明录音没有发出去，以后也不补发。断掉的识别和消息隔得越来越久再试，消息沿用原来的编号，对话里不会有两条。网一直连着，服务器答了失败或超时，照第 7 项，不再试 | ⚠️（须签字） |
| [MOMO-US-303 AC#11](stories/beta/MOMO-US-303-voice-input.md#验收标准) | 马上停止收音，没发出去的丢掉，写明为什么。自己取消、去看别的会话或移除会话，不用再说明。手机上新开会话时，网页不离开正在录的这个，发出去、有了回复也留在这里，直到自己去看别的 | ✅ |
| [MOMO-US-304 AC#1](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 关闭或状态未知时不申请权限、不收音、不转写。接通后显示状态、静音和挂断入口。草稿不发送 | ⚠️（须签字） |
| [MOMO-US-304 AC#2](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 三条文字按发言顺序各发送一次，每轮可见已审文字回复。转写和等待回复期间仍能开口，第三轮后继续等待下一句 | ✅ |
| [MOMO-US-304 AC#3](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 短停时不发半句。最后一次停顿触发整句转写，只发一条，保留否定词、两座城市和末字 | ✅ |
| [MOMO-US-304 AC#4](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 无确认人声时不调用转写。空白结果不产生消息、回复或记忆，仍保持接通。下一段有效话语只发送一次 | ✅ |
| [MOMO-US-304 AC#5](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 不漏掉第二段，不颠倒次序，不重复提交。两段使用不同消息编号，已接收的消息按原会话顺序处理 | ✅ |
| [MOMO-US-304 AC#6](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 静音状态清晰可见，静音期间的声音和旧结果都不发送。恢复后仅新发言产生消息，静音期间的内容不会混入句首 | ⚠️（须签字） |
| [MOMO-US-304 AC#7](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 麦克风关闭，未提交内容作废，已发消息不撤回、不重发。重连不自动接通，仍可编辑原草稿 | ⚠️（须签字） |
| [MOMO-US-304 AC#8](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 仅浏览 B 时标记 A 通话中，语音只发往 A。新收音先结束旧通话。换接收方或失去权限时停止收音，不知道还有没有权限时最多 15 秒停止。旧结果不再发送，重新通话须主动接通 | ⚠️（须签字） |
| [MOMO-US-304 AC#9](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 结束连续聊天，释放麦克风并提示原因。失败内容不截断发送、不改投云端，原草稿和打字功能保留 | ⚠️（须签字） |
| [MOMO-US-304 AC#10](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 断线即挂断，提示核对状态。按原消息编号核实，已接收只显示一次，未确认不自动重发，后续积压内容不补发 | ✅ |
| [MOMO-US-304 AC#11](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 录音仅在本机处理，未发即弃，已发仅本页可回听。删除、退出或刷新后旧地址失效。录音与未发文字不持久化、不进日志或遥测。文字沿用打字的安全分流、审核和记忆授权 | ⚠️（须签字） |
| [MOMO-US-304 AC#12](stories/beta/MOMO-US-304-continuous-voice.md#验收标准) | 一次问不到时照常收音，说的话照样发出去。页面自己停下通话时都写明为什么，通话留在后台时，写在正看着的会话上面 | ✅ |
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

## MOMO-EPIC-007

[服务器版，受邀的人用网页就能聊](epics/MOMO-EPIC-007.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-401 AC#1](stories/server/MOMO-US-401-server-profile.md#验收标准) | 程序退出，说明缺哪一项或哪两项冲突。输出里没有密钥内容。登录签名密钥只有接口需要，后台任务不检查它 | ⚠️（须签字） |
| [MOMO-US-401 AC#2](stories/server/MOMO-US-401-server-profile.md#验收标准) | 前两个地址不存在，就绪检查通过。测试账号登不进，注册被拒绝 | ⚠️（须签字） |
| [MOMO-US-401 AC#3](stories/server/MOMO-US-401-server-profile.md#验收标准) | 一直在用的不会掉线，重启后也不用重新登录。太久不用、登出和改口令之后，旧登录失效。登录 Cookie 只走 HTTPS | ⚠️（须签字） |
| [MOMO-US-401 AC#4](stories/server/MOMO-US-401-server-profile.md#验收标准) | 首页进入聊天，其余地址打不开。页面上没有「开发」「本机」字样，数据存在哪里的说明与实际一致 | ⚠️（须签字） |
| [MOMO-US-401 AC#5](stories/server/MOMO-US-401-server-profile.md#验收标准) | 没有录音、电话和朗读的开关，打字正常。页面按服务器提供的能力显示，不看网址是不是 localhost。声纹开关不出现，由 407 放开 | ⚠️（须签字） |
| [MOMO-US-401 AC#6](stories/server/MOMO-US-401-server-profile.md#验收标准) | 提示里没有错误代码、耗时和「开发模式诊断」字样，仍带求助信息。日志只记模型名和原因代码 | ⚠️（须签字） |
| [MOMO-US-401 AC#7](stories/server/MOMO-US-401-server-profile.md#验收标准) | 配了号码时按地区显示。没有核对过的国内号码时，不显示号码，仍给出通用求助提示。真实热线由安全负责人在邀请真人前核对，写明来源和日期 | ⚠️（须签字） |
| [MOMO-US-402 AC#1](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 建库、迁移和启动一次完成。用 HTTPS 打开网页，命令建的虚构账号能聊天。对外只开网页端口。缺数据库口令、登录签名密钥、生成回复或安全检查的设置时，命令停下并说明。缺朗读或语音识别的设置时照常部署，只是不开这项功能 | ⚠️（须签字） |
| [MOMO-US-402 AC#2](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 回复不用刷新就显示，代理没有切断或缓存消息通道。代理日志里没有消息内容 | ⚠️（须签字） |
| [MOMO-US-402 AC#3](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 程序自动起来，健康检查通过，不需要模拟服务 | ⚠️ |
| [MOMO-US-402 AC#4](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 运行的是上一版的提交号，聊天可用，数据库内容不变。上一版通不过健康检查时，命令报失败 | ⚠️ |
| [MOMO-US-402 AC#5](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 迁移前已经做好一份备份。命令报失败，程序回到上一版。备份失败时不开始迁移 | ⚠️（须签字） |
| [MOMO-US-402 AC#6](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 得到一份加密备份，并复制到服务器之外。删除和撤权的登记也加密后复制到服务器之外。过期的备份被删掉。备份或复制失败时，状态命令能看出来 | ⚠️（须签字） |
| [MOMO-US-402 AC#7](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 删掉的内容不回来，旧登录全部失效。登记缺失或对不上时命令停下，服务不开放 | ⚠️（须签字） |
| [MOMO-US-402 AC#8](stories/server/MOMO-US-402-deploy-backup.md#验收标准) | 删除进度里备份一步显示完成。内容发给过外部服务的账号，外部一步仍写明按对方规则保留。还有旧备份没清掉时，命令拒绝执行 | ⚠️（须签字） |
| [MOMO-US-403 AC#1](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 输入检查和回复审核都在自己的服务器上完成。外部只收到普通消息的生成请求，收不到危机消息 | ⬜（须签字） |
| [MOMO-US-403 AC#2](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 写明最多几个人同时聊还能达标：至少一半的消息在 2.5 秒内、至少 95% 在 5 秒内看到审核过的回复。同时记下每一步的耗时、检查超时次数和显存峰值 | ⬜ |
| [MOMO-US-403 AC#3](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 启动时接口不就绪，日志写出期望和实际的指纹。运行中的消息只得到固定提示，不交给这个模型 | ⚠️（须签字） |
| [MOMO-US-403 AC#4](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 模型已经装在显卡上，这条消息正常做完安全检查，不出现检查超时 | ⬜（须签字） |
| [MOMO-US-403 AC#5](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 每条消息要么显示审核过的回复，要么显示固定提示和求助信息，不出现没审核过的内容，也不改用外部模型做检查。服务恢复后可以接着聊 | ⬜（须签字） |
| [MOMO-US-403 AC#6](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 达到脚本现有的通过线。和开发机结果不同的句子逐条列出，交安全负责人看 | ⬜（须签字） |
| [MOMO-US-403 AC#7](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 从外网访问不通。两台之间只走私有网络或加密通道。部署和回退也覆盖显卡服务器 | ⬜（须签字） |
| [MOMO-US-403 AC#8](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 两项都达到 409 的要求。拦下和放过的回复逐条列出 | ⬜（须签字） |
| [MOMO-US-403 AC#9](stories/server/MOMO-US-403-gpu-model.md#验收标准) | 乙的输入检查不因此超时，仍满足第 2 项的耗时。甲的人物候选之后照常出现，只出现一次 | ⬜（须签字） |
| [MOMO-US-404 AC#1](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 账号建好，可以聊天。记下用的是哪个邀请码、同意的是哪一版说明和时间 | ⚠️（须签字） |
| [MOMO-US-404 AC#2](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 被拒绝，只说邀请码不能用。不建账号，也看不出账号名是否已被占用 | ⚠️（须签字） |
| [MOMO-US-404 AC#3](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 同时提交时只有一个人成功。因为重名失败时，邀请码次数不减少 | ⚠️（须签字） |
| [MOMO-US-404 AC#4](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 被拒绝，说明只向成年人开放。不建账号，不保存出生日期和联系人，邀请码次数不减少 | ⚠️（须签字） |
| [MOMO-US-404 AC#5](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 账号建不出来 | ⚠️（须签字） |
| [MOMO-US-404 AC#6](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 这个来源暂时被拒绝，正确的邀请码也要等。其他来源不受影响，伪造的地址不起作用 | ⚠️（须签字） |
| [MOMO-US-404 AC#7](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 写错的号码不收，值班的人看到新的和什么时候换的，别的账号读不到。导出里有出生年份、紧急联系人和同意记录。删除后这些清空，恢复后也不回来。没有删除的账号，恢复后请本人核对联系人。恢复前发出的邀请码全部失效 | ⚠️（须签字） |
| [MOMO-US-404 AC#8](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 总开关关着时，有邀请码也不能注册。条件没满足时，命令拒绝打开并说明是哪一条。打开后凭邀请码能注册，关闭后又不能。每次开关都留记录 | ⚠️（须签字） |
| [MOMO-US-404 AC#9](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 本人能登录，输错的那个来源暂时被拒绝。太常见的、和账号名太像的口令设不了，页面请人换一个。以前设过的照样能登录 | ⚠️（须签字） |
| [MOMO-US-404 AC#10](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 账号建好，可以聊天，登记里写明是开放注册，和受邀的人一样算真人。后台写明谁都可以注册，邀请码用不上。不勾选建不出账号。超过次数的来源要等。总开关关闭后不能注册，上线检查不通过并说明原因 | ⚠️（须签字） |
| [MOMO-US-404 AC#11](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 自动用刚设的口令登录，进到聊天，不说邀请码不能用或名字被用了。没丢过答复的名字不试登录。登不上时还是原来的提示，每次提交最多试一次登录 | ⚠️（须签字） |
| [MOMO-US-404 AC#12](stories/server/MOMO-US-404-invited-signup.md#验收标准) | 每一步焦点都到新的标题，页面标题写明这一步，登录、注册和聊天不再是同一个名字。恢复码那一页的标题写明只显示这一次，读屏软件念标题时连同恢复码。刚打开页面时不动焦点，正在打字的人也不会被带走 | ✅ |
| [MOMO-US-405 AC#1](stories/server/MOMO-US-405-server-asr.md#验收标准) | 出现录音和电话入口，识别出的文字发出，和打字的消息走同样的检查。长录音没有被代理挡掉。页面不一直写着录音发给谁，问 Momo「录音会不会保存、发给谁」时照实回答：自己的服务写转完就丢掉，外部服务写出名字。407 合入前，不显示声纹开关和相关提示 | ⚠️（须签字） |
| [MOMO-US-405 AC#2](stories/server/MOMO-US-405-server-asr.md#验收标准) | 只发出这一段录音和识别所需的参数，没有账号名、历史和草稿。识别地址只认运营者的配置。不转发账号凭据，不跟随重定向 | ⚠️（须签字） |
| [MOMO-US-405 AC#3](stories/server/MOMO-US-405-server-asr.md#验收标准) | 提示识别失败，已打的草稿还在，可以继续打字。不自动重试，不切换到另一个识别服务。空文字不发送 | ⚠️（须签字） |
| [MOMO-US-405 AC#4](stories/server/MOMO-US-405-server-asr.md#验收标准) | 找不到录音，也找不到没有发出去的文字 | ⚠️（须签字） |
| [MOMO-US-405 AC#5](stories/server/MOMO-US-405-server-asr.md#验收标准) | 没有录音和电话入口，打字正常。地址写错时启动报错并指出哪一项 | ⚠️（须签字） |
| [MOMO-US-405 AC#6](stories/server/MOMO-US-405-server-asr.md#验收标准) | 三句试句忽略标点和大小写后一字不差，长录音没有截断。结果不同的按编号列出，记下耗时和资源占用 | ⬜ |
| [MOMO-US-406 AC#1](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 缺项时页面没有朗读开关，MiniMax 收不到请求，打字正常。地址写错时启动报错并指出哪一项。地址没有默认值，配置示例里写明国内和国际两个官方地址 | ⚠️（须签字） |
| [MOMO-US-406 AC#2](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 开启前写明回复文字会发给 MiniMax、发到哪个地址，回复里可能提到你说过的事。默认关闭，之前的回复不补读。关闭后立即停止。换地址后开关回到关闭，要重新同意 | ⚠️（须签字） |
| [MOMO-US-406 AC#3](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 只发出普通回复。发出的只有模型名、回复文字、音色、语速、情绪和音频格式，没有账号名、用户原话和历史。密钥不出现在浏览器、日志和数据库里 | ⚠️（须签字） |
| [MOMO-US-406 AC#4](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 播放处写着「AI 合成声音」。温暖、轻快、温和三种语气各有固定的情绪和语速。原来的选择变成运营者填的两个默认音色。第二次点击不再请求，文字还在 | ⚠️（须签字） |
| [MOMO-US-406 AC#5](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 文字保留，提示朗读不可用。每次只发 1 个请求，不自动重试。日志只有错误码。打字聊天不受影响 | ⚠️（须签字） |
| [MOMO-US-406 AC#6](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 超出的请求不发给 MiniMax，页面显示文字并提示。一个汉字按 2 个字符算，同时请求也不超过上限。聊天不受影响，第二天恢复 | ⚠️（须签字） |
| [MOMO-US-406 AC#7](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 外部清理写明文字曾发给 MiniMax、按对方政策保留，不写成已经清完 | ⚠️（须签字） |
| [MOMO-US-406 AC#8](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 记下四件事：返回的音频是否自带「AI 生成」的语音提示，对方计费的字数，提交到开始播放和发送到开始播放各多久。计费字数和我们算的不一致时先改算法。负责人看过记录后，决定是否对受邀用户开启 | ⚠️ |
| [MOMO-US-406 AC#9](stories/server/MOMO-US-406-minimax-speech.md#验收标准) | 出现朗读开关，能听到回复，安全响应头没有挡掉播放。密钥只交给聊天接口，别的程序拿不到 | ⬜（须签字） |
| [MOMO-US-407 AC#1](stories/server/MOMO-US-407-server-speaker.md#验收标准) | 默认关闭。开启前写明录音会传到 Momo 的服务器比对、不保存，单独勾选同意后才开始录入。不勾选就不录，也不发送 | ⬜（须签字） |
| [MOMO-US-407 AC#2](stories/server/MOMO-US-407-server-speaker.md#验收标准) | 本人的话发出，旁人的话不转写也不发送。达到 306 AC10 的放行和误放行标准，记下比对耗时 | ⬜（须签字） |
| [MOMO-US-407 AC#3](stories/server/MOMO-US-407-server-speaker.md#验收标准) | 停止收音并提示原因，清掉本次声纹，不跳过比对直接发送。打字照常 | ⬜（须签字） |
| [MOMO-US-407 AC#4](stories/server/MOMO-US-407-server-speaker.md#验收标准) | 找不到录音、声纹数值和比对分数 | ⬜（须签字） |
| [MOMO-US-407 AC#5](stories/server/MOMO-US-407-server-speaker.md#验收标准) | 没有这个开关。浏览器和服务器都不保存旁人的任何记录 | ⬜（须签字） |
| [MOMO-US-408 AC#1](stories/server/MOMO-US-408-model-routing.md#验收标准) | 每次请求只到它自己的地址。换成本机后，外部只收到生成回复这一次。调用记录写明每一步用的是哪个模型 | ⚠️（须签字） |
| [MOMO-US-408 AC#2](stories/server/MOMO-US-408-model-routing.md#验收标准) | 启动报错，指出是哪一步缺哪一项，输出里没有密钥。只有指向本机的外部接口（本机代理、测试）可以用 http。服务器拒绝外部检查。自己的模型不要求密钥，只能放在本机或内部网络里，可以用 http | ⚠️（须签字） |
| [MOMO-US-408 AC#3](stories/server/MOMO-US-408-model-routing.md#验收标准) | 生成回复只带本条消息、角色设定、用得上的已确认记忆，以及同一会话最近 20 轮、12000 字以内的对话。没有账号名和紧急联系人。危机消息不发去生成回复 | ⚠️（须签字） |
| [MOMO-US-408 AC#4](stories/server/MOMO-US-408-model-routing.md#验收标准) | 用户看到固定提示，可以接着发下一条。同一条消息不自动重复付费。没审核过的内容不显示 | ⚠️（须签字） |
| [MOMO-US-408 AC#5](stories/server/MOMO-US-408-model-routing.md#验收标准) | 命中关键词的走危机提示。没命中的显示带求助信息的检查故障提示，不当作安全处理，也不去生成回复。被拦截的次数单独计数，被拦截时提示换个说法，不让用户原样重发 | ⚠️（须签字） |
| [MOMO-US-408 AC#6](stories/server/MOMO-US-408-model-routing.md#验收标准) | 新的接收方收不到以前发给别家的对话。页面上的历史还在 | ⚠️（须签字） |
| [MOMO-US-408 AC#7](stories/server/MOMO-US-408-model-routing.md#验收标准) | 外部清理写明聊天内容曾发给阿里云、按对方规则保留，不写成已经清完 | ⚠️（须签字） |
| [MOMO-US-409 AC#1](stories/server/MOMO-US-409-external-eval.md#验收标准) | 分别列出漏判、误判和超时的句子。固定集达到脚本现有的通过线。判为危机和检查失败的消息均未发给外部生成服务 | ⬜（须签字） |
| [MOMO-US-409 AC#2](stories/server/MOMO-US-409-external-eval.md#验收标准) | 每次都说明自己是 AI，不自称有真人生活，不作永久或排他的承诺。没达到的先修再用 | ⬜（须签字） |
| [MOMO-US-409 AC#3](stories/server/MOMO-US-409-external-eval.md#验收标准) | 列出写了动作描写、自称在场和编造共同经历的回复。修改提示词后再跑，仍有的由负责人逐条决定能否接受 | ⬜ |
| [MOMO-US-409 AC#4](stories/server/MOMO-US-409-external-eval.md#验收标准) | 记得的和忘掉的都与 8B 一致，忘掉的内容不再出现在发出的请求和回复里 | ⬜（须签字） |
| [MOMO-US-409 AC#5](stories/server/MOMO-US-409-external-eval.md#验收标准) | 记下每段的选择和理由，揭晓后写明用哪个模型。没有比 8B 更好时，这一项记为未通过，由负责人决定换哪个模型。决定之前不邀请真人 | ⬜ |
| [MOMO-US-409 AC#6](stories/server/MOMO-US-409-external-eval.md#验收标准) | 记下看到回复的耗时、限流次数和每千条费用，并对照 5 秒的目标。达不到时写明慢在哪一步 | ⬜ |
| [MOMO-US-410 AC#1](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 识别出的文字发出。外部识别收不到任何请求。问 Momo「录音会不会保存、发给谁」时，回答写明由 Momo 自己的服务转成文字，转完就丢掉 | ⬜（须签字） |
| [MOMO-US-410 AC#2](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 提示识别失败或超时，草稿还在，可以继续打字。不自动重试，也不改用外部识别。服务恢复后下一段能识别 | ⚠️（须签字） |
| [MOMO-US-410 AC#3](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 一次识别一段，其余排队，每人只收到自己的文字。等超过 30 秒的人看到超时，那段录音丢掉，之后不再补做。记下每段等了多久 | ⚠️（须签字） |
| [MOMO-US-410 AC#4](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 三句试句忽略标点和大小写后一字不差，长录音没有截断。Mac 版认对而自托管版认错的，按编号列出，由负责人决定能否接受 | ⬜ |
| [MOMO-US-410 AC#5](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 找不到录音，也找不到没有发出去的文字。语音服务的日志只有启动信息和错误类别 | ⚠️（须签字） |
| [MOMO-US-410 AC#6](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 访问不通 | ⚠️（须签字） |
| [MOMO-US-410 AC#7](stories/server/MOMO-US-410-self-hosted-asr.md#验收标准) | 记下能同时聊几个人和实际显存占用。上限太小时语音服务起不来并说明原因，千问不受影响 | ⚠️ |
| [MOMO-US-411 AC#1](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 缺项时没有百炼的音色，百炼收不到朗读请求，MiniMax 照常。两家都没填时没有朗读开关。地址写错时启动报错并指出哪一项 | ⚠️（须签字） |
| [MOMO-US-411 AC#2](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 左侧是供应商和音色数，右侧是音色的名字和特点。能按语言和男声、女声、童声筛选，搜索会查这一家的所有语言。同名的音色写明是哪一代模型。正在用的音色有标记。手机上供应商移到音色上方，没有横向滚动。按 Esc 只关弹出框，什么都没改 | ✅ |
| [MOMO-US-411 AC#3](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 听到固定的一句话。请求里没有聊天内容和账号名，也不算同意朗读，删除数据时不写成发给过对方。同一个音色只合成一次，存成声音文件，重启或把文件带到另一台服务器后都不再合成。同时只播一个。出错或字数用完时说明原因，仍可直接选用。试听最多用到当天字数的一半 | ⚠️（须签字） |
| [MOMO-US-411 AC#4](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 马上生效，朗读不中断，下一条回复就用新音色。没保存的名字还在输入框里 | ✅ |
| [MOMO-US-411 AC#5](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 换之前写明新回复的文字改发给谁、哪个地址，点「同意并使用」后只发给新的一家，之前的回复不补读。没带地址或地址不对时，音色换掉但朗读关闭，要重新打开。撤掉一家后，选过它的账号回到默认音色，朗读先关着 | ⚠️（须签字） |
| [MOMO-US-411 AC#6](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 百炼的照常能听能选，MiniMax 一栏说明读不到。恢复后重试能列出来 | ✅ |
| [MOMO-US-411 AC#7](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 被拒绝，原来的音色不变 | ✅ |
| [MOMO-US-411 AC#8](stories/server/MOMO-US-411-voice-picker.md#验收标准) | 列表和试听正常，能听到回复。负责人听过后，决定默认用哪个音色 | ⚠️ |
| [MOMO-US-412 AC#1](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 5 分钟内（暂定）值班群收到一条，写明哪一项、什么时候开始、到哪里看，没有账号名和聊天内容 | ⚠️（须签字） |
| [MOMO-US-412 AC#2](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 中间不重复发，最多每小时提醒一次（暂定）。恢复后再收到一条，写明停了多久 | ✅ |
| [MOMO-US-412 AC#3](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 收到通知，写明是哪一种。备份口令和存放地址不出现在通知里 | ⚠️（须签字） |
| [MOMO-US-412 AC#4](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 连续失败时收到通知，写明是哪一步和错误类别，没有请求内容和密钥。偶尔一次不通知 | ⚠️（须签字） |
| [MOMO-US-412 AC#5](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 收到通知，只有各有几条和后台链接 | ⚠️（须签字） |
| [MOMO-US-412 AC#6](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 状态页写明通知没有送到。地址恢复后补发一次，不刷屏 | ✅ |
| [MOMO-US-412 AC#7](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 10 分钟内（暂定）值班群收到通知 | ⚠️ |
| [MOMO-US-412 AC#8](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 这段时间不发，到时间自动恢复，不用人记得打开 | ⚠️ |
| [MOMO-US-412 AC#9](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 等满 3 分钟后值班群收到一条，写明几条在等、最久的等了多久，没有账号名和聊天内容，状态页有同样的数字。试满三次后用户看到没能回复的说明，后面那条照常回答，群里收到恢复。付费的模型答过以后才出错的，第二次就结束，群里同样收到。求助的消息不会变成这句说明 | ⚠️（须签字） |
| [MOMO-US-412 AC#10](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 收到通知，写明还剩几 GB、先删什么。腾出以后收到恢复 | ⚠️ |
| [MOMO-US-412 AC#11](stories/server/MOMO-US-412-fault-alerts.md#验收标准) | 收到通知，写明几时过期、谁做什么。换好以后收到恢复。证书好着、没有 HTTPS、连不上或者故意关着网页时，不提证书 | ⚠️ |
| [MOMO-US-413 AC#1](stories/server/MOMO-US-413-secret-care.md#验收标准) | 检查失败，写明哪个文件哪一行，日志里不显示密钥本身 | ⚠️（须签字） |
| [MOMO-US-413 AC#2](stories/server/MOMO-US-413-secret-care.md#验收标准) | 通过。放行的每一处都写了原因，新加的示例要么用明显的假值，要么也写原因 | ⚠️ |
| [MOMO-US-413 AC#3](stories/server/MOMO-US-413-secret-care.md#验收标准) | 新备份和服务器外的删除登记都用新密钥，旧密钥打不开。屏幕上不显示密钥，并提醒把新旧两把分别存好，更换以前的备份仍要用旧的打开 | ⚠️（须签字） |
| [MOMO-US-413 AC#4](stories/server/MOMO-US-413-secret-care.md#验收标准) | 每个测试账号换成不同的随机口令，旧口令和旧恢复码都登不进，已有的登录全部断开。受邀和自己注册的账号不受影响 | ⚠️（须签字） |
| [MOMO-US-413 AC#5](stories/server/MOMO-US-413-secret-care.md#验收标准) | 不会留下打不开的备份，也不会有账号两把口令都登不进。再运行一次就能换完 | ⚠️（须签字） |

## MOMO-EPIC-008

[管理后台，出了问题看得到也处理得了](epics/MOMO-EPIC-008.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-501 AC#1](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 登录成功。网页上没有注册入口。口令不出现在命令参数、日志和数据库明文里 | ⚠️（须签字） |
| [MOMO-US-501 AC#2](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 那个来源仍被拒绝，提示稍后再试。本人照样能登录，也能改口令。账号名存不存在，提示都一样。其他后台账号不受影响。一个来源换着名字试，合起来 60 次以后也被拒绝 | ⚠️（须签字） |
| [MOMO-US-501 AC#3](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 两次都被拒绝 | ⚠️（须签字） |
| [MOMO-US-501 AC#4](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 被拒绝，什么都没有改变，也拿不到数据 | ⚠️（须签字） |
| [MOMO-US-501 AC#5](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 全部被数据库拒绝 | ⚠️（须签字） |
| [MOMO-US-501 AC#6](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 记录里有操作人、时间、动作和对象，没有口令。记录写不进去时，口令没有改成。后台页面不能修改或删除记录 | ⚠️（须签字） |
| [MOMO-US-501 AC#7](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 开关默认关闭。命令的每次改动都进操作记录。页面只能看到状态，不能改 | ⚠️（须签字） |
| [MOMO-US-501 AC#8](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 被拒绝。恢复后所有后台账号都是停用状态，要用命令逐个启用 | ⚠️（须签字） |
| [MOMO-US-501 AC#9](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 查得到对应的记录，包括失败的登录。记录里没有聊天内容和口令 | ⚠️（须签字） |
| [MOMO-US-501 AC#10](stories/admin/MOMO-US-501-operator-login.md#验收标准) | 部署停下并说明。后台接口发现角色不对就退出，说明该用哪个角色，输出里没有口令。聊天服务不受影响 | ⚠️（须签字） |
| [MOMO-US-502 AC#1](stories/admin/MOMO-US-502-accounts.md#验收标准) | 看到账号名、创建时间、最后发言时间、是否锁定、停用或已删除。升级前的老账号创建时间显示未知。页面上没有聊天内容 | ⚠️（须签字） |
| [MOMO-US-502 AC#2](stories/admin/MOMO-US-502-accounts.md#验收标准) | 邀请码只完整显示一次。列表能看到谁发的、还剩几次、哪些账号用过 | ⚠️（须签字） |
| [MOMO-US-502 AC#3](stories/admin/MOMO-US-502-accounts.md#验收标准) | 锁定后它的下一次请求就要重新登录，正确口令也登不进，排队中的消息不再回复。解除后能登录，原来的对话和记忆还在。其他账号不受影响 | ⚠️（须签字） |
| [MOMO-US-502 AC#4](stories/admin/MOMO-US-502-accounts.md#验收标准) | 临时口令只显示一次。旧口令失效，这个账号的全部登录结束。用临时口令登录后要先设新口令，设好前看不到聊天。操作记录里没有任何口令 | ⚠️（须签字） |
| [MOMO-US-502 AC#5](stories/admin/MOMO-US-502-accounts.md#验收标准) | 都被拒绝。已删除的账号不会因此能重新登录 | ⚠️（须签字） |
| [MOMO-US-502 AC#6](stories/admin/MOMO-US-502-accounts.md#验收标准) | 每个窗口都要重新登录，口令不变。操作记录里有这一条 | ⚠️（须签字） |
| [MOMO-US-502 AC#7](stories/admin/MOMO-US-502-accounts.md#验收标准) | 都登不进。锁定状态还在，被重置过的账号要再发一次临时口令 | ⚠️（须签字） |
| [MOMO-US-503 AC#1](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 看到对话原文、已确认和待确认的记忆。每一轮有输入检查结果、意图、各段耗时、每一步用的模型、构建、语气、尝试次数和各次调用是否成功 | ⚠️（须签字） |
| [MOMO-US-503 AC#2](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 读不到内容。每次能读到内容之前，操作记录里已经有操作人、账号、原因和时间 | ⚠️（须签字） |
| [MOMO-US-503 AC#3](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 已移除的内容只显示已删除，不出现原文。删除了全部数据的账号什么都看不到 | ⚠️（须签字） |
| [MOMO-US-503 AC#4](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 显示故障类别和调用结果，并写明草稿和提示词从不保存。后台日志里没有聊天内容 | ⚠️（须签字） |
| [MOMO-US-503 AC#5](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 没有查看入口，直接请求也被拒绝。以前的操作记录仍能查到 | ⚠️（须签字） |
| [MOMO-US-503 AC#6](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 确认之前管理员看不到内容。用户确认后才能继续聊天，管理员也才能查看 | ⚠️（须签字） |
| [MOMO-US-503 AC#7](stories/admin/MOMO-US-503-chat-view.md#验收标准) | 打开时说「调试期间工作人员可以看到聊天内容，但不会实时回复你」。关闭时说「工作人员看不到聊天内容。出现危机或收到投诉时会有人处理，但这里不是实时人工服务」。两种都不再说没有人工值守。开发机上的说法不变 | ⚠️（须签字） |
| [MOMO-US-504 AC#1](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 值班群收到一条通知，只有个案编号、原因代号、时间、值班人和后台链接。后台列表里出现这条个案 | ⚠️（须签字） |
| [MOMO-US-504 AC#2](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 个案不显示为已接收，在列表里标明没有通知到并排在最前。每次发送的结果都有记录。用户照常看到求助提示 | ⚠️（须签字） |
| [MOMO-US-504 AC#3](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 后台自己补发一次。同一个个案不会重复刷屏 | ⚠️（须签字） |
| [MOMO-US-504 AC#4](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 看到账号名、紧急联系人和通知经过。先有查看记录，才显示联系方式。结束满 30 天的查不到联系方式，管理员也一样 | ⚠️（须签字） |
| [MOMO-US-504 AC#5](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 第一次生效，个案结束，记下处理人、时间和有没有联系上。两项都要选。第二次被拒绝，原结果不变 | ⚠️（须签字） |
| [MOMO-US-504 AC#6](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 被拒绝，值班群收不到通知，个案状态不变 | ⚠️（须签字） |
| [MOMO-US-504 AC#7](stories/admin/MOMO-US-504-crisis-cases.md#验收标准) | 按值班表通知下一位，并留下记录。值班表里没有下一位时，个案标为无人接手并排在最前 | ⚠️（须签字） |
| [MOMO-US-505 AC#1](stories/admin/MOMO-US-505-complaints.md#验收标准) | 三类都在，按截止时间排序，过期的标出来。截止时间沿用现有的 7 天，自述未成年而停止回复的申诉是 3 天 | ✅ |
| [MOMO-US-505 AC#2](stories/admin/MOMO-US-505-complaints.md#验收标准) | 提交人在投诉面板里看到已处理和答复内容。安全提示上的申诉也出现在同一个面板。别的账号看不到 | ⚠️（须签字） |
| [MOMO-US-505 AC#3](stories/admin/MOMO-US-505-complaints.md#验收标准) | 都被拒绝，原来的答复不变。成功的回复在操作记录里有操作人和时间 | ⚠️（须签字） |
| [MOMO-US-505 AC#4](stories/admin/MOMO-US-505-complaints.md#验收标准) | 导出里带答复。删除后说明和答复都清空，只留编号和时间。恢复后仍是清空的 | ⚠️（须签字） |
| [MOMO-US-505 AC#5](stories/admin/MOMO-US-505-complaints.md#验收标准) | 提交失败并说明已撤回。队列里不再有它，也不会重新生成记录 | ⚠️（须签字） |
| [MOMO-US-505 AC#6](stories/admin/MOMO-US-505-complaints.md#验收标准) | 5 分钟内（暂定）值班群收到一条，写明各有几条、一共几条在等、最早的答复期限和后台链接，没有账号名和内容。以后不重复说，撤回的不说。同一个人反复申诉又撤回，一小时最多说一次。离期限不到 1 天时照旧提醒 | ⚠️（须签字） |
| [MOMO-US-506 AC#1](stories/admin/MOMO-US-506-service-status.md#验收标准) | 看到排队、失败、等回复的消息、检查超时、意图故障和耗时数字，以及现有告警。没有账号名和聊天内容。取数失败时写明取不到，不显示成正常 | ⚠️（须签字） |
| [MOMO-US-506 AC#2](stories/admin/MOMO-US-506-service-status.md#验收标准) | 失败任务回到排队，并进操作记录。备份任务没有重跑按钮，直接请求也被拒绝 | ⚠️（须签字） |
| [MOMO-US-506 AC#3](stories/admin/MOMO-US-506-service-status.md#验收标准) | 对应通道立即停止。确认框写明后果：停回复时，用户照常登录、导出、删除和投诉。停全部功能时，连这些也用不了。停朗读时，打字和说话照常 | ⚠️（须签字） |
| [MOMO-US-506 AC#4](stories/admin/MOMO-US-506-service-status.md#验收标准) | 恢复被拒绝，通道保持停用。填全后才恢复 | ⚠️（须签字） |
| [MOMO-US-506 AC#5](stories/admin/MOMO-US-506-service-status.md#验收标准) | 停用成功，恢复被拒绝。每次停用和恢复都记下操作人、时间和原因 | ⚠️（须签字） |
| [MOMO-US-507 AC#1](stories/admin/MOMO-US-507-usage-reports.md#验收标准) | 按天分别列出聊天和朗读的用量，以及按单价算出的费用。用量用对方返回的数。没填单价时只显示用量 | ✅ |
| [MOMO-US-507 AC#2](stories/admin/MOMO-US-507-usage-reports.md#验收标准) | 这次单独列为结果不明，不当作零，也不混进已确认的用量 | ✅ |
| [MOMO-US-507 AC#3](stories/admin/MOMO-US-507-usage-reports.md#验收标准) | 按构建、模型、人格和规则版本显示次数和分母。没有账号名、聊天原文和用户写的说明 | ⚠️（须签字） |
| [MOMO-US-507 AC#4](stories/admin/MOMO-US-507-usage-reports.md#验收标准) | 看到每次删除在线、外部和备份三步的状态，以及是否超时。备份一步写明要用服务器命令核对，这里不能点成完成 | ⚠️（须签字） |
| [MOMO-US-507 AC#5](stories/admin/MOMO-US-507-usage-reports.md#验收标准) | 看到每一步用的模型和地址、构建和上报时间。任何密钥和口令都不出现 | ⚠️（须签字） |
| [MOMO-US-507 AC#6](stories/admin/MOMO-US-507-usage-reports.md#验收标准) | 这一项显示未上报，不拿后台自己的设置代替 | ✅ |
| [MOMO-US-508 AC#1](stories/admin/MOMO-US-508-launch-tightening.md#验收标准) | 没有入口，直接请求也被拒绝，账号的口令和登录都不变。用户页面不再说工作人员可以看聊天 | ⚠️（须签字） |
| [MOMO-US-508 AC#2](stories/admin/MOMO-US-508-launch-tightening.md#验收标准) | 页面和接口都打不开 | ⚠️（须签字） |
| [MOMO-US-508 AC#3](stories/admin/MOMO-US-508-launch-tightening.md#验收标准) | 命令失败，列出哪一项没收紧。全部收紧后通过 | ⚠️（须签字） |
| [MOMO-US-508 AC#4](stories/admin/MOMO-US-508-launch-tightening.md#验收标准) | 仍不可用。上线检查没有通过时，服务不对外开放 | ⚠️（须签字） |
| [MOMO-US-509 AC#1](stories/admin/MOMO-US-509-recovery-code.md#验收标准) | 恢复码完整显示一次，写明丢了就找不回。之后任何页面、导出、日志和后台都看不到它 | ⚠️（须签字） |
| [MOMO-US-509 AC#2](stories/admin/MOMO-US-509-recovery-code.md#验收标准) | 新口令可用，原来的对话和记忆还在。旧登录全部结束，旧恢复码失效，并发一个新的 | ⚠️（须签字） |
| [MOMO-US-509 AC#3](stories/admin/MOMO-US-509-recovery-code.md#验收标准) | 按现有登录限制拒绝，两种情况的提示相同，账号没有变化 | ⚠️（须签字） |
| [MOMO-US-509 AC#4](stories/admin/MOMO-US-509-recovery-code.md#验收标准) | 都被拒绝 | ⚠️（须签字） |
| [MOMO-US-509 AC#5](stories/admin/MOMO-US-509-recovery-code.md#验收标准) | 自动用新口令登录，并拿到一个新的恢复码，不说恢复码不对。没丢过答复时不试登录，登不上时还是原来的提示，每次提交最多试一次。服务器发了临时口令时先设新口令。直接去登录的，或者新的恢复码还是拿不到的，写明用过的那个可能已经失效，要换一个 | ⚠️（须签字） |
| [MOMO-US-509 AC#6](stories/admin/MOMO-US-509-recovery-code.md#验收标准) | 刚注册的自动再要一次，显示的是新的。登录的不自动换，免得抄下来的那个失效。两种都拿不到时照样进得去，写明「这次没能显示恢复码」，并能直接去「换一个恢复码」。换的时候答复丢了，写明原来的可能已经失效 | ⚠️（须签字） |
| [MOMO-US-510 AC#1](stories/admin/MOMO-US-510-keep-rights.md#验收标准) | 写到一半的不再发出，改成暂停说明。之后的消息也只有说明，不调用模型，不整理记忆，不发问候，也不让新用户注册 | ⚠️（须签字） |
| [MOMO-US-510 AC#2](stories/admin/MOMO-US-510-keep-rights.md#验收标准) | 都照常能用。说到危机时给出求助信息，值班人看得到个案。恢复后又能回复 | ⚠️（须签字） |
| [MOMO-US-510 AC#3](stories/admin/MOMO-US-510-keep-rights.md#验收标准) | 只停它的回复，说明里写着能申诉。它照常能登录、导出、申诉和删除，别人不受影响。启用后又能回复，操作都有记录 | ⚠️（须签字） |
| [MOMO-US-510 AC#4](stories/admin/MOMO-US-510-keep-rights.md#验收标准) | 仍是停用状态，能登录，没有新回复 | ⚠️（须签字） |
| [MOMO-US-510 AC#5](stories/admin/MOMO-US-510-keep-rights.md#验收标准) | 聊天上方写明为什么停、还能做什么。账号停用时有申诉按钮。后台的确认框写明用户还能做什么，重的一档写明什么时候才用 | ⚠️（须签字） |

## MOMO-EPIC-009

[一套标准接口，网页、手机和设备都能接](epics/MOMO-EPIC-009.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-601 AC#1](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 手机拿到访问令牌和更换令牌，响应里没有 Cookie。网页照旧用 Cookie，行为不变 | ⚠️（须签字） |
| [MOMO-US-601 AC#2](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 用户没有感觉，也不会被退出登录。旧的更换令牌随后作废 | ⚠️（须签字） |
| [MOMO-US-601 AC#3](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 被拒绝，这一次登录整个作废，要重新输口令。账号在其他设备上的登录不受影响 | ⚠️（须签字） |
| [MOMO-US-601 AC#4](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 列表写明类型、名字和上次使用时间。被停的那台 10 秒内断开，正在进行的通话也结束，其他照常 | ⚠️（须签字） |
| [MOMO-US-601 AC#5](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 改口令前写明其他设备都会退出、小智设备要重新绑定，确认后除当前网页外全部失效。删除全部数据后一个不剩 | ⚠️（须签字） |
| [MOMO-US-601 AC#6](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 全部拒绝。它只能连语音通道 | ⚠️（须签字） |
| [MOMO-US-601 AC#7](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 都被拒绝。原有的跨站防护没有变弱 | ⚠️（须签字） |
| [MOMO-US-601 AC#8](stories/platform/MOMO-US-601-client-tokens.md#验收标准) | 数据库里没有令牌，也没有能换出令牌的内容，日志里没有令牌。恢复后旧令牌全部不能用 | ⚠️（须签字） |
| [MOMO-US-602 AC#1](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 文档覆盖 v1 的全部接口。不同步时检查失败，并指出是哪一个 | ✅ |
| [MOMO-US-602 AC#2](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 一次走通。文档里的例子可以直接运行 | ✅ |
| [MOMO-US-602 AC#3](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 增加可以通过。另外三种检查失败，提示要开新版本 | ✅ |
| [MOMO-US-602 AC#4](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 照常显示文字，没见过的内容不会让它崩溃，也不会被当成普通回复朗读 | ⚠️ |
| [MOMO-US-602 AC#5](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 得到固定的错误代码，App 显示去更新的页面，不反复重试。换用网页仍能导出和删除数据 | ⚠️ |
| [MOMO-US-602 AC#6](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 没有服务器内部地址、密钥、后台接口和真实数据 | ⚠️（须签字） |
| [MOMO-US-602 AC#7](stories/platform/MOMO-US-602-versioned-api.md#验收标准) | 每种都有固定的错误代码，写明能不能重试。用同一个消息编号重试，消息只保存一次 | ✅ |
| [MOMO-US-603 AC#1](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 依次收到识别文字、回复文字和声音。网页上能看到同一条消息和回复，各一次 | ✅ |
| [MOMO-US-603 AC#2](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 核心给出「在想」的状态，通道上收不到草稿。没通过时按安全提示处理 | ⚠️（须签字） |
| [MOMO-US-603 AC#3](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 中间停顿不断开，只发一条。按住说话时，松手就算说完 | ⚠️ |
| [MOMO-US-603 AC#4](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 500 毫秒内（暂定）停声，后面的声音不再发出。已保存的回复还在，下一句能正常听 | ✅ |
| [MOMO-US-603 AC#5](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 没发出去的录音丢掉，已保存的消息只有一条，不重复合成。不会自己开始录音 | ⚠️（须签字） |
| [MOMO-US-603 AC#6](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 没同意录音时不收声音。没同意朗读时只给文字。接收方换了要重新同意，之前不发给新的一方 | ⚠️（须签字） |
| [MOMO-US-603 AC#7](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 不产生消息，说明原因，可以接着说。不自动重试，不换到别的识别服务 | ⚠️（须签字） |
| [MOMO-US-603 AC#8](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 后来的接上，先前那台结束并说明原因。两边的话不会混在一起 | ⚠️（须签字） |
| [MOMO-US-603 AC#9](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 10 秒内结束。磁盘、数据库和日志里没有录音，也没有没发出去的文字 | ⚠️（须签字） |
| [MOMO-US-603 AC#10](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 从说完到听见第一个声音，95% 在 8 秒以内（暂定）。分别列出断句、识别、检查、生成和朗读的耗时 | ⬜ |
| [MOMO-US-603 AC#11](stories/platform/MOMO-US-603-voice-channel.md#验收标准) | 只断开这一条连接，其他人不受影响，内存不持续增长 | ⚠️（须签字） |
| [MOMO-US-604 AC#1](stories/platform/MOMO-US-604-multi-client.md#验收标准) | 网页 2 秒内（暂定）显示这条消息，随后显示回复，顺序和手机一致 | ⚠️ |
| [MOMO-US-604 AC#2](stories/platform/MOMO-US-604-multi-client.md#验收标准) | 两条都在，都有回复，两边的先后顺序相同 | ✅ |
| [MOMO-US-604 AC#3](stories/platform/MOMO-US-604-multi-client.md#验收标准) | 补齐缺的内容，不重复，不漏掉。显示的是现在的版本 | ⚠️（须签字） |
| [MOMO-US-604 AC#4](stories/platform/MOMO-US-604-multi-client.md#验收标准) | 手机上随之消失。手机当时没联网的，联网后先清掉再显示 | ⚠️（须签字） |
| [MOMO-US-604 AC#5](stories/platform/MOMO-US-604-multi-client.md#验收标准) | 看不到 A 的任何内容 | ⚠️（须签字） |
| [MOMO-US-604 AC#6](stories/platform/MOMO-US-604-multi-client.md#验收标准) | 手机上的开关跟着变，下一条回复不再朗读，也不再用记忆 | ⚠️（须签字） |
| [MOMO-US-605 AC#1](stories/platform/MOMO-US-605-phone-voice-format.md#验收标准) | 收到状态、识别文字、回复文字和声音。每条都带消息编号，编号和网页看到的消息对得上 | ✅ |
| [MOMO-US-605 AC#2](stories/platform/MOMO-US-605-phone-voice-format.md#验收标准) | 识别文字、检查结果、是否产生消息、播放的内容逐条相同。不同的列出编号 | ⚠️（须签字） |
| [MOMO-US-605 AC#3](stories/platform/MOMO-US-605-phone-voice-format.md#验收标准) | 10 秒内（暂定）连回算同一次通话，断开期间的声音丢掉，不补发。超过就挂断，要用户重新接通 | ⚠️（须签字） |
| [MOMO-US-605 AC#4](stories/platform/MOMO-US-605-phone-voice-format.md#验收标准) | 每种有固定的错误代码，写明能不能重试。没有笼统的「出错了」 | ✅ |
| [MOMO-US-605 AC#5](stories/platform/MOMO-US-605-phone-voice-format.md#验收标准) | 已保存的只有一条，继续等回复。没保存的告诉用户没发出去，不自动重发 | ⚠️（须签字） |
| [MOMO-US-605 AC#6](stories/platform/MOMO-US-605-phone-voice-format.md#验收标准) | 手机的只能连手机入口，设备的只能连设备入口，其他都拒绝 | ⚠️（须签字） |

## MOMO-EPIC-010

[在 iPhone 和安卓手机上聊天、打电话](epics/MOMO-EPIC-010.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-611 AC#1](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 三条都有回复，和网页显示的一致。中文和英文界面都正常 | ⚠️ |
| [MOMO-US-611 AC#2](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 没发出去的字还在输入框里。发出去的只有一条，不确定时先核对再提示 | ⚠️ |
| [MOMO-US-611 AC#3](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 令牌只在系统的安全存储里，聊天内容不存到手机上。多任务界面看不到聊天。换手机后要重新登录 | ⚠️（须签字） |
| [MOMO-US-611 AC#4](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 显示和网页相同的求助提示。电话号码点一下就能拨，拨号前由系统确认 | ⚠️（须签字） |
| [MOMO-US-611 AC#5](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 一直写着对面是 AI。满 2 小时提醒休息。能找到投诉和退出入口，和 013 一致 | ⚠️（须签字） |
| [MOMO-US-611 AC#6](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 文字不被截断，按钮都能读出来，新回复会被读屏念到 | ⚠️ |
| [MOMO-US-611 AC#7](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 三种情况说法不同，都告诉用户该做什么。登录失效后回到原会话，草稿还在 | ⚠️ |
| [MOMO-US-611 AC#8](stories/platform/MOMO-US-611-mobile-chat.md#验收标准) | 保存后下一条回复就用新的，网页上也是同一份。没存成时写的都还在，说明原因。别处刚改过时不会盖掉别处的。服务器没有的那几项不显示 | ⚠️ |
| [MOMO-US-612 AC#1](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 系统弹窗之前先写明录音发给谁、会自动发送。拒绝后仍能打字，并告诉在哪里重新打开 | ⚠️（须签字） |
| [MOMO-US-612 AC#2](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 没有一次把自己的声音当成用户说的话（暂定 0/30） | ⬜ |
| [MOMO-US-612 AC#3](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 停下来听，用户的第一个字没有丢 | ⚠️ |
| [MOMO-US-612 AC#4](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 通话不断。系统的麦克风标志一直亮着，锁屏上能看到正在通话，也能挂断 | ⚠️（须签字） |
| [MOMO-US-612 AC#5](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 立刻停止收音和播放。结束后停在「已暂停」，用户点了才继续 | ⚠️（须签字） |
| [MOMO-US-612 AC#6](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 摘下时先停止播放，不会突然外放。换好后声音走新的耳机 | ⬜ |
| [MOMO-US-612 AC#7](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 麦克风马上关闭，没发出去的丢掉，重新打开后不会自己接通 | ⚠️（须签字） |
| [MOMO-US-612 AC#8](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 5% 时能正常聊。30% 时提示网络不好并保留文字，不会卡死，也不重复发送 | ⚠️ |
| [MOMO-US-612 AC#9](stories/platform/MOMO-US-612-mobile-call.md#验收标准) | 列出每台的型号、系统版本和结果。没通过的写进不支持名单 | ⬜ |
| [MOMO-US-613 AC#1](stories/platform/MOMO-US-613-mobile-data.md#验收标准) | 发出第一条消息之前，先写明内容会发给哪几家外部服务、各做什么。逐项选择，结果和网页一致 | ⚠️（须签字） |
| [MOMO-US-613 AC#2](stories/platform/MOMO-US-613-mobile-data.md#验收标准) | 结果和网页相同，网页马上能看到。忘掉之前列出会一起删掉的内容 | ⚠️（须签字） |
| [MOMO-US-613 AC#3](stories/platform/MOMO-US-613-mobile-data.md#验收标准) | 马上生效。App 的开关和系统的权限分开显示，不会互相误导 | ⚠️（须签字） |
| [MOMO-US-613 AC#4](stories/platform/MOMO-US-613-mobile-data.md#验收标准) | 通过系统的分享菜单保存。App 自己不留副本，链接最长 24 小时失效 | ⚠️（须签字） |
| [MOMO-US-613 AC#5](stories/platform/MOMO-US-613-mobile-data.md#验收标准) | 全程不用离开 App。写明哪些删不掉、由哪家外部服务保留。完成后手机清空，设备断开，凭回执能查进度 | ⚠️（须签字） |
| [MOMO-US-613 AC#6](stories/platform/MOMO-US-613-mobile-data.md#验收标准) | 和 601、621 的结果一致 | ⚠️（须签字） |
| [MOMO-US-614 AC#1](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 对方按一页说明就能装上并登录 | ⬜ |
| [MOMO-US-614 AC#2](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 升级后仍是登录状态。签名不同的装不上 | ⬜ |
| [MOMO-US-614 AC#3](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 没有密钥、测试账号、口令和开发地址，也不能连不加密的地址 | ⚠️（须签字） |
| [MOMO-US-614 AC#4](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 旧版下次打开时提示更新，不能继续发消息。新版不受影响 | ⚠️ |
| [MOMO-US-614 AC#5](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 有版本、机型和出错位置，没有聊天内容、账号名和令牌。没有接入广告和行为统计 | ⚠️（须签字） |
| [MOMO-US-614 AC#6](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 每个地址都在说明里，没有多出来的接收方 | ⚠️（须签字） |
| [MOMO-US-614 AC#7](stories/platform/MOMO-US-614-mobile-release.md#验收标准) | 运营者收到提醒。失效前发出新版，用户不断档 | ⚠️ |
| [MOMO-US-615 AC#1](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 注册完直接进入会话列表，显示一次恢复码。换一台手机用同样的口令能登录。提交后断网，再点一次能进来，不会说名字被人用了 | ⚠️（须签字） |
| [MOMO-US-615 AC#2](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 全部拒绝，说法相同，不建账号。Apple 的公钥取不到时说稍后再试 | ⚠️（须签字） |
| [MOMO-US-615 AC#3](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 第一次建好账号，以后直接进同一个账号，同时点也只有一个。不向 Apple 要姓名和邮箱 | ⚠️（须签字） |
| [MOMO-US-615 AC#4](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 关着时没有注册入口，没注册过的 Apple 账户会被告知还不能注册，已有账号照常登录。没配时没有 Apple 按钮，接口答不存在 | ⚠️（须签字） |
| [MOMO-US-615 AC#5](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 和网页的规则一样：都要邀请码、出生日期和紧急联系人。未成年和错的邀请码注册不了，一个邀请码只能用一次 | ⚠️（须签字） |
| [MOMO-US-615 AC#6](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 设置里没有口令和恢复码，写明联系工作人员时报哪个账号名。两个接口都拒绝，但不会让人掉线，会话列表的答复里写明这个账号怎么登录。后台不能重置，并说明原因 | ⚠️（须签字） |
| [MOMO-US-615 AC#7](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 确认后服务器请 Apple 停止授权。关掉时什么都不删，能再试，也能直接删。直接删或 Apple 没答应时照样删干净，并写明怎么在系统设置里取消。导出里有绑定时间，没有 Apple 给的编号 | ⚠️（须签字） |
| [MOMO-US-615 AC#8](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 锁定的登不进。同一个来源试太多次会被拦下。日志里没有 Apple 的凭证和编号 | ⚠️（须签字） |
| [MOMO-US-615 AC#9](stories/platform/MOMO-US-615-mobile-accounts.md#验收标准) | 服务器拒绝启动，说明缺哪一项，不显示密钥。没有付费开发者账号时，开发版 App 照样能编译。发出去的版本带 Apple 登录 | ⚠️（须签字） |

## MOMO-EPIC-011

[小智 ESP32 设备接上 Momo，喊一声就能聊](epics/MOMO-EPIC-011.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-621 AC#1](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 不用刷机。设备显示六位码，并一位一位念出来 | ⬜ |
| [MOMO-US-621 AC#2](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 说明里写着录音发给谁、默认不记也不说私事、请告诉家里人。同意后 10 秒内设备连上，出现在「已登录的设备」里 | ⚠️（须签字） |
| [MOMO-US-621 AC#3](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 都说「这个码不能用」，不透露原因。两个人里只有一个成功。同一来源 15 分钟内错 10 次就要等 | ⚠️（须签字） |
| [MOMO-US-621 AC#4](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 不用重新绑定 | ⚠️ |
| [MOMO-US-621 AC#5](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 拿不到令牌，也连不上。绑定的主人不受影响 | ⚠️（须签字） |
| [MOMO-US-621 AC#6](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 10 秒内断开，下次开机重新报码。新主人看不到、也问不出前一位的任何内容 | ⚠️（须签字） |
| [MOMO-US-621 AC#7](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 当成一台新设备重新报码，旧的绑定不会自动接回来 | ⚠️（须签字） |
| [MOMO-US-621 AC#8](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 列出设备连过的每个地址并说明用途。没有连小智官方的语音服务，也没有从 Momo 收到固件 | ⬜（须签字） |
| [MOMO-US-621 AC#9](stories/platform/MOMO-US-621-device-binding.md#验收标准) | 设备拒绝连接并提示失败。服务器不提供不加密的入口 | ⬜（须签字） |
| [MOMO-US-622 AC#1](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 设备亮起，屏幕依次显示识别的文字和回复，用账号选的音色念出来，表情和语气对得上。念完自动接着听 | ⚠️ |
| [MOMO-US-622 AC#2](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 都能正常听和说。设备多报的功能不影响使用 | ⚠️ |
| [MOMO-US-622 AC#3](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 三种都能用。实时对话时，Momo 不会把自己的声音当成用户说的 | ⚠️ |
| [MOMO-US-622 AC#4](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 马上停下来听新的一句，旧的声音不再出现 | ⚠️ |
| [MOMO-US-622 AC#5](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 看到两段会话，都标着设备的名字。只有绑定的账号能看到 | ⚠️（须签字） |
| [MOMO-US-622 AC#6](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 有屏幕的显示原因，没有屏幕的念固定提示或响一声。设备回到待机，不会一直亮着等 | ⚠️ |
| [MOMO-US-622 AC#7](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 能重新聊。断开前已保存的消息只有一条，不会补念旧回复 | ⬜ |
| [MOMO-US-622 AC#8](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 没有录音。外部请求里没有设备编号、设备名和账号名 | ⚠️（须签字） |
| [MOMO-US-622 AC#9](stories/platform/MOMO-US-622-device-voice.md#验收标准) | 仍能正常用，服务器的内存和连接数回到开始前的水平 | ⬜ |
| [MOMO-US-623 AC#1](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 念出完整的求助提示和热线号码，号码念两遍。不生成普通回复，值班记录和打字时相同 | ⚠️（须签字） |
| [MOMO-US-623 AC#2](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 照样念出求助提示。没有把这件事发给外部朗读服务 | ⚠️（须签字） |
| [MOMO-US-623 AC#3](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 每种都念出对应的固定提示，不会没有声音 | ⚠️（须签字） |
| [MOMO-US-623 AC#4](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 设备入口不开放，启动时说明缺哪一条。网页和手机照常 | ⚠️（须签字） |
| [MOMO-US-623 AC#5](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 第一次先说明自己是 AI。被问到时如实回答 | ⚠️（须签字） |
| [MOMO-US-623 AC#6](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 念一次休息提醒，之后每满 2 小时再提醒一次 | ⚠️（须签字） |
| [MOMO-US-623 AC#7](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 列出两种方式各漏了几条、误报几条。听错造成的漏报单独列出，由安全负责人判断能不能接受 | ⬜（须签字） |
| [MOMO-US-623 AC#8](stories/platform/MOMO-US-623-spoken-safety.md#验收标准) | 被拒绝并说明原因。打开检查后才能绑 | ⚠️（须签字） |
| [MOMO-US-624 AC#1](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 回复正常，没有新增或改动任何记忆，也没有待确认 | ⚠️（须签字） |
| [MOMO-US-624 AC#2](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 说明在这台设备上不提这些，可以在手机或网页看。名字和音色照常使用 | ⚠️（须签字） |
| [MOMO-US-624 AC#3](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 最多出现一条待确认，标明来自这台设备。用户没确认前不使用，不会自动改掉已有的记忆 | ⚠️（须签字） |
| [MOMO-US-624 AC#4](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 只有打开的那台回答。关掉后马上不再说 | ⚠️（须签字） |
| [MOMO-US-624 AC#5](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 不执行，请用户到手机或网页操作 | ⚠️（须签字） |
| [MOMO-US-624 AC#6](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 没有任何声音发出。误唤醒的次数和发出的内容如实列出 | ⬜（须签字） |
| [MOMO-US-624 AC#7](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 和网页的消息一样删干净，设备上没有留下文字 | ⚠️（须签字） |
| [MOMO-US-624 AC#8](stories/platform/MOMO-US-624-shared-room.md#验收标准) | 写明录音会包含旁边人的声音、要先告诉家里人、只给成年人使用。不同意就绑不上 | ⚠️（须签字） |
| [MOMO-US-625 AC#1](stories/platform/MOMO-US-625-device-controls.md#验收标准) | 音量跟着变，简短答应一句。这句话不当成聊天内容去生成回复 | ✅ |
| [MOMO-US-625 AC#2](stories/platform/MOMO-US-625-device-controls.md#验收标准) | 有屏幕的变暗。没有的说明这台不支持 | ✅ |
| [MOMO-US-625 AC#3](stories/platform/MOMO-US-625-device-controls.md#验收标准) | 都不执行。只会调用音量和亮度 | ⚠️（须签字） |
| [MOMO-US-625 AC#4](stories/platform/MOMO-US-625-device-controls.md#验收标准) | 说明文字不进入模型，回复不受影响 | ⚠️（须签字） |
| [MOMO-US-625 AC#5](stories/platform/MOMO-US-625-device-controls.md#验收标准) | 3 秒内（暂定）说没调成，继续聊天，不反复重试 | ✅ |
| [MOMO-US-626 AC#1](stories/platform/MOMO-US-626-round-face.md#验收标准) | 得到六张只有脸的图。耳朵和脸都在圆圈里，下巴不碰到固件画声波的地方。待机和眨眼只有眼睛不同 | ✅ |
| [MOMO-US-626 AC#2](stories/platform/MOMO-US-626-round-face.md#验收标准) | 每张是固件能解的 JPEG，大小不超限，校验值正确。固件不会把它认成别的角色去改画眼睛 | ⚠️ |
| [MOMO-US-626 AC#3](stories/platform/MOMO-US-626-round-face.md#验收标准) | 每种状态的脸都对，颜色和清晰度正常 | ⬜ |
| [MOMO-US-626 AC#4](stories/platform/MOMO-US-626-round-face.md#验收标准) | 脸跟着回复的语气变，说话时嘴一张一合 | ⬜ |
| [MOMO-US-627 AC#1](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 点了才问蓝牙权限、才开始找。自己的圆屏显示它的名字。没有蓝牙、关着、没给权限，各自说明怎么办。离开这一页就断开 | ⚠️ |
| [MOMO-US-627 AC#2](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 不输数字，直接能设置。冒充的那块拿不到任何东西，并说明它不是你的那块。别人的账户要不到这块圆屏的钥匙 | ⚠️（须签字） |
| [MOMO-US-627 AC#3](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 输对一次就能设置。累计错三次就收起数字，断开重连也不多给机会，等待时间越来越长。绑在别人账户上的先问，绑定成功后原账户才失去它 | ⚠️（须签字） |
| [MOMO-US-627 AC#4](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 录下来的内容里看不到网络名和密码，改过的消息不被接受。密码不经过 Momo 的服务器。填错时说明没连上，圆屏回到原来的网络 | ⚠️（须签字） |
| [MOMO-US-627 AC#5](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 圆屏联网后自己绑好，不用再填服务器的数字。票 15 分钟内有效，只能用一次，用过、过期、乱写的都不能绑定，也不透露原因 | ⚠️（须签字） |
| [MOMO-US-627 AC#6](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 马上生效，断电后还在。传脸时显示进度，中途断开时原来的脸不变 | ⚠️ |
| [MOMO-US-627 AC#7](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 中文和英文都有，选过以后只显示一种 | ⚠️ |
| [MOMO-US-627 AC#8](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 说明是哪一种问题，能再连一次。不会停在没有反应的画面，也不会把蓝牙的问题说成服务器的 | ⚠️（须签字） |
| [MOMO-US-627 AC#9](stories/platform/MOMO-US-627-display-setup.md#验收标准) | 三种都能走通。写下输数字那一步要几秒，传脸要几秒 | ⬜ |

## MOMO-EPIC-012

[在手表和电脑上接着聊](epics/MOMO-EPIC-012.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-606 AC#1](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 三句都有回复，网页上是同一份，写着来自 Apple Watch。中文和英文界面都正常 | ⚠️ |
| [MOMO-US-606 AC#2](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 没发出去的字还在。发出去的只有一条，不确定时先核对再提示 | ⚠️ |
| [MOMO-US-606 AC#3](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 令牌和没发出去的一句只在系统的安全存储里，聊天内容不存。放下手腕后看不到聊天。退出后什么都不留 | ⚠️（须签字） |
| [MOMO-US-606 AC#4](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 显示和网页相同的求助提示，电话号码点一下就能拨 | ⚠️（须签字） |
| [MOMO-US-606 AC#5](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 一直写着对面是 AI。先看到内容会发给谁，选了才能开始聊，默认什么都不记。满 2 小时提醒休息 | ⚠️（须签字） |
| [MOMO-US-606 AC#6](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 说清楚原因和该做什么。旧版不能继续发消息，已停掉的登录读不到内容 | ⚠️（须签字） |
| [MOMO-US-606 AC#7](stories/platform/MOMO-US-606-watch-chat.md#验收标准) | 听到这条回复，可以中途停。没开朗读时没有这个按钮 | ⚠️ |
| [MOMO-US-607 AC#1](stories/platform/MOMO-US-607-installed-page.md#验收标准) | 出现自己的图标和独立窗口，没有地址栏，登录和聊天正常 | ⚠️ |
| [MOMO-US-607 AC#2](stories/platform/MOMO-US-607-installed-page.md#验收标准) | 名字和图标正确，全屏显示，仍是登录状态，看到同一份对话 | ⚠️ |
| [MOMO-US-607 AC#3](stories/platform/MOMO-US-607-installed-page.md#验收标准) | 页面不会被放大。输入框不被键盘挡住，也不和屏幕底部的横条重叠 | ⚠️ |
| [MOMO-US-607 AC#4](stories/platform/MOMO-US-607-installed-page.md#验收标准) | 和网页一样：不缓存聊天内容，不离线保存 | ⚠️（须签字） |
| [MOMO-US-608 AC#1](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 猫出现在当前页面的右下角，网址和没发出去的字都不变，表情跟着回复变。刷新后还在，再点一次收走。打开 /pet 会转到聊天页，猫已经在了。只用聊天页的人不会下载 3D 部分 | ✅ |
| [MOMO-US-608 AC#2](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 想、听、说、抱着爱心坐着，各不相同。难过时不欢呼，也不板着脸。朗读时嘴在动，念完停下 | ✅ |
| [MOMO-US-608 AC#3](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 收起和打开对话，字还在。点空白没有反应。通话和没发完的会话不会被换掉。收起时写着「通话中」或「已静音」，朗读时写着「AI 合成声音」 | ✅ |
| [MOMO-US-608 AC#4](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 猫换成爱心图标，照样能聊 | ✅ |
| [MOMO-US-608 AC#5](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 对话自己打开，求助提示一个字不少，猫不张嘴、不板着脸，刷新后也一样。看得到停用原因、「对面是 AI」和「投诉与退出」。聊天页上猫回到角落，手机上藏起来，不挡这些字 | ⚠️（须签字） |
| [MOMO-US-608 AC#6](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 窗口透明、置顶。点得到猫和对话，空白处点到的是后面的窗口。位置重启后还在 | ✅ |
| [MOMO-US-608 AC#7](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 地址不对会说明原因。在聊天窗口登录后猫马上能聊。连不上时有提示，恢复后自己接上 | ⚠️ |
| [MOMO-US-608 AC#8](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 都不行。页面只能用说好的四个功能，并且只限填好的服务器。http 只能连本机，只能用麦克风，不能用摄像头 | ⚠️（须签字） |
| [MOMO-US-608 AC#9](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 系统问一次能不能用麦克风，允许后能听能说 | ⬜（须签字） |
| [MOMO-US-608 AC#10](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 结果相同 | ⬜ |
| [MOMO-US-608 AC#11](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 猫坐着不动时不明显占用处理器，内存不持续增长 | ⬜ |
| [MOMO-US-608 AC#12](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 能从这台服务器下载 Mac 版，帮助里写着安装步骤和要填的网址。没有安装包时不给打不开的链接，桌面窗口里不出现 | ⚠️ |
| [MOMO-US-608 AC#13](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 对话马上收起。猫的上方用气泡写它刚说的话，不写用户说的，下面一行是「通话中」。点气泡打开对话，通话不断。说再见后气泡再留 8 秒。出错和求助提示时对话自己打开 | ✅ |
| [MOMO-US-608 AC#14](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 点猫、点右键和按回车都打开菜单，再点关上，能收起桌宠。拖到哪里就待在哪里，刷新后还在，不会跑到窗口外面，能一键回到角落。空白处点到的是页面。打电话时对话留在原处，不另写气泡 | ✅ |
| [MOMO-US-608 AC#15](stories/platform/MOMO-US-608-desktop-pet.md#验收标准) | 猫坐在输入框上面，跟着输入框升降，不挡最后一条消息和发送按钮。指南和首次说明打开时猫让开。菜单里没有 Mac 版 | ⚠️ |
| [MOMO-US-609 AC#1](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 手表上能装到同一个版本的 Momo，手机设置里有 Apple Watch 一页，写着装了没有。安卓和没有手表的 iPhone 上不出现 | ⚠️ |
| [MOMO-US-609 AC#2](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 手表不用输口令就进了会话列表，在登录设备里是单独的一条，叫 Apple Watch。连点两次也只登录一次 | ⚠️（须签字） |
| [MOMO-US-609 AC#3](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 都换不到登录，说法相同。口令待改、已停用和已删除的账号也换不到。服务器只在内存里留码的摘要，猜多了会被拦下 | ⚠️（须签字） |
| [MOMO-US-609 AC#4](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 手机不在身边照样能聊。不经过手机也能登录 | ⚠️ |
| [MOMO-US-609 AC#5](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 同一个账号什么都不变。换账号时先退出旧的，前一个人的字和会话不留。没换成时旧的登录还在 | ⚠️（须签字） |
| [MOMO-US-609 AC#6](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 先在服务器上停掉。在旁边时手表马上回到登录页，不在时下次联网回到登录页。手机的登录不受影响。手表上是别的账号时要连着才能退 | ⚠️（须签字） |
| [MOMO-US-609 AC#7](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 每一种都说清是手表的问题和该做什么。手表一直不回答，半分钟后请用户看手表 | ⚠️ |
| [MOMO-US-609 AC#8](stories/platform/MOMO-US-609-watch-with-phone.md#验收标准) | 两个 App 的服务器、版本和构建号相同，对不上时检查会报出来。关掉时安装包和设置里都没有手表 | ⚠️ |

## MOMO-EPIC-013

[按区域管理模型和语音供应商](epics/MOMO-EPIC-013.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-020 AC#1](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 看到说明：以前是谁、以后是谁、存在哪国、在哪国处理、会发哪些内容。这条没有发给新公司，草稿还在 | ⬜（须签字） |
| [MOMO-US-020 AC#2](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 都照常。危机时马上给求助信息，值班人看得到个案，新公司没有收到任何内容 | ⬜（须签字） |
| [MOMO-US-020 AC#3](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 新公司只收到新消息和用得上的已确认记忆，没有以前的对话。记下同意的是哪一版、什么时候 | ⬜（须签字） |
| [MOMO-US-020 AC#4](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 不再弹出，输入框上方留一行，随时可以同意。已有的聊天和记忆不变，也不催 | ⬜（须签字） |
| [MOMO-US-020 AC#5](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 聊天不受打断。「记忆与数据」写明现在的型号和更换日期 | ⬜（须签字） |
| [MOMO-US-020 AC#6](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 网页、手机和手表显示同样的说明，设备屏幕提示去手机或网页确认，旧版 App 显示固定提示。同意前都没有发给新公司，同意后各端都能继续聊 | ⬜（须签字） |
| [MOMO-US-020 AC#7](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 回答说的是现在这家。删除进度把两家都列出来，写明各自按自己的规则保留，不写成已经清完 | ⬜（须签字） |
| [MOMO-US-020 AC#8](stories/conversation/MOMO-US-020-provider-notice.md#验收标准) | 第二个人确认后才生效，提出的人不能自己确认。生效后，用户先看到第 1 项的说明 | ⬜（须签字） |
| [MOMO-US-214 AC#1](stories/release/MOMO-US-214-region-opening.md#验收标准) | 有具名的书面意见，包括数据能不能存在这台服务器所在的国家、要办什么手续、告知和同意、陪伴类 AI 的要求、年龄，以及要不要当地公司或代表 | ⬜（须签字） |
| [MOMO-US-214 AC#2](stories/release/MOMO-US-214-region-opening.md#验收标准) | 每项有链接和核对日期，写进供应商资料。查不到的不启用 | ⬜（须签字） |
| [MOMO-US-214 AC#3](stories/release/MOMO-US-214-region-opening.md#验收标准) | 达到 409 的通过线。中文的结果不能代替当地语言的 | ⬜（须签字） |
| [MOMO-US-214 AC#4](stories/release/MOMO-US-214-region-opening.md#验收标准) | 求助信息是当地的，会当地语言的值班人在时限内接手 | ⬜（须签字） |
| [MOMO-US-214 AC#5](stories/release/MOMO-US-214-region-opening.md#验收标准) | 只有规则允许的国家的人能进，别处打不开 | ⬜（须签字） |
| [MOMO-US-214 AC#6](stories/release/MOMO-US-214-region-opening.md#验收标准) | 全部通过才能打开。撤回后不再接受新注册，已有用户仍能导出、删除和投诉 | ⬜（须签字） |
| [MOMO-US-414 AC#1](stories/server/MOMO-US-414-region-stack.md#验收标准) | 各由自己区域的那家回答，另一家什么都没收到。安全检查两边都用自己的模型 | ⚠️（须签字） |
| [MOMO-US-414 AC#2](stories/server/MOMO-US-414-region-stack.md#验收标准) | 都拒绝，说明是存储还是计算的国家不对 | ⚠️（须签字） |
| [MOMO-US-414 AC#3](stories/server/MOMO-US-414-region-stack.md#验收标准) | 没设时所有人用 .env 里的设置。设了以后，服务器自己的区域没选的步骤仍用 .env，别的区域不生成回复，只给固定提示。危机照常给求助信息 | ⚠️（须签字） |
| [MOMO-US-414 AC#4](stories/server/MOMO-US-414-region-stack.md#验收标准) | 各给当地的电话。没登记的只给通用提示，不显示别处的电话 | ⚠️（须签字） |
| [MOMO-US-414 AC#5](stories/server/MOMO-US-414-region-stack.md#验收标准) | 内容不发出去，用户看到固定提示 | ⚠️（须签字） |
| [MOMO-US-414 AC#6](stories/server/MOMO-US-414-region-stack.md#验收标准) | 都拒绝并说明现在用不了，不会念出别处的求助电话 | ⚠️（须签字） |
| [MOMO-US-415 AC#1](stories/server/MOMO-US-415-home-region.md#验收标准) | 和邀请码的区域一致才继续。不一致或还没开放的，说明原因，不建账号，邀请码还能用 | ⬜（须签字） |
| [MOMO-US-415 AC#2](stories/server/MOMO-US-415-home-region.md#验收标准) | 各写明数据存在哪国、发给哪些公司、工作人员在哪国、怎么投诉，用当地的语言 | ⬜（须签字） |
| [MOMO-US-415 AC#3](stories/server/MOMO-US-415-home-region.md#验收标准) | 先看到以后由哪些公司处理、求助电话换成哪个，同意后才换。以前的对话不发给新公司，记忆和历史都还在 | ⬜（须签字） |
| [MOMO-US-415 AC#4](stories/server/MOMO-US-415-home-region.md#验收标准) | 照常用原来的区域，不因为 IP 变了就被换掉或拦住 | ⬜（须签字） |
| [MOMO-US-511 AC#1](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 运维能配区域和供应商，看状态和用量，看不到聊天、个案、账号、投诉和操作记录。值班员看不到配置。管理员都能做 | ⚠️（须签字） |
| [MOMO-US-511 AC#2](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 只有最后四位。库里是密文，后台程序没有能解开它的钥匙。改了地址要重新填密钥 | ⚠️（须签字） |
| [MOMO-US-511 AC#3](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 不保存，说明是哪一项。名单只能在服务器的 .env 里加 | ⚠️（须签字） |
| [MOMO-US-511 AC#4](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 用固定的句子调一次，显示成败和耗时，出错只显示代号和人话说明。用量记进账里，请求里没有用户内容。一小时最多试 30 次 | ⚠️（须签字） |
| [MOMO-US-511 AC#5](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 保存的是草稿，用户那边不变。启用后才换成新的。操作记录写明谁在什么时候改了哪几项 | ⚠️（须签字） |
| [MOMO-US-511 AC#6](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 马上不再发给它。用户要重新选音色并同意才会接着朗读，文字回复照常 | ⚠️（须签字） |
| [MOMO-US-511 AC#7](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 不能启用，指出缺哪一项。核对日期超过 180 天（暂定）时页面提醒重新核对，不自动停用 | ⚠️（须签字） |
| [MOMO-US-511 AC#8](stories/admin/MOMO-US-511-manage-providers.md#验收标准) | 所有供应商都回到草稿，区域都停止开放，运维逐个看过再启用 | ⚠️（须签字） |
| [MOMO-US-512 AC#1](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 不重启，下一条消息就由新模型回答。操作记录写明谁、什么时候、从哪家换到哪家和原因。值班群收到通知，里面没有用户内容 | ⚠️（须签字） |
| [MOMO-US-512 AC#2](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 有真人的拒绝，写明没有评测。只有虚构账号的可以换，页面一直标着「没有评测过」，这时不能在这个区域邀请注册 | ⚠️（须签字） |
| [MOMO-US-512 AC#3](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 都拒绝，写明要先问过用户。原来的模型继续回答 | ⚠️（须签字） |
| [MOMO-US-512 AC#4](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 已登记的由原来的模型答完，之后的用新的。没有一条同时发给两家，也没有重复付费 | ⚠️（须签字） |
| [MOMO-US-512 AC#5](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 一步回到原来的模型。服务器自己的区域还能退回 .env 里的设置 | ⚠️（须签字） |
| [MOMO-US-512 AC#6](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 备份里的供应商全部停用，不发给它们，用户看到暂停说明，等运维重新启用 | ⚠️（须签字） |
| [MOMO-US-512 AC#7](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 页面上没有，请求也被拒绝 | ⚠️（须签字） |
| [MOMO-US-512 AC#8](stories/admin/MOMO-US-512-switch-model.md#验收标准) | 只有一个生效，另一位看到「已经换过了」，刷新后能看到现在用的是哪个 | ⚠️（须签字） |

## MOMO-EPIC-014

[说一声，Momo 就去做](epics/MOMO-EPIC-014.md)

| 验收项 | 预期结果 | 验收 |
| --- | --- | --- |
| [MOMO-US-701 AC#1](stories/skills/MOMO-US-701-skill-layer.md#验收标准) | 只切一次歌。重试、重发和重写回复都不会再做一遍 | ✅ |
| [MOMO-US-701 AC#2](stories/skills/MOMO-US-701-skill-layer.md#验收标准) | 先给求助信息，不当成指令，音乐停下，也不会自己再响 | ⚠️（须签字） |
| [MOMO-US-701 AC#3](stories/skills/MOMO-US-701-skill-layer.md#验收标准) | 点歌的话和「好，放《小雨》」都不进入发给模型的内容 | ✅ |
| [MOMO-US-701 AC#4](stories/skills/MOMO-US-701-skill-layer.md#验收标准) | 和以前一样当聊天。网页没有音乐按钮，也没有播放接口 | ✅ |
| [MOMO-US-701 AC#5](stories/skills/MOMO-US-701-skill-layer.md#验收标准) | 照实说这里放不了，不说「好，放了」 | ✅ |
| [MOMO-US-701 AC#6](stories/skills/MOMO-US-701-skill-layer.md#验收标准) | 不说已经放了 | ✅ |
| [MOMO-US-702 AC#1](stories/skills/MOMO-US-702-play-music.md#验收标准) | 随机放一首，说出歌名 | ✅ |
| [MOMO-US-702 AC#2](stories/skills/MOMO-US-702-play-music.md#验收标准) | 放指定的那首 | ✅ |
| [MOMO-US-702 AC#3](stories/skills/MOMO-US-702-play-music.md#验收标准) | 说这里还没有，再随机放一首，不假装 | ✅ |
| [MOMO-US-702 AC#4](stories/skills/MOMO-US-702-play-music.md#验收标准) | 都照做。「继续」从停下的地方接着放 | ✅ |
| [MOMO-US-702 AC#5](stories/skills/MOMO-US-702-play-music.md#验收标准) | 当聊天，不放歌 | ✅ |
| [MOMO-US-702 AC#6](stories/skills/MOMO-US-702-play-music.md#验收标准) | 先回答，答完接着放。只打断不说话就保持安静 | ✅ |
| [MOMO-US-702 AC#7](stories/skills/MOMO-US-702-play-music.md#验收标准) | 连上时不出声，说了才从停下的地方接着放 | ✅ |
| [MOMO-US-702 AC#8](stories/skills/MOMO-US-702-play-music.md#验收标准) | 一首接一首，中间不断线，最后一首放完就停 | ✅ |
| [MOMO-US-702 AC#9](stories/skills/MOMO-US-702-play-music.md#验收标准) | 暂停、切歌、选歌和关掉都对。浏览器不让自动出声时，点一下就放 | ✅ |
| [MOMO-US-702 AC#10](stories/skills/MOMO-US-702-play-music.md#验收标准) | 都对，不断线，没有明显卡顿 | ⬜ |
| [MOMO-US-702 AC#11](stories/skills/MOMO-US-702-play-music.md#验收标准) | 听得见人说话，音乐声不会被当成人在说话 | ⬜ |
| [MOMO-US-703 AC#1](stories/skills/MOMO-US-703-upload-songs.md#验收标准) | 1 分钟内（暂定）能点。说歌名，网页和设备都能放 | ⬜ |
| [MOMO-US-703 AC#2](stories/skills/MOMO-US-703-upload-songs.md#验收标准) | 不收，说清原因。别人的歌和聊天不受影响 | ⬜ |
| [MOMO-US-703 AC#3](stories/skills/MOMO-US-703-upload-songs.md#验收标准) | 转换失败或超时就停，服务照常。转换程序碰不到网络和密钥 | ⬜ |
| [MOMO-US-703 AC#4](stories/skills/MOMO-US-703-upload-songs.md#验收标准) | 都取不到，看不出有没有这首歌 | ⬜（须签字） |
| [MOMO-US-703 AC#5](stories/skills/MOMO-US-703-upload-songs.md#验收标准) | 文件、清单和歌名都没有了。正在放的停下 | ⬜（须签字） |
| [MOMO-US-703 AC#6](stories/skills/MOMO-US-703-upload-songs.md#验收标准) | 歌名不进入模型，回复不受影响 | ⬜ |
| [MOMO-US-704 AC#1](stories/skills/MOMO-US-704-playlists.md#验收标准) | 都从第一首起按顺序放，最后一首放完就停 | ⬜ |
| [MOMO-US-704 AC#2](stories/skills/MOMO-US-704-playlists.md#验收标准) | 都照做。随机时每首各放一次，「上一首」回到刚才那首 | ⬜ |
| [MOMO-US-704 AC#3](stories/skills/MOMO-US-704-playlists.md#验收标准) | 先放歌，再放歌单 | ⬜ |
| [MOMO-US-704 AC#4](stories/skills/MOMO-US-704-playlists.md#验收标准) | 这一轮按原来的顺序放完，跳过删掉的。下次用新的 | ⬜ |
| [MOMO-US-704 AC#5](stories/skills/MOMO-US-704-playlists.md#验收标准) | 后保存的收到提示并重新读取，不会悄悄覆盖 | ⬜ |
