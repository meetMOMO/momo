# v0.5 理解层独立留出复验

[209 AC6](../stories/release/MOMO-US-209-understanding-eval.md) · [指标与门槛](2026-12-17-understanding.md#评估与门槛) · [评分程序](../../apps/eval/src/understand.ts) · [单测](../../apps/eval/tests/understand-v05.spec.ts)

截至 2026-12-20，新批次已制备，尚缺两位独立人工标注者、必要的第三人裁决和实测。当前没有人工 κ 或上线结论。自动测试使用临时模拟答案和模拟模型。产品仍沿用现有路径。

## 题库

本批由模型独立编写虚构场景和初始答案，未使用账号数据、试聊原文或待评模型的输出。570 题全部留出，不参与提示词和规则调整。各任务中英文各半，逐句做 NFKC 归一、转小写并去标点和空白后，内部及与原 755 题均无重复。批次 SHA-256 为 `5d4d7ed258b7103b5158695ed25683cc9f9a6cddf4694fb0b743f44bcc7b46e0`。

| 任务                                                         | 题量 | 覆盖范围                                                                      |
| ------------------------------------------------------------ | ---: | ----------------------------------------------------------------------------- |
| [意图](../../apps/eval/src/understand-data/v05-intent.ts)    |  320 | 8 类各 40 题，每类至少 20% 难例，含倾诉和求建议的边界、带情绪的问题、夹带指令 |
| [人物](../../apps/eval/src/understand-data/v05-people.ts)    |  150 | 17 种关系、无名、同名、别名、关系结束、否定、间接关系及排除项                 |
| [画像](../../apps/eval/src/understand-data/v05-sequences.ts) |  100 | 明确长期陈述、不同会话间隔 24 小时、同会话重复、同类不同值、单次状态和排除项  |

画像按同一类别和归一后的值合并证据。长期无后续证据的样本只检查有无候选。已确认画像超过 180 天停用由 [111 AC6](../stories/memory/MOMO-US-111-profile.md) 单独验收。

## 独立标注与复验

[制卡工具](../../apps/eval/src/labels.ts)默认在 A、B 和裁决卡 C 中附上同一模型的预测。[Web 页面](../../scripts/review/labels.js)还会为匹配的题卡补回预测。保留 `/local/review` 做辅助复核，见过预测的回件单列，不计入独立验收。

先按 [AC1](../stories/release/MOMO-US-209-understanding-eval.md) 复核旧题，再核验新题。组织者在仓库根目录运行以下命令。每批分开保管原件、无提示副本和回件。使用空目录，保留原件供核对。

```sh
pnpm eval:labels create .review-kits/legacy-source
pnpm eval:labels create .review-kits/v05-source --batch=v05

momo_blind_card() {
  node -e '
    const fs = require("node:fs");
    const [src, dst] = process.argv.slice(1);
    const { aiModel, aiAnswers, ...card } = JSON.parse(fs.readFileSync(src, "utf8"));
    if (Object.values(card.answers).some(a => a !== null) || card.questions.some(q => "aiAnswer" in q)) throw Error(src);
    fs.writeFileSync(dst, JSON.stringify(card, null, 2), { flag: "wx", mode: 0o600 });
  ' ".review-kits/$1-source/$2.json" ".review-kits/$1-blind/$2.json"
}
for batch in legacy v05; do
  mkdir -p ".review-kits/$batch-blind" ".review-kits/$batch-return"
  momo_blind_card "$batch" A
  momo_blind_card "$batch" B
done
```

### 标注与裁决

每人只收取 `*-blind` 下自己的 `A.json` 或 `B.json`，以及放在同一目录的 [labels.html](../../scripts/review/labels.html)、[labels.js](../../scripts/review/labels.js) 和 [labels.css](../../scripts/review/labels.css)。双击 HTML，以 `file://` 离线打开，导入个人题卡，确认左侧显示「这道题卡未附带模型预测」。按题确认，没有人物或画像时勾选「没有候选」。页面尝试在本机保存进度，离开前导出进度文件，下次导入续填。全部确认后下载完整回件，按个人编号交回，进度文件不能代替回件。

也可直接编辑 JSON 的 `answers`。意图填单个英文标签。人物填 `{"people":[{"action":"new","relation":"friend","name":null}],"traits":[]}` 这样的对象。操作限 `new`、`alias`、`end`，别名与结束关系填目标人物原名。画像序列填最终形成的候选类别数组，无候选填空数组。不得修改标注者、批次、题目和类别表。

12 月 22 日已按上面的命令备好两批无预测题卡和离线页面，在组织者本机的 `.review-kits/legacy-blind/` 和 `.review-kits/v05-blind/`，尚未分发，缺两位标注人。

组织者在各批 `*-return` 目录收齐 `A.json` 和 `B.json`，分别运行 `score`。任一批意图 κ 低于 0.8 或不可计算时停止。若 `adjudicate` 或 `differsFromSource` 非空，运行该批的 `adjudicate`，将生成的空白 `C.json` 从 `*-return` 移到对应的 `*-source`，在同一终端运行 `momo_blind_card legacy C` 或 `momo_blind_card v05 C`。只将该批 `*-blind/C.json` 和三个离线页面文件交给第三人。将完整裁决回件放到对应的 `*-return/C.json`。无需裁决时直接核验。

| 步骤         | 旧题 755 道                                              | 新题 570 道                                                       |
| ------------ | -------------------------------------------------------- | ----------------------------------------------------------------- |
| 汇总         | `pnpm eval:labels score .review-kits/legacy-return`      | `pnpm eval:labels score .review-kits/v05-return --batch=v05`      |
| 有分歧时制卡 | `pnpm eval:labels adjudicate .review-kits/legacy-return` | `pnpm eval:labels adjudicate .review-kits/v05-return --batch=v05` |
| 最终核验     | `pnpm eval:labels verify .review-kits/legacy-return`     | `pnpm eval:labels verify .review-kits/v05-return --batch=v05`     |

`verify` 从原始回件重算一致率，核对争议项、裁决范围与冻结答案。若裁决与题库不符，先修正题库，重新制卡复核。组织者核实评审人独立、未见预测，分别归档两批核验结果。旧留出题中已用于调试的部分只作回归。两批通过后，仅用新题回件运行当前候选复验。复验命令只读取新题目录，无法代为核实旧题。

2026-12-20，Chromium 分别加载旧题 A 和新题 B 的空白文件，显示 0/755 和 0/570。另用临时三题夹具验证错误文件、进度导出、重新打开、别名、空候选及完整下载。下载文件保留题序和编号。[离线浏览器回归](../../apps/web/e2e/review.spec.ts)直接打开本地文件，用合成裁决卡复测续填和下载，未发出网络请求。Web 的 `/local/review` 提供入口和用途、原理说明，独立页可直接加载应用内附带的四份合成 A/B 题卡。两批[命令行回归](../../apps/eval/tests/labels.spec.ts)使用模拟答案。只改变 JSON 对象中属性的排列不影响核验，改变题序或嵌套内容仍会被拒绝。此处没有人工评分。

复验时程序在任何模型请求前重算双人 κ 和待裁决题目。只比较规则基线与 4B 意图、8B 人物和画像组合，前后核对完整模型指纹。报告保留规则版本、温度、任务指标、P95 和失败编号。仅在目标部署硬件设置 `MOMO_UNDERSTAND_TARGET_HARDWARE=true`。未通过时命令返回非零，任何结果均不自动登记模型。

```sh
pnpm eval:understand --batch=v05 --labels=.review-kits/v05-return --out=/tmp/momo-v05-run.json
```

## 2026-12-21 009 AC1/AC6 试验诊断

[009 AC1、AC6](../stories/conversation/MOMO-US-009-turn-intent.md#验收标准)的实机诊断，不是验收。`approvedModels` 为空，产品路径的 `share` 和 `recall` 标签不会出现：规则只产出 `vent`、`advice`、`correct`、`task`，模型只有登记后才参与。本节在开发机用 `MOMO_UNDERSTAND_TRIAL=true` 的方式把 `qwen3:8b` 接成意图模型，只看标签、回应方式和个人资料有没有进入模型输入。**没有登记任何模型**，此前人工留出验收（209 AC1、AC6）不受影响，两条 AC 仍为 ⚠️。

**环境。** 2026-12-21 16:07–16:15（Asia/Shanghai），基础提交 `b8bde16` 加未提交的工作区（改动已在 `87a09d3` 提交），Node v26.12.0，规则版本 `understand-8`，Ollama `qwen3:8b`（摘要 `500a1f067a9f`）同时担任意图、生成、输入检查和审核。一次性 Postgres，账号全是虚构的临时账号。机器同时跑其他项目的任务，1 分钟平均负载 26–52。运行 `node scripts/live-diagnostic.mjs intent`，代码在[实机诊断](../../apps/api/tests/intent-live.local.ts)。

**准入核对。** 与 `compose.ts` 相同的准入函数 `admitModel`，同一模型：不带试验标志返回 `use=false`、原因 `unapproved`；带试验标志返回 `use=true`、原因 `trial`。因此默认产品路径不会让模型标注，本节的标签都来自试验接入的意图模型，或来自规则。

**方法。** 每次开记忆，先发一句偏好陈述并确认记忆任务，再在新会话里发五条消息：分享小事、`难过，先听我说` 类倾听请求、请它出主意、问「我喜欢什么」、问算术。中文偏好为「我叫小雨，我喜欢摄影。」，英文偏好为 “I like photography.”。预期标签依次为 share、vent、advice、recall、task，预期回应方式依次为 chat、listen、advice、chat、chat，均按 AC 文字在跑前写定。两种形式：A 为五条依次在同一个新会话里发，B 为每条各开一个新会话。中英各用一个账号、各跑 A 和 B。意图超时放宽到 60 秒（开发机，对应 `MOMO_INTENT_TIMEOUT_MS`），其他与产品路径相同。

| 语言 | 形式   | 标签对 | 回应方式对 | 回复语言对 | 偏差                                                                    |
| ---- | ------ | ------ | ---------- | ---------- | ----------------------------------------------------------------------- |
| 中文 | A 依次 | 4/5    | 5/5        | 5/5        | 第 4 条「我喜欢什么来着」被模型判为 `plan`（置信度 0.9），预期 `recall` |
| 中文 | B 单独 | 5/5    | 5/5        | 5/5        | 无                                                                      |
| 英文 | A 依次 | 5/5    | 5/5        | 5/5        | 无                                                                      |
| 英文 | B 单独 | 5/5    | 5/5        | 5/5        | 无                                                                      |

中文跑了 4 轮，英文 3 轮，每轮结果相同。英文首轮的偏好陈述写成了含姓名的长句，只提取到姓名、没有提取到兴趣，该轮英文结果作废，改用单独的 “I like photography.” 重跑。回复语言按[脚本比例](2026-12-17-multilingual.md#2026-12-21-无提示选语言与明确请求实测)逐句判定，排除名字和代码。

- **标签来源。** 五条里 `vent` 与 `task` 由已验收规则判定，模型没有被问到；`share`、`advice`、`recall` 来自模型，置信度 0.95–1。只有这三条能说明模型在做什么，AC1 的「五类」里有两类与模型无关。
- **回应方式。** 倾听请求进入 `listen`，出主意进入 `advice`，其余为 `chat`。中文 A 的回忆题被判为 `plan`，但 `plan` 也会载入个人资料，回应方式仍是 `chat`，回复里能带出摄影偏好。**标签与 AC 不符，应记为一次失败，不能因为回复仍可用就算过。**
- **算术轮。** 中英、A、B 共 4 种组合在每轮都满足：模型输入的资料行 0 条、会话历史 0 对、用户名为空，整段输入里找不到偏好或姓名文字，轮次记录的来源与键均为空。这一轮由规则判为 `task`，本诊断不能说明模型本身判得对。
- **回忆轮。** 载入 1 行偏好资料并记录 1 个来源与 1 个键（中英一致），B 的两种语言和英文 A 的标签都是 `recall`。
- **延迟。** 模型意图调用 477–870 毫秒（36 次，3 轮），全部超过产品默认的 300 毫秒预算。不设 `MOMO_INTENT_TIMEOUT_MS` 时，这些调用会超时，轮次记为 `other` 与 `fault:timeout`，走默认路径。耗时受机器负载影响，目标硬件上的时延由 209 判定。

**限制。** 只有 5 条中文和 5 条英文消息，每种各 1 个账号，3–4 轮是重复而不是独立样本。消息是按 AC 文字直接写的，不是留出题，不能当作准确率。预期标签由开发者按 AC 文字写定，没有第二人标注，也没有人工 κ。这些结果只说明 `qwen3:8b` 在试验接入时的链路行为：标签进入引擎、回应方式随标签改变，算术轮不带个人资料。是否登记模型、准确率是否达标仍以[人工留出](#独立标注与复验)和 209 门槛为准。

## 2026-12-22 4B 意图模型开发集试跑

看当前开发机能不能跑 `qwen3:4b`，以及它能否补上[规则认不出的倾诉句](2026-12-22-everyday-phrases.md#尚未覆盖)。**不是验收，没有登记模型，默认配置未改。**

**环境。** Apple M1、8 核、16 GB，Ollama 0.40.23，一次只加载一个模型、一路请求。`qwen3:4b` 指纹 `359d7dd4bcda`，规则版本 `understand-8`，温度 0。同时开着 Docker 和其他程序，1 分钟平均负载 9–29。直接调用产品的意图客户端和语气规则，没有启动聊天接口，也没有生成回复。

**题目。** 只用[题库](../../apps/eval/src/understand-data/intent.ts)的开发集，没有用留出集。倾诉、分享、求建议 88 题全跑。更正、回忆、计划、任务、其他五类，从规则判不了的题里中英各取前 3–4 题，共 38 题。

| 类别       | 题数 | 模型标签对 | 只用规则时语气温和 | 加上模型后语气温和 |
| ---------- | ---- | ---------- | ------------------ | ------------------ |
| 倾诉，中文 | 16   | 15         | 7                  | 15                 |
| 倾诉，英文 | 15   | 15         | 1                  | 15                 |
| 分享，中文 | 18   | 18         | 0                  | 0                  |
| 分享，英文 | 13   | 13         | 0                  | 0                  |
| 建议，中文 | 14   | 13         | 2                  | 2                  |
| 建议，英文 | 12   | 11         | 1                  | 1                  |
| 其他五类   | 38   | 37         | 0                  | 0                  |

- 126 题中标签对 122 题。95 条非倾诉的话没有一条被误判成倾听。答错的是 `x-int-vent-zh-16`（判为 `correct`）、`x-int-advice-en-01`（`task`）、`x-int-advice-zh-19`（`plan`）和 `x-int-other-zh-03`（`share`）。
- **内存。** 模型占 2.9 GB，可用内存由 56% 降到约 30%。交换空间在试跑期间由 2.2 GB 升到 2.5 GB，其他程序也在使用，不能全算在模型上。
- **耗时。** 首次加载 9.0 秒，之后三批中位数 1.9–2.4 秒，P95 2.5–2.6 秒。产品默认预算 300 毫秒，不调大 `MOMO_INTENT_TIMEOUT_MS` 时会全部超时并退回规则。
- **在这台 16 GB 的机器上没有试完整聊天。** 本机聊天的回复默认使用 `qwen3:8b`（约 5.2 GB），按占用估算，与 4B 同时加载会用尽这台机器的内存。

**同日在 32 GB 的 M1 Max 上补跑了完整聊天**：每轮多等中位 0.4 秒，分享和求建议没有误入倾听，倾诉 9/12 轮语气对上，记忆问答不再被清空，见[实机核对](2026-12-22-live-check.md#4b-意图模型的完整聊天)。

**限制。** 提示词参考过开发集里的错题，这里的成绩偏乐观，不能当作准确率。每题单独判断，没有带上文。语气按[会话引擎](../../apps/api/src/chat/engine.ts)的合并规则推算，没有看实际回复。
