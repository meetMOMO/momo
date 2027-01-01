# 交付路线图

2026-12-27 更新 · [未完成需求与前置](status-overview.md#未完成需求) · [逐项验收证据](capability-matrix.md) · [负责人与待交付](owners.md) · [需求评审](plans/2026-12-24-requirements-review.md) · [决策 D-29](decisions.md#d-29-先让受邀的成年人用网页打字聊天其他暂缓)

**下一个目标只有一个：让第一批受邀的成年人用网页打字聊天。** 现在在第 0 阶段。首批用户已经定下，是[住在中国大陆的成年熟人](decisions.md#d-31-第一批只邀请住在中国大陆的熟人)。接下来换掉泄露的凭据、定下负责人，再用准备上线的模型试聊七天，然后才邀请真人。

## 六个阶段

**按出口条件推进，不按日期。** 上一阶段的条件没有全部满足，就不进入下一阶段。

| 阶段                              | 目标                         | 出口条件                                                                                                                           | 达不到时                               |
| --------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| [0 收口](#0-收口)                 | 安全、有人负责、状态可信     | 泄露的凭据已更换，至少有安全和隐私负责人，首批用户和市场已定。托管 CI 至少成功一次，状态总览和代码一致                             | 不开新故事                             |
| [1 候选版试聊](#1-候选版试聊)     | 知道值不值得继续             | [211](stories/release/MOMO-US-211-free-trial.md) 按事先写好的规则得出「继续」。生成和安全检查的模型已选定，95% 的回复在 5 秒内显示 | 211 得出「停下」时先改产品，不邀请真人 |
| [2 邀请内测](#2-邀请内测)         | 第一批真实成年人安全地用起来 | 连续 168 小时运行观测合格，没有泄露，也没有未审内容外发。每个危机个案都有人在时限内接手。有真实的回访、记忆确认和「记错了」数据    | 停止邀请，保留已有用户的导出和删除     |
| [3 一个新入口](#3-一个新入口)     | 证明在网页之外也有人用       | 选中的入口通过真机验收，内测用户用它的次数不低于网页                                                                               | 退回网页，另一个入口继续等             |
| [4 公开上线准备](#4-公开上线准备) | 合规、付得起、能应对陌生人   | 安全评估和各项备案有结果，单人成本低于收费或预算，[508](stories/admin/MOMO-US-508-launch-tightening.md) 全部通过                   | 继续邀请制                             |
| 5 以后                            | 从「记得住」到「陪得久」     | 第二个入口、[第二个区域](#按区域管理供应商)、多角色等，每次只选一个，先写判定规则再开发                                            | —                                      |

原 12 周计划的终点不变：2027 年 3 月 10 日前写出[评估报告](stories/release/MOMO-US-201-evaluation.md)和[发布决定](stories/release/MOMO-US-203-release-decision.md)，可以写「暂不开放」。

## 0 收口

| 工作                                                                                     | 谁来做   | 现状                                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 更换线上的账号口令和备份密钥                                                             | 负责人   | [更换步骤](../docs/rotate-credentials.md)已写好，部署新版本后是两条命令。这一项最急，不等别的                                                                  |
| 填[负责人表](owners.md)，至少先定安全和隐私                                              | 负责人   | [分工办法](decisions.md#d-32-四个人分担七个角色安全和隐私不由写代码的人担任)已定，四个人分担七个角色。姓名都还没有填。安全和隐私两位不能写过本项目的代码       |
| 定下首批用户                                                                             | 负责人   | 已定，见 [D-31](decisions.md#d-31-第一批只邀请住在中国大陆的熟人)                                                                                              |
| 定下用谁的名义备案，并[问法务](plans/2026-12-25-stage-0-decisions.md#要问法务的)五个问题 | 负责人   | 未定。最要紧的一问是小范围邀请算不算向公众提供，它决定安全评估要不要提前。2026-12-26 又加了[四个跨境的问题](plans/2026-12-26-regional-providers.md#要问法务的) |
| 决定签字方式                                                                             | 负责人   | 已定，按控制域签，见 [D-33](decisions.md#d-33-安全与隐私验收按控制域签字)。检查脚本已经认签字单                                                                |
| 恢复托管 CI                                                                              | 负责人   | 已恢复，`main` 上的 CI 已经连续通过。还要在仓库设置里把它设为合并条件                                                                                          |
| 管理后台收尾                                                                             | 会话开发 | [404](stories/server/MOMO-US-404-invited-signup.md)、[501 至 507 和 509](epics/MOMO-EPIC-008.md) 的代码已合入 `main`，等验收                                   |

## 1 候选版试聊

**试聊用准备上线的模型和配置。** 现有的安全、记忆和语气证据来自本机 `qwen3:8b`，服务器上生成回复的是 `qwen-plus-character`，结果不能沿用。本机的结果留作回归。

1. **在境内准备一台显卡服务器。** 规格见[邀请真人前要换的机器](plans/2026-12-22-server-version.md#邀请真人前要换的机器)。要花钱，由负责人决定。
2. **选定模型。** 做完[换模型后重测 409](stories/server/MOMO-US-409-external-eval.md) 和[自托管千问 403](stories/server/MOMO-US-403-gpu-model.md)。安全检查单独选型，至少比较一个更大的自托管模型，因为现在的 8B 在新写的 136 句里[漏了 10 句](plans/2026-12-22-live-check.md#危机误分流)。**百炼的型号只选在内地计算的**，10 月 13 日起上线的[不一定是](plans/2026-12-26-regional-providers.md#现在就要处理的两件事)。
3. **打开安全检查，在服务器候选版上试聊。** 只用虚构账号，关闭问候和语音，构建和配置固定不变：
   - [人工试聊和盲评 207](stories/release/MOMO-US-207-chat-review.md) AC2 至 AC4。
   - [七天脚本试聊 210](stories/release/MOMO-US-210-seven-day-trial.md)，只验跨天机制。
   - [自由试聊 211](stories/release/MOMO-US-211-free-trial.md)，看有没有人愿意聊下去。产品负责人要在第一天之前写下判定规则。
4. **同时收齐不依赖服务器的验收。** [安全运营就绪 011](stories/conversation/MOMO-US-011-safety-readiness.md) 的独立留出集、[时间追问 105](stories/memory/MOMO-US-105-temporal-recall.md)、[Momo 自己的喜好 010](stories/conversation/MOMO-US-010-companion-preferences.md)、[首次使用 112](stories/memory/MOMO-US-112-onboarding-consent.md)、[待确认提示 113](stories/memory/MOMO-US-113-pending-review.md)、[不保存告知 114](stories/memory/MOMO-US-114-unsaved-notice.md) 和[回复反馈 012](stories/conversation/MOMO-US-012-reply-feedback.md)。第一批只用中文，[换语言 007](stories/conversation/MOMO-US-007-language.md) 和[跨语言记忆 109](stories/memory/MOMO-US-109-language-memory.md) 已暂缓。010 的第 4 项要等[模型切换 008](stories/conversation/MOMO-US-008-model-switch.md) 恢复，这里只收其余各项。

[理解层评估 209](stories/release/MOMO-US-209-understanding-eval.md) 不拦这一阶段。两位标注人到位前，意图、人物和习惯识别沿用规则。

## 2 邀请内测

**先请 10 人，连续 168 小时观测合格后加到 30 人。** 打开邀请注册前，[准入 206](stories/release/MOMO-US-206-trial-admission.md) 和它的全部前置都要通过。现在离得最远的是这几项：

- **备份和恢复。** [402](stories/server/MOMO-US-402-deploy-backup.md) 的异地备份、恢复命令，以及恢复后已删内容不回来，都已写好并在本机演练过。还差负责人定异地存放位置和保留天数，再在真实服务器上打开每日备份。
- **备案。** 境内的服务器只用 IP 访问也要备案，合计最长约 22 个工作日。如果法务认为小范围邀请也算向公众提供，安全评估和算法备案要从第 4 阶段提前到这里。
- **供应商怎么处理数据。** 按 [205](stories/release/MOMO-US-205-data-routing.md) 核对百炼每个型号在哪里计算。MiniMax 国内站可能拿内容训练，要先书面撤回，或只留百炼的音色。
- **签字。** 按 [D-33](decisions.md#d-33-安全与隐私验收按控制域签字) 分 14 个控制域签，要等第 1 阶段固定版本。需求检查已经认签字单，怎么签见[需求约定](CONVENTIONS.md#按控制域签字)。
- **有人接手。** 值班表、值班群、核对过的求助热线，并按 [011](stories/conversation/MOMO-US-011-safety-readiness.md) 和 [504](stories/admin/MOMO-US-504-crisis-cases.md) 演练。
- **用户保护和账号。** [013](stories/conversation/MOMO-US-013-user-protection.md) 的未成年人处理已经写完，还差具名人员复核。[014](stories/conversation/MOMO-US-014-account-lifecycle.md) 的账号找回也写完了，忘了口令可以用[恢复码](stories/admin/MOMO-US-509-recovery-code.md)或管理员发的临时口令，同样还差具名人员复核。[法规对照](plans/2026-12-24-requirements-review.md#法规对照)里还有几处没有对应的验收项，要先请法务确认。
- **产品问题的固定答案。** [017](stories/conversation/MOMO-US-017-product-answers.md) 已写好，还要用真实模型测没认出来的问法，照着答案在网页上做一遍，并请具名人员签字。
- **故障告警和密钥管理。** [412](stories/server/MOMO-US-412-fault-alerts.md) 已写好，等验收，要先部署带它的版本，填值班群的地址，再定服务器外的检查放在哪里。[413](stories/server/MOMO-US-413-secret-care.md) 的提交检查和两条更换命令已写好，等验收，线上要先部署带它们的版本才能用。没有打开服务器外的检查，就不知道每周 99% 的可用性有没有达到。
- **打开注册时自动核对。** 206 AC5 已实现。少了值班表、送到过值班群的测试通知、核对过的求助热线、36 小时内的异地备份或 409 的结论，新的注册就停下。

从空服务器到发出邀请码要做的事，按顺序写在[开放清单](../docs/first-invitations.md)里，和[邀请文案](../docs/invitation.md)一样还是草稿，等负责人核对。

邀请开始后，启动 [201 AC3 的连续 168 小时观测](stories/release/MOMO-US-201-evaluation.md#验收标准)，并按 [213](stories/release/MOMO-US-213-model-recheck.md) 定期重测外部模型。第一批只开放打字。要开放说话或朗读，按[渠道启用条件](verification-report.md#渠道启用条件)单独决定。

## 3 一个新入口

**手机和小智设备只选一个做真机验收，先按手机准备。** 手机是一个人用，记忆能完整发挥。设备常放在客厅，[默认不记新的事，也不说私事](decisions.md#d-28-小智设备默认不记新的事也不说私事)，还要面对旁人使用和弱网。进入这一阶段前，由负责人看第 2 阶段的数据最后确认。

两边的代码都已写好，共 14 条故事，停在现状，见[接入计划](plans/2026-12-24-platform-access.md)。选中的入口要能说话，所以[自托管语音识别 410](stories/server/MOMO-US-410-self-hosted-asr.md) 在这一阶段随之上线。

## 4 公开上线准备

- 安全评估、算法备案、域名和 App 备案。它们都还没有负责人和材料清单。
- [收紧后台 508](stories/admin/MOMO-US-508-launch-tightening.md)，工作人员看不到聊天，也改不了口令。
- 目标地区的[容量复验 204 AC3](stories/release/MOMO-US-204-deployment.md#验收标准)，以及收费方案和停止服务时的告知办法。

## 暂缓的故事

下面 19 条不服务于第一批真人，状态是 `Deferred`。代码、验收项和证据都保留，开关保持关闭。后八条是 2026-12-27 加的，见 [D-42](decisions.md#d-42-又有八条故事暂缓补登故障告警和密钥管理)。原因和恢复条件写在各自文件的开头。

| 故事                                                                                                                                                           | 是什么                   | 什么时候再看                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| [006](stories/conversation/MOMO-US-006-continuity.md)、[108](stories/memory/MOMO-US-108-projection.md)、[208](stories/release/MOMO-US-208-letta-evaluation.md) | Letta 的身份和记忆       | 有新的对照结果时，按 [D-09](decisions.md#d-09-letta-只留在评估应用) 重新评审                                                       |
| [301](stories/beta/MOMO-US-301-greeting.md)                                                                                                                    | 固定的一句站内问候       | 不做，由 [308](stories/beta/MOMO-US-308-ask-after-event.md) 接替                                                                   |
| [305](stories/beta/MOMO-US-305-local-tts.md)                                                                                                                   | 开发机上的本机朗读       | 需要不出本机的朗读时                                                                                                               |
| [306](stories/beta/MOMO-US-306-speaker-verification.md)、[407](stories/server/MOMO-US-407-server-speaker.md)                                                   | 只听我的声音             | 真人用上连续聊天，旁人误入成为实际问题时                                                                                           |
| [307](stories/beta/MOMO-US-307-speaker-identity.md)                                                                                                            | 记录旁人的声纹           | 不做。要恢复须先由隐私负责人重新评审                                                                                               |
| [019](stories/conversation/MOMO-US-019-identity-migration.md)                                                                                                  | 迁移到外部登录服务       | 决定换登录服务时，见 [D-34](decisions.md#d-34-迁移到外部登录服务单独成一条故事暂缓)                                                |
| [415](stories/server/MOMO-US-415-home-region.md)、[214](stories/release/MOMO-US-214-region-opening.md)                                                         | 第二个区域               | 选定第二个区域，并问过当地律师时                                                                                                   |
| [007](stories/conversation/MOMO-US-007-language.md)、[109](stories/memory/MOMO-US-109-language-memory.md)                                                      | 换语言和跨语言记忆       | 要请说英文的人时                                                                                                                   |
| [008](stories/conversation/MOMO-US-008-model-switch.md)                                                                                                        | 开发机上在聊天里切换模型 | 要让试聊的人自己选模型时                                                                                                           |
| [118](stories/memory/MOMO-US-118-reworded-recall.md)                                                                                                           | 换个说法也能想起         | 第一批用户说想不起来，并且能在服务器上用 8B 测时                                                                                   |
| [606](stories/platform/MOMO-US-606-watch-chat.md)                                                                                                              | Apple Watch              | 第 3 阶段选了手机，并且手机通过真机验收后                                                                                          |
| [703](stories/skills/MOMO-US-703-upload-songs.md)、[704](stories/skills/MOMO-US-704-playlists.md)                                                              | 上传自己的歌和歌单       | 负责人定下[三件事](plans/2026-12-26-skills.md#要你定的三件事)，并且 [702](stories/skills/MOMO-US-702-play-music.md) 通过真机验收后 |
| [020](stories/conversation/MOMO-US-020-provider-notice.md)                                                                                                     | 换供应商先告诉用户       | 要换公司，或者要开第二个区域时                                                                                                     |

[单段录音 303](stories/beta/MOMO-US-303-voice-input.md) 和[连续聊天 304](stories/beta/MOMO-US-304-continuous-voice.md) 没有暂缓，因为[服务器版语音 405](stories/server/MOMO-US-405-server-asr.md) 用的是同一套行为。它们不拦第 1、2 阶段。

## 按区域管理供应商

2026-12-26 登记，代码当天写好大半。运维在后台设区域，换回复模型，管理朗读和识别的供应商，不同区域的用户用不同的供应商。**服务器只有一台，所有人的数据都存在它所在的国家**，所以只能开放允许这样做的区域。法规核对和取舍见[计划](plans/2026-12-26-regional-providers.md)和[决策 D-38](decisions.md#d-38-一台服务器服务多个区域由运维在后台配供应商)。

**这几条不拦第一批邀请，也不改各阶段的出口条件。** 不在后台配的话，照旧用服务器上的 `.env`。

| 顺序 | 故事                                                                          | 现状和下一步                                                              |
| ---- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1    | [按区域选供应商 414](stories/server/MOMO-US-414-region-stack.md)              | 代码已写好，等具名签字                                                    |
| 2    | [在后台管理供应商 511](stories/admin/MOMO-US-511-manage-providers.md)         | 代码已写好。第 1 阶段用真实供应商各试一次，比较候选模型和换朗读都不用重启 |
| 3    | [在后台换回复模型 512](stories/admin/MOMO-US-512-switch-model.md)             | 代码已写好，等具名签字。第二个人确认移到 020                              |
| 4    | [换供应商先告诉用户 020](stories/conversation/MOMO-US-020-provider-notice.md) | 暂缓。**邀请真人以后要换公司的话，必须先通过**，在那之前后台不让换        |
| 5    | [选居住地、换区域 415](stories/server/MOMO-US-415-home-region.md)             | 暂缓，等选定第二个区域。现在由邀请码决定区域                              |
| 6    | [开放新区域前的核对 214](stories/release/MOMO-US-214-region-opening.md)       | 暂缓，同上。每开一个区域各验收一次                                        |

**第二个区域建议等第 2 阶段有了真人数据再选**，由负责人决定。先问清那里的人的数据能不能存在这台服务器上。

## 新登记的需求

来自 [letta-code 第二轮对照](plans/2026-12-24-letta-code-review.md)，2026-12-24 登记。原定第 0 阶段收口后才开工，负责人当天要求完成全部需求，所以提前做了。代码都已写好，剩下真实模型实测和具名签字。**这几条都会改变回复，要在七天试聊固定构建之前合并，否则等试聊结束。** 其中 017 是[准入 206](stories/release/MOMO-US-206-trial-admission.md) 的前置，其余五条不拦邀请。六条都没有加进第 1 阶段的出口条件。

| 顺序 | 故事                                                                               | 什么时候做完                                                                |
| ---- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1    | [打招呼和道谢时不追着问 018](stories/conversation/MOMO-US-018-fewer-follow-ups.md) | 七天试聊固定构建之前                                                        |
| 2    | [聊久了也记得开头 016](stories/conversation/MOMO-US-016-long-chat.md)              | 七天试聊固定构建之前                                                        |
| 3    | [产品问题的固定答案 017](stories/conversation/MOMO-US-017-product-answers.md)      | **邀请真人前必须通过。** 最好也赶在七天试聊固定构建之前，免得试聊后再改回复 |
| 4    | [「帮我记住」 115](stories/memory/MOMO-US-115-remember-this.md)                    | 第 1 阶段。赶不上固定构建就等试聊结束，不在试聊中途改                       |
| 5    | [换个说法也能想起 118](stories/memory/MOMO-US-118-reworded-recall.md)              | 已暂缓，开关默认关闭                                                        |
| 6    | [聊天里更正 119](stories/memory/MOMO-US-119-spoken-correction.md)                  | 随固定构建一起试聊                                                          |

## 还没登记的新需求

[评审建议的 9 条](plans/2026-12-24-requirements-review.md#新需求建议)里，「帮我记住这个」已登记为 115，说「不聊了」就停下已登记为 [015](stories/conversation/MOMO-US-015-leave-freely.md)，停用时保留用户权利已登记为 [510](stories/admin/MOMO-US-510-keep-rights.md)。后两条的代码已写好，等验收，要不要列为准入前置还没定，见 [D-35](decisions.md#d-35-想走就能走和停用时保留用户权利提前开发)。[故障主动告警 412](stories/server/MOMO-US-412-fault-alerts.md) 和[密钥管理 413](stories/server/MOMO-US-413-secret-care.md) 在 2026-12-27 登记，见 [D-42](decisions.md#d-42-又有八条故事暂缓补登故障告警和密钥管理)。[安排过后先问一句 308](stories/beta/MOMO-US-308-ask-after-event.md) 在 2027-01-01 登记，见 [D-49](decisions.md#d-49-momo-可以先开口只问用户确认过的安排)。其余 3 条还没有登记，**上面的出口条件不含它们**。登记后再排进对应阶段：

| 建议放在  | 内容             |
| --------- | ---------------- |
| 第 1 阶段 | 在对话里确认记忆 |
| 第 2 阶段 | 单人成本统计     |
| 第 3 阶段 | 每周回顾         |

## 历史安排

[v0.5 的逐日安排和实测结果](plans/2026-12-22-roadmap.md) · [模型切换 008](stories/conversation/MOMO-US-008-model-switch.md) · [中英及历史模型批次](plans/2026-12-17-multilingual.md) · [12 月 17 日会话基线](plans/2026-12-17-tryout.md#本机基线) · [12 月 19 日记忆复验](plans/2026-12-19-recall.md) · [12 月 20 日复验](plans/2026-12-20-v05.md) · [冻结复查材料](plans/2026-12-22-freeze.md) · [12 月 22 日实机核对](plans/2026-12-22-live-check.md) · [开发方案与源码对照](plans/2026-12-17-companion.md)
