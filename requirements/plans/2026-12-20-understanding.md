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

先按 [AC1](../stories/release/MOMO-US-209-understanding-eval.md) 单独复核旧题。省略 `--batch=v05` 时制卡和评分仍用旧题。新题请使用独立目录，在仓库根目录运行。

```sh
pnpm eval:labels create /tmp/momo-v05-review --batch=v05
```

### 标注与裁决

每批保留空白原件，另建同批回件目录。只把[离线标注页](../../scripts/review/labels.html)和个人题卡 `A.json` 或 `B.json` 交给各自的标注者。双击打开 HTML，选择自己的题卡。按题确认，未作答的项目仍为空。没有人物或画像时明确勾选「没有候选」。页面只在内存中处理数据，离开前导出进度，下次打开进度文件即可续填。全部确认后下载完整回件，名称为 `A.json` 或 `B.json`。不要把进度文件作为完整回件。

也可直接编辑 JSON 的 `answers`。意图填单个英文标签。人物填 `{"people":[{"action":"new","relation":"friend","name":null}],"traits":[]}` 这样的对象。操作限 `new`、`alias`、`end`，别名与结束关系填目标人物原名。画像序列填最终形成的候选类别数组，无候选填空数组。不得修改标注者、批次、题目和类别表。

组织者在每批的回件目录收齐两份完整文件。先运行 `score` 汇总。意图 κ 低于 0.8 或不可计算时停止。若 `adjudicate` 或 `differsFromSource` 非空，运行 `adjudicate`，只将 `C.json` 和离线页面交给第三人。另存空白裁决卡，再将第三人的完整回件作为该目录的 `C.json`。无需裁决时跳过制卡。两批分别执行下表命令。

| 步骤         | 旧题 755 道                                              | 新题 570 道                                                       |
| ------------ | -------------------------------------------------------- | ----------------------------------------------------------------- |
| 汇总         | `pnpm eval:labels score .review-kits/legacy-return`      | `pnpm eval:labels score .review-kits/v05-return --batch=v05`      |
| 有分歧时制卡 | `pnpm eval:labels adjudicate .review-kits/legacy-return` | `pnpm eval:labels adjudicate .review-kits/v05-return --batch=v05` |
| 最终核验     | `pnpm eval:labels verify .review-kits/legacy-return`     | `pnpm eval:labels verify .review-kits/v05-return --batch=v05`     |

`verify` 从原始回件重算一致率，核对争议项、裁决范围与冻结答案。若裁决与题库不符，先修正题库，重新制卡复核。人员独立性由组织者核实。两批通过后，使用新题回件运行候选复验。

2026-12-20，Chromium 分别加载旧题 A 和新题 B 的空白文件，显示 0/755 和 0/570。另用临时三题夹具验证错误文件、进度导出、重新打开、别名、空候选及完整下载。下载文件保留题序和编号。[离线浏览器回归](../../apps/web/e2e/review.spec.ts)直接打开本地文件，用合成裁决卡复测续填和下载，未发出网络请求。Web 的 `/local/review` 提供入口和用途、原理说明，独立页可直接加载应用内附带的四份合成 A/B 题卡。两批[命令行回归](../../apps/eval/tests/labels.spec.ts)使用模拟答案。只改变 JSON 对象中属性的排列不影响核验，改变题序或嵌套内容仍会被拒绝。此处没有人工评分。

复验时程序在任何模型请求前重算双人 κ 和待裁决题目。只比较规则基线与 4B 意图、8B 人物和画像组合，前后核对完整模型指纹。报告保留规则版本、温度、任务指标、P95 和失败编号。仅在目标部署硬件设置 `MOMO_UNDERSTAND_TARGET_HARDWARE=true`。未通过时命令返回非零，任何结果均不自动登记模型。

```sh
pnpm eval:understand --batch=v05 --labels=.review-kits/v05-return --out=/tmp/momo-v05-run.json
```
