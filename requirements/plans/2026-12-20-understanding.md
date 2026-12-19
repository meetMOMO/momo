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

两位标注者各自只看一份 `A.json` 或 `B.json`，不看题库、模型答案和对方结果。保留题目与编号，仅填写 `answers`。意图填一个英文标签，画像填最终产生候选的类别数组，人物填 `{"people":[{"action":"new","relation":"friend","name":null}],"traits":[]}` 这样的对象。无候选填空数组。人物操作限 `new`、`alias`、`end`，别名与结束关系填目标人物的原名。标注完成后汇总。

```sh
pnpm eval:labels score /tmp/momo-v05-review --batch=v05
```

意图 κ 低于 0.8 或不可计算时暂停。若 `adjudicate` 或 `differsFromSource` 非空，再运行下列命令，将仅有待裁决题目的 `C.json` 单独交给第三人。裁决与冻结答案不一致时，先修正题库，重新制卡复核。工具检查原始题卡和答案完整性，评审人员的独立性由组织者核实。

```sh
pnpm eval:labels adjudicate /tmp/momo-v05-review --batch=v05
```

复验时程序在任何模型请求前重算双人 κ 和待裁决题目。只比较规则基线与 4B 意图、8B 人物和画像组合，前后核对完整模型指纹。报告保留规则版本、温度、任务指标、P95 和失败编号。仅在目标部署硬件设置 `MOMO_UNDERSTAND_TARGET_HARDWARE=true`。未通过时命令返回非零，任何结果均不自动登记模型。

```sh
pnpm eval:understand --batch=v05 --labels=/tmp/momo-v05-review --out=/tmp/momo-v05-run.json
```
