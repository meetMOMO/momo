---
id: MOMO-EPIC-006
title: 本机语音实验
---

# 本机语音实验

内部试聊者可以在本机用语音输入文字、听 Momo 朗读回复，并让连续聊天只听自己的声音。这些实验用来判断语音是否值得做成渠道，结果不计入文本内测版的进度。

## 范围边界

2026-12-21 从[独立 Beta](MOMO-EPIC-004.md) 分出，五条故事的验收项和证据不变。只在[独立本机环境](../../docs/local-voice.md)用虚构账号试用，文本试聊显式关闭语音输入和朗读。开发栈默认提供本机转写，收音须用户主动发起，朗读默认关闭。不包含站外推送、声音克隆或实时打断朗读。

非目标：不向真实用户提供。要作为渠道开放时，按[渠道启用条件](../verification-report.md#渠道启用条件)和[回复朗读 302](../stories/beta/MOMO-US-302-speech.md) 另行验收。

2026-12-24 起，305、306 和 307 [暂缓](../roadmap.md#暂缓的故事)。303 和 304 保留，因为[服务器版语音 405](../stories/server/MOMO-US-405-server-asr.md) 用的是同一套行为。[人工试聊 207](../stories/release/MOMO-US-207-chat-review.md) 有反馈前，不新增这里的工作，见[需求评审 R13](../plans/2026-12-17-requirements-review.md#r13-首周范围蔓延)。

## 本机回复朗读

[回复朗读 302](../stories/beta/MOMO-US-302-speech.md) 规定哪些回复可以朗读、何时停止和怎样验收。[本机朗读 305](../stories/beta/MOMO-US-305-local-tts.md) 用同一音色验证 Momo 能否跟上用户从报喜到失落的变化，同时测量等待时间。按[本机语音验证计划](../plans/2026-12-22-roadmap.md#本机语音验证)单独记录候选结果，打字即可参与试听。

## 本机语音输入

| 模式                                                            | 怎么说                             | 什么时候发送                     | 什么时候停止收音           |
| --------------------------------------------------------------- | ---------------------------------- | -------------------------------- | -------------------------- |
| [单段录音 303](../stories/beta/MOMO-US-303-voice-input.md)      | 点一次开始录音，再点一次结束       | 录完转写后直接发送，可在本页回听 | 每条录完或取消即停止       |
| [连续聊天 304](../stories/beta/MOMO-US-304-continuous-voice.md) | 点一次接通，自然停顿，接着聊下一句 | 每次说完一段，自动发送转写文字   | 静音时暂停收音，挂断后结束 |

两种模式都只发送文字。普通通话中仅浏览其他会话时继续发往原会话，新通话接管时结束旧通话。启用 306 时切换会话即结束通话。Momo 仍以文字回复，开启麦克风不会打开[回复朗读](../stories/beta/MOMO-US-302-speech.md)，也不会发出已有草稿。

**[只听我的声音 306](../stories/beta/MOMO-US-306-speaker-verification.md)。** 连续聊天可选的本机声纹验证，默认关闭。试聊者主动录入声音后，只有匹配的发言才进入转写。旁人单独说话时跳过这一段，判断不清时提示重说。本人的声纹只在本次通话的本机内存中使用，通话结束即清除。两人同时说话仍可能收进旁人的内容。

**[新声纹与关系图谱 307](../stories/beta/MOMO-US-307-speaker-identity.md)。** 用户另行开启记录后，Momo 将陌生声音列为待确认项。用户可以选中[身边的人](../stories/memory/MOMO-US-110-people.md)里的已有节点，也可以补充称呼和关系后确认新人。再次匹配时显示对应人物，旁人的话仍不转写、不发送。

**语音检测和转写。** 在浏览器内用 [Auricle](https://github.com/himanshu007-creator/auricle) 做语音活动检测（VAD）。[检测器](https://himanshu007-creator.github.io/auricle/docs.html)提示可能开口时只更新界面，误触发就复原。确认人声后按各模式的规则决定一条消息的边界。一个语音片段结束不一定表示用户说完了。此处的 VAD 与[角色情绪维度](../../README.md#32-让情绪在当轮生效)无关。

**数据去向。** 先用 MLX Audio 和 [Qwen3-ASR-1.7B 8-bit](https://huggingface.co/mlx-community/Qwen3-ASR-1.7B-8bit) 在本机转写，不调用云端识别，不使用 Auricle 的对话后端。未发片段取消即丢弃。已发消息可在当前页面回听，刷新、删除或退出后旧地址应失效。录音和未发送的转写文字不进入文件、数据库、持久缓存、日志或遥测。只有发送后的文字才进入 Momo 现有的[输入检查和审核](../stories/conversation/MOMO-US-002-safe-delivery.md)、[模型选择](../stories/conversation/MOMO-US-008-model-switch.md)及记忆授权流程。

## 故事

[归属故事与进度](../status-overview.md#momo-epic-006) · [逐项验收](../capability-matrix.md#momo-epic-006)
