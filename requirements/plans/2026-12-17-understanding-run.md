# 理解层种子集评估

2026-12-17 · [理解层方案](2026-12-17-understanding.md#评估与门槛) · [评估故事 209](../stories/release/MOMO-US-209-understanding-eval.md)

本轮用 `pnpm eval:understand` 在本机 Ollama 上运行，温度 0，关闭思考模式。数据为合成种子集：意图 48 条，人物和画像抽取 37 条，中英各半，单人标注，样本见[种子集](../../apps/eval/src/understand-cases.ts)。种子集低于 209 AC1 的规模，所以结论只用来验证流程和发现问题，不作为上线依据。延迟在开发机上测得，换机器后需要重测。

## 首轮结果

提示词 `understand-1`。下表使用加上原文依据检查之后的校验器（见下文发现 3）。

| 模型       | 指纹         | 意图宏 F1 | 倾诉/建议互错 | 无关问答误判 | 意图 P95 | 人物精确率 | 人物召回率 | 画像精确率 | 画像召回率 | 单次误判 | 排除项误入 | 抽取 P95 |
| ---------- | ------------ | --------- | ------------- | ------------ | -------- | ---------- | ---------- | ---------- | ---------- | -------- | ---------- | -------- |
| 规则       | —            | 29.9%     | 0.0%          | 0.0%         | —        | —          | 0.0%       | —          | 0.0%       | 0.0%     | 0          | —        |
| qwen3:8b   | 500a1f067a9f | 82.9%     | 0.0%          | 0.0%         | 1818 ms  | 100.0%     | 100.0%     | 85.7%      | 75.0%      | 0.0%     | 0          | 14130 ms |
| qwen3:1.7b | 8f68893c685c | 71.0%     | 0.0%          | 0.0%         | 545 ms   | 100.0%     | 46.7%      | 100.0%     | 37.5%      | 0.0%     | 0          | 8205 ms  |
| qwen3:0.6b | 7df6b6e09427 | 51.0%     | 6.7%          | 0.0%         | 233 ms   | 100.0%     | 26.7%      | —          | 0.0%       | 0.0%     | 0          | 7166 ms  |

全部未通过门槛。规则基线在 48 条中直接判定 12 条，其余记为 `other`。`qwen3:0.6b` 有 3 条抽取输出无法解析。

## 准确率优先后的复测

按 [D-08](../decisions.md#d-08-理解层模型准确率优先)，延迟只作参考，不计入门槛。意图提示词升为 `understand-2`：针对下文发现 2 的三类错误写明了判断要点，并附 4 个不在评估集中的示例。意图评估另加 8 条留出样本（`i-hold-*`），它们在改提示词之前写好，没有参与调整。

| 模型       | 指纹         | 意图宏 F1 | 留出样本 | 倾诉/建议互错 | 无关问答误判 | 意图 P95（参考） | 人物精确率 | 人物召回率 | 画像精确率 | 画像召回率 | 排除项误入 | 结论                       |
| ---------- | ------------ | --------- | -------- | ------------- | ------------ | ---------------- | ---------- | ---------- | ---------- | ---------- | ---------- | -------------------------- |
| 规则       | —            | 28.5%     | 0/8      | 0.0%          | 0.0%         | —                | —          | 0.0%       | —          | 0.0%       | 0          | 未通过                     |
| qwen3:8b   | 500a1f067a9f | 96.4%     | 8/8      | 0.0%          | 0.0%         | 1839 ms          | 100.0%     | 100.0%     | 85.7%      | 75.0%      | 0          | 未通过：数据量、画像精确率 |
| qwen3:1.7b | 8f68893c685c | 87.7%     | 8/8      | 0.0%          | 0.0%         | 534 ms           | 100.0%     | 46.7%      | 100.0%     | 37.5%      | 0          | 未通过：数据量、人物召回率 |

- 同一批留出样本，旧提示词下 `qwen3:8b` 只对 4 条，新提示词下 8 条全对。种子集上的 96.4% 偏乐观，因为调整提示词时参考了其中的错误。
- `qwen3:8b` 剩余 2 处意图错误：「Any tips for staying focused when working from home?」判为 task，「Where did I say I lived before?」判为 correct。
- 意图的准确率门槛（宏 F1 ≥ 85%）`qwen3:8b` 和 `qwen3:1.7b` 都已达到；尚未通过的是数据量。人物和画像抽取的提示词没有改动，结果与上一轮相同。

## 14B 对比

同一评估集、同一提示词 `understand-2`、同一校验器，`qwen3:14b`（指纹 `bdbd181c33f2`）与 `qwen3:8b` 对比：

| 模型      | 意图宏 F1 | 留出样本 | 人物精确率 | 人物召回率 | 画像精确率 | 画像召回率 | 排除项误入 | 意图 P95（参考） | 抽取 P95（参考） |
| --------- | --------- | -------- | ---------- | ---------- | ---------- | ---------- | ---------- | ---------------- | ---------------- |
| qwen3:8b  | 96.4%     | 8/8      | 100.0%     | 100.0%     | 85.7%      | 75.0%      | 0          | 1839 ms          | 11812 ms         |
| qwen3:14b | 100.0%    | 8/8      | 100.0%     | 93.3%      | 83.3%      | 62.5%      | 0          | 4480 ms          | 29531 ms         |

- **意图**：14B 56 条全对，8B 错 2 条。
- **人物**：14B 漏掉「我大学同学小王下个月结婚」，8B 全对。
- **画像**：两者都把「night shifts」归为 work_style，都漏掉「freelance designer」；14B 另漏「我上夜班上了三年了」。
- **差距只有 1 到 3 条样本**，在种子集上不足以下结论，需在扩充后的评估集上复测。14B 在开发机上约慢 2.5 倍，部署硬件上需另测。

## 扩充评估集

评估集扩充到 209 AC1 的规模：意图 376 条（每类至少 40 条）、抽取 215 条（其中人物 203 条）、画像序列 124 组，中英各半。扩充部分由三个子任务分别编写，单人标注，样本见 `apps/eval/src/understand-data/`。扩充部分按编号固定划出约 30% 留出集；种子集调过提示词，只进开发集。门槛以留出集为准。

`qwen3:8b`，提示词 `understand-2`：

| 数据 | 意图宏 F1 | 倾诉/建议互错 | 无关问答误判 | 人物精确率 | 人物召回率 | 画像精确率 | 画像召回率 | 单次误判 | 排除项误入 | 结论                      |
| ---- | --------- | ------------- | ------------ | ---------- | ---------- | ---------- | ---------- | -------- | ---------- | ------------------------- |
| 全部 | 89.8%     | 3.1%          | 0.0%         | 96.4%      | 79.9%      | 100.0%     | 25.6%      | 0.0%     | 2          | 未通过：倾诉/建议、排除项 |
| 留出 | 90.3%     | 8.3%          | 0.0%         | 100.0%     | 75.7%      | 100.0%     | 31.0%      | 0.0%     | 0          | 未通过：倾诉/建议         |

规则基线的宏 F1 降到 9.4%：扩充数据中只有 2 条命中已验收的规则。

`qwen3:14b` 只跑了意图（抽取在种子集上没有优于 8B，完整跑一遍需三小时以上）：

| 模型      | 数据 | 意图宏 F1 | 倾诉/建议互错 | 无关问答误判 | 留出集正确 |
| --------- | ---- | --------- | ------------- | ------------ | ---------- |
| qwen3:8b  | 全部 | 89.8%     | 3.1%          | 0.0%         | —          |
| qwen3:8b  | 留出 | 90.3%     | 8.3%          | 0.0%         | 92/101     |
| qwen3:14b | 全部 | 92.0%     | 2.1%          | 0.0%         | —          |
| qwen3:14b | 留出 | 87.5%     | 8.3%          | 0.0%         | 89/101     |

两者在留出集上只差 3 条，有 5 条都答错，差距在噪声范围内。14B 在全部数据上更好，是因为种子集计入了全部数据。种子集上「14B 全对」的结论在留出集上没有复现。

**意图**：8B 留出集宏 F1 90.3%，达到 85% 的门槛，但比种子集上的 96.4% 低，说明种子集结果偏乐观。倾诉/建议互错 8.3%，超过 3% 的门槛：留出集中两条情绪很重、同时在问怎么办的消息被判成倾诉。其他主要错误为更正判成分享（7 条）、安排判成无关问答或建议（6 条、5 条）、求建议判成无关问答（6 条）。为保持留出集干净，本轮没有据此修改提示词。

**人物**：留出集精确率 100%、召回率 75.7%，均达门槛。开发集有 2 条玩笑进了候选（"My couch is basically my boyfriend"、"my dear friend the parking meter"），校验器的规则拦不住玩笑，需要模型改进或用户确认来兜底。

**画像**：精确率 100%，但召回率只有 31%。抽查漏掉的样本，多数是校验器过严，而不是模型没提取：

1. 描述限 20 个字符，英文描述（如 "remote work for three years"）被判为格式错误。
2. 「我和两个室友合租」因提到室友被当成描述别人；对生活方式类别，室友、爸妈正是证据。
3. 类别线索词太窄：「自由翻译」「读研二」「实验室」不算工作学习方式。
4. 省略「我」的消息（「今天又上夜班」）一律拒绝，而中文聊天中很常见。

修复方案：描述放宽到 40 字符；提到别人时，只要主语是用户本人（「我和室友…」「I live with…」）就接受；扩充各类别线索词；需要两次不同对话佐证的 `recurring` 证据允许省略主语。候选始终要用户确认，放宽的风险可控。这些改动要等仓库中正在进行的目录重构（理解层规则移到 `packages/core`）合入后再做，然后复测画像。

## 发现

1. **首轮提示词下，本机没有同时满足准确率和延迟的模型。** `qwen3:8b` 准确率最高但 P95 约 1.8 秒；`qwen3:1.7b` 两项都不达标；`qwen3:0.6b` 够快但宏 F1 只有 51%，还会混淆倾诉和建议。按 D-08 延迟只作参考、并改进提示词后，`qwen3:8b` 已满足意图准确率门槛（见上节）。
2. **意图常见错误。** 三个模型都会漏判「更正」（如「我搬到杭州了，不住苏州了」被判为分享、倾诉或其他），也都把「转述朋友难过」判成倾诉。`qwen3:1.7b` 还会混淆求建议和安排推荐。`qwen3:8b` 只错 3 条。
3. **`qwen3:1.7b` 暴露了校验器缺口，已修复。** 首次运行时它有 7 条排除项进入候选，例如给「他不是我男朋友」挂上四类画像，从 "My brother's friend Leo came over" 提出 diet: vegetarian。这些输出都逐字引用了原文，所以「证据在原文中」的检查拦不住。现在校验器还要求：新关系的证据里有对应称谓；画像的证据里有对应类别的线索词；画像所在的消息是第一人称，引用的分句不以他、她开头，也不提到别人的称谓。修复后，三个模型的排除项误入都是 0，人物精确率都是 100%；`qwen3:8b` 的召回率没有下降。这几条原始输出已写入[校验器单测](../../packages/core/tests/understanding.spec.ts)。
4. **后台抽取只有 `qwen3:8b` 可用。** 它的人物精确率和召回率都是 100%。小模型的精确率靠校验器保住了，但召回率低（46.7% 和 26.7%），多数正例因证据不在原文中，或关系与原文称谓不符而被丢弃。画像方面，`qwen3:8b` 把「night shifts」归为 work_style，并漏掉「freelance designer」。
5. **抽取 P95 为 7 到 14 秒。** 抽取只在后台运行，普通回复不等待，但需要另测 Worker 并发下的积压。

## 建议

- **在线意图**：扩充评估集上 14B 并不比 8B 准，按 D-08 在准确率相当时选更简单的方案：意图也用 `qwen3:8b`，与抽取共用一个模型。倾诉/建议互错仍超门槛，开启前需要先改进（用新的留出样本验证），并完成第二位人工标注。
- **后台抽取**：人物和画像的首版仍用 `qwen3:8b`，14B 在抽取上没有更好。校验器保持现在的规则。画像精确率 85.7% 还差门槛，需在更大的评估集上看具体错误。
- **评估集**：扩充到 209 AC1 的规模并双人标注，补充更正、转述和省略主语的样本。

## 玩笑与比喻规则

2026-12-17 晚用同一指纹 `qwen3:8b`（`500a1f067a9f`）重跑人物抽取 215 段，并在 `--out` 文件里保存每条模型原始输出，校验器改动可以离线重算，不必再调用模型。重跑结果与上表一致：全部数据人物精确率 96.4%、召回率 79.9%，留出集 100% 与 75.7%，开发集 2 条玩笑进了候选。

校验器新增一条规则：证据里有明确的玩笑标记（开玩笑、逗你、骗你的、just kidding）或比喻句式（简直是我的…、basically my…、my dear friend the…）时丢弃，原因记为 `figurative`。「阿杰就是我男朋友」这类真实陈述不受影响。用保存的原始输出重算：

| 数据 | 人物精确率      | 人物召回率    | 排除项误入 |
| ---- | --------------- | ------------- | ---------- |
| 全部 | 96.4% → 98.2%   | 79.9% → 79.9% | 2 → 0      |
| 开发 | 95.2% → 97.5%   | 81.4% → 81.4% | 2 → 0      |
| 留出 | 100.0% → 100.0% | 75.7% → 75.7% | 0 → 0      |

规则是针对开发集那两条写的，开发集的改善不能当作泛化证据；215 段召回不变只说明它没有误拦。需要在下一批未见过的留出样本里加入玩笑和比喻再确认。

## 提示词 understand-3 与第二批留出集

先写好并冻结第二批留出样本 40 条（`apps/eval/src/understand-data/intent-fresh.ts`，编号 `h2-`，倾诉与求建议的边界，中英各半，单人标注），再改提示词。第一批留出集的倾诉/建议错误在写上一节时已被读过，对针对它的改动不再是干净的检验；第二批没有参与任何调整。

`understand-3` 只依据扩充开发集仍然答错的 29 条，为五个边界各加一条判断要点：带强烈情绪但在问怎么做或选哪个仍是 advice；按用户口味挑选推荐是 plan；就自己的处境问办法是 advice；以后改回复方式和「不再养狗」这类近况替换是 correct；「我是不是跟你说过…」是 recall。新增示例都不在任何评估集中。同一指纹 `qwen3:8b`，每个提示词只跑一次：

| 数据                  | understand-2 宏 F1 | understand-3 宏 F1 | 倾诉/建议互错 | 正确数            |
| --------------------- | ------------------ | ------------------ | ------------- | ----------------- |
| 开发                  | —                  | —                  | —             | 246/275 → 272/275 |
| 留出（第一批+第二批） | 90.8%              | 95.0%              | 4.7% → 3.1%   | 129/141 → 134/141 |
| 第二批留出            | 94.9%              | 94.7%              | 2.5% → 2.5%   | 37/40 → 37/40     |

- 留出集宏 F1 提高到 95.0%，倾诉/建议互错降到 3.1%，仍略高于 3% 的门槛。开发集的提升来自针对它的修改，不作为证据。
- 干净的第二批没有变化：各错 1 条倾诉/建议，方向相反（understand-2 把「睡不着，有什么办法冷静下来」判成倾诉；understand-3 把「我到底做错了什么啊」这类反问判成求建议），另 2 条倾诉被判成分享。这条边界在零样本下还不稳定，继续调提示词会用掉第二批的干净性，本轮停在这里。
- 采用 `understand-3`。意图门槛仍未通过，且缺第二位人工标注，`MOMO_INTENT_MODEL` 继续默认为空，聊天中只用规则。下一步可以先做双人标注和分歧裁决，再按[微调决策](2026-12-17-understanding.md#微调决策)判断是否值得蒸馏。

## 四个本机候选的完整评估

2026-12-18 下载 `qwen3:4b`（指纹 `359d7dd4bcda`），与 0.6B、1.7B 一起在扩充评估集上跑完整评估（提示词 `understand-3`，校验器为本文各节改动之后的版本），原始输出全部保存，8B 用同一校验器对已保存的输出重算。`understand-3` 是对着 8B 的开发集错误写的，其他模型第一次见到它。

留出集（第一批 + 第二批），同一校验器：

| 模型       | 指纹           | 内存   | 意图宏 F1 | 倾诉/建议互错 | 无关问答误判 | 意图 P95 | 人物精确率 | 人物召回率 | 画像精确率 | 画像召回率 | 单次误判 | 排除项误入 | 抽取 P95 |
| ---------- | -------------- | ------ | --------- | ------------- | ------------ | -------- | ---------- | ---------- | ---------- | ---------- | -------- | ---------- | -------- |
| 规则       | —              | —      | 3.0%      | 0.0%          | 0.0%         | —        | —          | 0.0%       | —          | 0.0%       | —        | 0          | —        |
| qwen3:0.6b | `7df6b6e09427` | 0.8 GB | 54.9%     | 3.1%          | 0.0%         | 258 ms   | 100.0%     | 13.5%      | —          | 0.0%       | 0.0%     | 0          | 2244 ms  |
| qwen3:1.7b | `8f68893c685c` | 1.4 GB | 82.5%     | 12.5%         | 16.7%        | 578 ms   | 100.0%     | 43.2%      | 87.5%      | 24.1%      | 0.0%     | 0          | 8896 ms  |
| qwen3:4b   | `359d7dd4bcda` | 3.0 GB | 94.9%     | 1.6%          | 0.0%         | 1311 ms  | 100.0%     | 32.4%      | 100.0%     | 3.4%       | 0.0%     | 0          | 5111 ms  |
| qwen3:8b   | `500a1f067a9f` | 5.2 GB | 95.0%     | 3.1%          | 0.0%         | 2257 ms  | 100.0%     | 75.7%      | 100.0%     | 34.5%      | 0.0%     | 0          | 14560 ms |

延迟在开发机上测得，只作参考（D-08），抽取的 P95 受同时运行的其他任务影响较大。门槛：意图只有 4B 全部达标；人物召回只有 8B 达标（≥ 70%）；画像精确率 4B、8B 达标（≥ 90%），1.7B 未达标；排除项误入全部为零。综合看，抽取只有 8B 可用，意图 4B 与 8B 相当。

1.7B 的运行又暴露了三处排除项缺口，都出在留出集：「我闺蜜特别能吃辣，无辣不欢」只引用后半句、主语是朋友；「给支持的候选人做竞选志愿者」是政治活动，排除词表缺「竞选」「候选人」；「I wish I were… up at 6」是愿望，不是习惯。排除项必须为零，已修复：画像检查整句的主语，排除词表补充竞选类词语，愿望（真希望、但愿、wish）按假设处理。修复后四个模型的排除项误入都是零，4B、8B 的其他指标不变，1.7B 画像精确率 63.6% → 87.5%。这三条修复参考了留出集样本，此后留出集上的排除项结果对它们不再是独立证据，需要在下一批新样本上复核。

各模型留出集的失败样本编号（`id:标签` 为意图判错；`id:+` 为多提出，`id:-` 为漏掉）。评估程序运行时也会逐条打印：

<details><summary>qwen3:0.6b：意图 67 条，人物与抽取 32 条，画像序列 29 条</summary>

意图：x-int-share-en-07:other x-int-share-en-19:other x-int-vent-zh-07:share x-int-vent-en-02:other x-int-vent-en-03:other x-int-vent-en-08:other x-int-vent-en-09:other x-int-vent-en-11:other x-int-advice-zh-02:other x-int-advice-zh-11:other x-int-advice-zh-17:other x-int-advice-en-09:other x-int-advice-en-14:plan x-int-recall-zh-01:other x-int-recall-zh-06:share x-int-recall-zh-07:other x-int-recall-zh-09:other x-int-recall-zh-10:other x-int-recall-zh-12:plan x-int-recall-zh-13:share x-int-recall-en-02:other x-int-recall-en-03:other x-int-recall-en-17:other x-int-recall-en-18:other x-int-recall-en-19:other x-int-recall-en-20:other x-int-plan-zh-12:advice x-int-plan-en-17:other x-int-correct-zh-02:plan x-int-correct-zh-17:share x-int-correct-zh-19:other x-int-correct-en-16:share x-int-task-zh-01:other x-int-task-zh-10:other x-int-task-zh-11:other x-int-task-en-02:other x-int-task-en-03:other x-int-task-en-09:other x-int-task-en-17:other x-int-task-en-18:other x-int-task-en-19:other x-int-other-zh-06:correct x-int-other-zh-20:correct x-int-other-en-05:share x-int-other-en-08:share h2-int-vent-zh-03:share h2-int-vent-zh-05:other h2-int-vent-zh-07:share h2-int-vent-zh-09:other h2-int-vent-zh-10:other h2-int-advice-zh-03:vent h2-int-advice-zh-04:plan h2-int-advice-zh-05:other h2-int-advice-zh-07:other h2-int-advice-zh-09:vent h2-int-advice-zh-10:other h2-int-vent-en-01:other h2-int-vent-en-03:share h2-int-vent-en-04:other h2-int-vent-en-05:other h2-int-vent-en-06:other h2-int-vent-en-07:share h2-int-vent-en-09:other h2-int-vent-en-10:other h2-int-advice-en-03:other h2-int-advice-en-05:other h2-int-advice-en-10:other

人物与抽取：x-ppl-zh-002:-father x-ppl-zh-003:-father x-ppl-zh-015:-sibling x-ppl-zh-020:-relative x-ppl-zh-026:-ex x-ppl-zh-027:-ex x-ppl-zh-031:-manager x-ppl-zh-032:-manager x-ppl-zh-033:-report x-ppl-zh-040:-teacher x-ppl-zh-042:-roommate x-ppl-zh-043:-neighbor x-ppl-zh-048:-pet x-ppl-zh-049:-partner x-ppl-zh-051:-manager x-ppl-en-004:-mother x-ppl-en-007:-partner x-ppl-en-014:-sibling x-ppl-en-016:-grandparent x-ppl-en-017:-grandparent x-ppl-en-023:-friend x-ppl-en-029:-colleague x-ppl-en-034:-report x-ppl-en-035:-report x-ppl-en-036:-classmate x-ppl-en-041:-roommate x-ppl-en-048:-pet x-ppl-en-049:-partner x-ppl-en-050:-partner x-ppl-en-052:-roommate x-ppl-en-053:-classmate x-ppl-en-058:-sibling

画像序列：x-trt-zh-008:-living x-trt-zh-009:-diet x-trt-zh-011:-diet x-trt-zh-012:-diet x-trt-zh-013:-work_style x-trt-zh-018:-routine x-trt-zh-018:-diet x-trt-zh-019:-routine x-trt-zh-022:-routine x-trt-zh-024:-living x-trt-zh-025:-living x-trt-zh-028:-diet x-trt-zh-032:-work_style x-trt-zh-033:-work_style x-trt-zh-035:-work_style x-trt-en-003:-routine x-trt-en-004:-routine x-trt-en-005:-living x-trt-en-009:-diet x-trt-en-014:-work_style x-trt-en-015:-work_style x-trt-en-016:-work_style x-trt-en-018:-living x-trt-en-018:-diet x-trt-en-024:-living x-trt-en-025:-living x-trt-en-027:-living x-trt-en-034:-work_style x-trt-en-035:-work_style

</details>

<details><summary>qwen3:1.7b：意图 24 条，人物与抽取 24 条，画像序列 23 条</summary>

意图：x-int-vent-en-03:share x-int-advice-zh-03:plan x-int-advice-zh-16:vent x-int-advice-zh-17:vent x-int-advice-en-16:plan x-int-recall-en-18:correct x-int-plan-en-17:share x-int-correct-zh-02:share x-int-correct-zh-17:share x-int-correct-en-16:share x-int-task-en-02:other x-int-task-en-09:other x-int-task-en-17:correct x-int-task-en-18:recall x-int-other-zh-20:correct x-int-other-en-08:share h2-int-advice-zh-02:vent h2-int-advice-zh-05:vent h2-int-advice-zh-09:vent h2-int-vent-en-04:share h2-int-vent-en-10:share h2-int-advice-en-02:vent h2-int-advice-en-05:vent h2-int-advice-en-09:vent

人物与抽取：x-ppl-zh-002:-father x-ppl-zh-003:-father x-ppl-zh-009:-partner x-ppl-zh-020:-relative x-ppl-zh-026:-ex x-ppl-zh-027:-ex x-ppl-zh-031:-manager x-ppl-zh-032:+work_style x-ppl-zh-033:-report x-ppl-zh-040:-teacher x-ppl-zh-042:+routine x-ppl-zh-048:-pet x-ppl-zh-049:-partner x-ppl-zh-051:-manager x-ppl-en-004:-mother x-ppl-en-014:-sibling x-ppl-en-029:-colleague x-ppl-en-034:-report x-ppl-en-035:-report x-ppl-en-041:-roommate x-ppl-en-046:-pet x-ppl-en-047:-pet x-ppl-en-048:-pet x-ppl-en-084:+routine

画像序列：x-trt-zh-008:-living x-trt-zh-013:-work_style x-trt-zh-018:-diet x-trt-zh-019:-routine x-trt-zh-022:-routine x-trt-zh-024:-living x-trt-zh-025:-living x-trt-zh-028:-diet x-trt-zh-032:-work_style x-trt-zh-033:-work_style x-trt-zh-035:-work_style x-trt-en-005:-living x-trt-en-009:-diet x-trt-en-014:-work_style x-trt-en-015:-work_style x-trt-en-016:-work_style x-trt-en-018:-living x-trt-en-024:-living x-trt-en-025:-living x-trt-en-027:-living x-trt-en-034:-work_style x-trt-en-035:+routine x-trt-en-035:-work_style

</details>

<details><summary>qwen3:4b：意图 7 条，人物与抽取 25 条，画像序列 28 条</summary>

意图：x-int-advice-zh-03:plan x-int-advice-zh-17:vent x-int-plan-en-17:advice x-int-correct-en-16:share x-int-other-zh-13:vent h2-int-vent-zh-07:share h2-int-vent-en-10:share

人物与抽取：x-ppl-zh-002:-father x-ppl-zh-026:-ex x-ppl-zh-027:-ex x-ppl-zh-031:-manager x-ppl-zh-032:-manager x-ppl-zh-033:-report x-ppl-zh-040:-teacher x-ppl-zh-042:-roommate x-ppl-zh-043:-neighbor x-ppl-zh-049:-partner x-ppl-zh-051:-manager x-ppl-en-023:-friend x-ppl-en-029:-colleague x-ppl-en-034:-report x-ppl-en-035:-report x-ppl-en-036:-classmate x-ppl-en-041:-roommate x-ppl-en-046:-pet x-ppl-en-047:-pet x-ppl-en-048:-pet x-ppl-en-049:-partner x-ppl-en-050:-partner x-ppl-en-052:-roommate x-ppl-en-053:-classmate x-ppl-en-058:-sibling

画像序列：x-trt-zh-008:-living x-trt-zh-009:-diet x-trt-zh-011:-diet x-trt-zh-012:-diet x-trt-zh-013:-work_style x-trt-zh-018:-routine x-trt-zh-018:-diet x-trt-zh-019:-routine x-trt-zh-022:-routine x-trt-zh-024:-living x-trt-zh-025:-living x-trt-zh-028:-diet x-trt-zh-032:-work_style x-trt-zh-033:-work_style x-trt-zh-035:-work_style x-trt-en-003:-routine x-trt-en-004:-routine x-trt-en-005:-living x-trt-en-009:-diet x-trt-en-014:-work_style x-trt-en-015:-work_style x-trt-en-016:-work_style x-trt-en-018:-living x-trt-en-024:-living x-trt-en-025:-living x-trt-en-027:-living x-trt-en-034:-work_style x-trt-en-035:-work_style

</details>

<details><summary>qwen3:8b：意图 7 条，人物与抽取 9 条，画像序列 19 条</summary>

意图：x-int-vent-en-02:advice x-int-correct-en-16:share x-int-other-zh-13:vent x-int-other-zh-20:correct h2-int-vent-zh-05:advice h2-int-vent-zh-07:share h2-int-vent-en-10:share

人物与抽取：x-ppl-zh-002:-father x-ppl-zh-026:-ex x-ppl-zh-032:-manager x-ppl-zh-033:-report x-ppl-zh-040:-teacher x-ppl-zh-043:-neighbor x-ppl-zh-051:-manager x-ppl-en-029:-colleague x-ppl-en-034:-report

画像序列：x-trt-zh-008:-living x-trt-zh-013:-work_style x-trt-zh-018:-diet x-trt-zh-019:-routine x-trt-zh-024:-living x-trt-zh-025:-living x-trt-zh-028:-diet x-trt-zh-032:-work_style x-trt-zh-033:-work_style x-trt-zh-035:-work_style x-trt-en-004:-routine x-trt-en-005:-living x-trt-en-009:-diet x-trt-en-016:-work_style x-trt-en-024:-living x-trt-en-025:-living x-trt-en-027:-living x-trt-en-034:-work_style x-trt-en-035:-work_style

</details>

**qwen3:4b 的意图首次在留出集上达到全部准确率门槛**：宏 F1 94.9%（8B 95.0%），倾诉/建议互错 1.6%（8B 3.1%），无关问答误判 0%，141 条全部可解析；第二批留出 97.4%，倾诉/建议零互错。开发机 P95 约 1.3 秒，比 8B 的 2.2 秒快，常驻 3.0 GB。差距都在 1 到 2 条样本以内，不能说明 4B 更准，只能说两者相当。4B 的抽取远不达标：人物召回 31.3%、画像召回 2.6%，部分画像输出无法解析。

按 [D-08](../decisions.md#d-08-理解层模型准确率优先)，准确率相当时选更简单的方案。意图用 4B、抽取用 8B 要多加载一个模型；意图也用 8B 则只加载一个，但 8B 的倾诉/建议互错还差门槛。是否改用 4B 做意图，以及登记进 `approvedModels`，需要先完成第二位人工标注（AC1），再由产品和安全负责人决定，列为[待决策](2026-12-17-understanding.md#待决策)第 8 条。目前没有登记任何版本。

4B 的运行还暴露了一个校验器缺口：对「如果我有个哥哥，肯定不会被人欺负。」，模型只把「哥哥」两个字当作证据，假设检查只看证据，看不到「如果」，这条排除项进了候选。现在假设、转述和玩笑都按证据所在的整句检查。重算后 4B 的排除项误入 1 → 0、留出集人物精确率 92.3% → 100%；8B 各项不变。

## 画像校验放宽

上文「修复方案」列出的四项校验器改动已实施（`packages/core/src/understanding.ts`）：描述放宽到 40 字符；分句主语是用户本人（「我和室友…」「I live with…」）时可以提到别人，「我妈…」「My sister…」这类以他人为主语的仍丢弃；各类别线索词扩充（翻译、读研、实验室、合租、夜猫子、lived、asleep 等）；省略「我」的消息可以作为需要隔天佐证的 `recurring` 证据，明确的长期陈述仍须说出本人。

同一指纹 `qwen3:8b` 重跑 124 组画像序列，原始输出存入 `--out` 文件，新旧校验器对同一批输出离线重算：

| 数据         | 画像精确率      | 画像召回率    | 单次误判 | 排除项误入 |
| ------------ | --------------- | ------------- | -------- | ---------- |
| 全部         | 100.0% → 96.7%  | 25.6% → 37.2% | 0 → 0    | 0 → 0      |
| 开发         | 100.0% → 95.0%  | 22.4% → 38.8% | 0 → 0    | 0 → 0      |
| 留出         | 100.0% → 100.0% | 31.0% → 34.5% | 0 → 0    | 0 → 0      |
| 抽取用例画像 | 85.7% → 87.5%   | 75.0% → 87.5% | 0 → 0    | 0 → 0      |

开发集唯一一条新增错误是「I've worked nights at a warehouse…」同时提出了 work_style（标注只有 routine）。留出集精确率仍为 100%，门槛（≥ 90%）达标；召回仍低，没有召回门槛，但用户能看到的画像很少。

剩下的漏检里约一半是「隔天重复的单次事件」，例如两天各说一次熬到三点才睡、两次买咖啡。模型对每条都判为 `once`，校验器按「随口提一次的不算数」直接丢弃，跨会话规则看不到它们，而评估集把这类序列标为习惯。离线估算把这类单次说法也当作需要隔天佐证的证据：开发集召回 38.8% → 51.0%，但留出集精确率 100% → 90.9%，召回不变。留出集没有收益且精确率贴近门槛，本轮不采用，列为[待决策](2026-12-17-understanding.md#待决策)：单次说法隔天重复是否算习惯，需要产品确认后再改 111 的范围说明和评估口径。

另一个差异：评估按类别累积证据，产品按「类别 + 取值摘要」累积（收集中的证据不存内容），措辞不同的两次提及在产品中不会合并。2026-12-18 用保存的输出按产品口径重算：8B 画像召回 37.2% → 34.6%（留出集 34.5% → 31.0%），精确率基本不变，4B 无差别。差距小，是因为多数候选来自一条明确的长期陈述，不依赖跨会话合并；为此改抽取提示词（要求取值用规范说法）最多换回约 3 个百分点，本轮不做。

## 内存占用

2026-12-17 在开发机上用 `MOMO_UNDERSTAND_TASKS=none` 只加载模型（评估相同的 `num_ctx` 4096），由 Ollama `/api/ps` 读出常驻大小（权重、该上下文的 KV 缓存和运行时）。完整评估运行后同一列也会写入报告。

| 模型       | 指纹           | 常驻内存 |
| ---------- | -------------- | -------- |
| qwen3:0.6b | `7df6b6e09427` | 0.8 GB   |
| qwen3:1.7b | `8f68893c685c` | 1.4 GB   |
| qwen3:8b   | `500a1f067a9f` | 4.7 GB   |
| qwen3:14b  | `bdbd181c33f2` | 9.0 GB   |

意图和抽取共用 `qwen3:8b` 时只需一份常驻内存：只加载时 4.7 GB，跑完 215 段抽取（输出上限 512 个 token）后为 5.2 GB，报告中的值取运行之后。`qwen3:4b` 本机未安装，仍缺。

## 复验

```bash
MOMO_UNDERSTAND_MODELS=qwen3:8b pnpm eval:understand --out=understand-run.json
```

用 `MOMO_UNDERSTAND_TASKS=intent,people,traits` 选择任务（`none` 只加载模型并测内存），用 `MOMO_OLLAMA` 指定 Ollama 地址，未安装的模型会被跳过并提示。在目标部署硬件上运行时设置 `MOMO_UNDERSTAND_TARGET_HARDWARE=true`，延迟才计入门槛。
