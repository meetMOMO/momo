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
