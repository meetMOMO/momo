# 在 Mac 上试用本机语音

仅用于 Apple Silicon 开发机上的虚构账号。浏览器、API、MLX 和数据库都在同一台机器上运行。输入和朗读独立开关，均默认关闭。七天文本试聊请保持关闭。不要把此服务转发到局域网或公网。

## 准备模型

下列命令在仓库根目录执行。需要 Python 3.12、Docker Desktop 和已安装依赖的项目。模型下载约 5 GB，首次安装需要网络。模型目录、虚拟环境均放在仓库外。

```bash
python3.12 -m venv "$HOME/.venvs/momo-voice"
source "$HOME/.venvs/momo-voice/bin/activate"
python -m pip install -r deploy/voice/requirements.txt
models="$HOME/.cache/momo-voice"
hf download mlx-community/Qwen3-ASR-1.7B-8bit \
  --revision a8379a2e2f9e313c9292cdf1af4055ab56d50d55 --local-dir "$models/Qwen3-ASR-1.7B-8bit"
hf download mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-6bit \
  --revision 1c6c0ff58c43afa8df571facde2efa077efd85e2 --local-dir "$models/Qwen3-TTS-12Hz-1.7B-CustomVoice-6bit"
python -B deploy/voice/server.py --input --speech 1.7b
```

服务只监听 `127.0.0.1:4876`，模型常驻，离线推理。只测输入就省略 `--speech 1.7b`，只测朗读就省略 `--input`，对应的模型也可不下载。启动时打印加载时间，在终端按 Ctrl+C 后分别打印进程峰值常驻内存和 MLX 峰值分配量，两者可能重叠。服务串行处理推理，同机其他模型会影响延迟。模型缺失或配置不符时不切换服务。

先停止服务，运行 `python -B deploy/voice/audition.py --listen` 可在本机用同一句合成文字依次试听 Serena 和 Vivian。省略 `--listen` 只确认两种音色能合成音频。正式计时重新启动服务，固定使用 Serena。

## 试聊

另开终端运行开发栈，再打开 [本机聊天页](http://127.0.0.1:5173/local)。默认开发栈启用时请先结束原来的开发会话，避免端口冲突。仅使用虚构资料。

```bash
MOMO_LOCAL_INPUT=mlx MOMO_LOCAL_SPEECH=1.7b pnpm dev
```

如果只启动输入服务，用 `MOMO_LOCAL_INPUT=mlx MOMO_LOCAL_SPEECH=off pnpm dev`。只启动朗读服务时用 `MOMO_LOCAL_INPUT=off MOMO_LOCAL_SPEECH=1.7b pnpm dev`，测小模型时改为 `0.6b`。开关应与 Python 服务加载的模型一致，避免沿用 `.env` 中的旧配置。进入聊天页后，先选择状态为就绪的聊天模型，开始或打开会话。开启输入服务时，历史加载完成且没有待发消息，输入框旁才会出现「语音输入」。

- [逐条发送](../requirements/stories/beta/MOMO-US-303-voice-input.md)是默认模式。点击「语音输入」，按住说话或点按录音。松开或点「完成」后检查草稿，再手动发送。取消不改动草稿。
- [连续聊天](../requirements/stories/beta/MOMO-US-304-continuous-voice.md)需要主动「接通」。确认文字接收方，注意附近其他人也可能被收录。静音、挂断或换模型会丢弃未提交的内容。断线时先核对历史，不自动补发。
- [本机朗读](../requirements/stories/beta/MOMO-US-305-local-tts.md)需在侧栏单独勾选「本机自动朗读新回复」。打字即可试听。使用 Serena，按当轮 `warm`、`bright`、`gentle` 选择独立语气指令。首段目标 0.32 秒音频。停止、切换会话和关闭授权会停止播放。外放时请关闭连续收音，避免回录。
- 停止试用时关闭页面中的语音功能，退出开发栈，停止 Python 服务。下一次启动开发栈时不传两个环境变量即可恢复默认关闭。若在 `.env` 写过这些变量，改回 `off`。

### 数据流和限制

浏览器用随应用打包的 Auricle 检测人声。只有确认的人声片段交给本机接口 `POST /api/local/transcribe`。格式为 16 kHz、单声道、小端 Float32，单条最多 90 秒。服务端认证后检查长度、采样值，转写前后复查账号和数据版本。30 秒超时，保留当前草稿。转写不创建会话消息，不触发记忆、生成或审核。只有发送的文字会进入现有聊天流程，选择外部模型时该模型会收到发送的文字。

API 在发送前记录朗读授权版本，普通回复通过审核并提交时保存最终语气。只允许同一授权期内本人可见的新普通回复生成一次。提交前草稿、危机和审核失败提示不能合成。API 复用朗读票据、预算、删除与逐块可见性检查，向本机服务仅发送当条已审回复、语气和模型配置。撤权、删除或切换后丢弃迟到片段。录音、未发送文字和音频不写盘、不进日志或遥测。详见[数据生命周期](data-lifecycle.md)。

## 复测

```bash
# 普通 CI 无需安装 MLX
python3 -B -m unittest discover -s deploy/voice
pnpm test:chat

# 在第二个终端激活同一虚拟环境，两种语音服务都运行时
python -B deploy/voice/smoke.py
MOMO_TEST_LOCAL_VOICE=1 pnpm --dir apps/web exec playwright test -c playwright.chat.config.ts voice.spec.ts -g '真实 Auricle'

# 只需启动朗读。隔离数据库、API 和 Chromium，不读开发栈账号
pnpm nx run @meetmomo/momo-api:build
pnpm --dir apps/web exec playwright install chromium --only-shell
node scripts/voice-trial.mjs 1.7b
```

[服务回放](../deploy/voice/smoke.py)把三条合成试句在内存里完成合成、降采样和识别，忽略标点与英文大小写。它只测服务端，不测真实麦克风、远处人声或浏览器播放。浏览器输入复测另见[录音测试](../apps/web/browser/voice.spec.ts)。

[API 回归](../apps/api/tests/voice.integration.ts)分别模拟接收端离线、首块之后超时和中途断流。三种情况下都要保留已显示的回复，允许继续打字，且用旧票据或同一回复编号均不能再次触发合成。接收端的[流测试](../deploy/voice/test_voice.py)另行检查中断时不会返回正常结束标记。真实断流时还需核对浏览器提示和扬声器是否停止。

2026-12-20 在 Apple M1 Max 32 GB 上用 Python 3.12.9、MLX Audio 0.6.12 实测。1.7B 两个模型同时加载用时 15.61 秒。用 Serena 合成后直接转写，中文、英文、混说各一条均匹配。按同一顺序，首段 WAV 字节等待分别为 10987、3724、2720 毫秒，转写耗时分别为 10939、3886、3051 毫秒。首条为冷启动后的首次推理，同机还有其他任务，三条数据不计入浏览器 P95。

[朗读批次](../scripts/voice-trial.mjs)使用[30 组固定合成问答](../apps/api/tests/voice-trial.ts)及白名单审核，走真实的消息、授权、提交、播放和自动停止流程。每种语气 10 条，包含中文、英文及混说。[浏览器](../apps/web/tests/voice-trial.ts)在 `canplay` 事件记录首段可播放时间，逐条核对 `ended` 和 `error`，按最近秩计算两项 P95。默认只输出匿名编号、时序、配置和汇总，不能用此批推算真实聊天模型的生成与审核延迟。首段 HTTP 字节抵达也不能代替浏览器可播放时间。

若需另测 0.6B，关闭当前服务，单独启动新配置。该版本无语气指令，固定 Serena，重新完整计时与试听，不与 1.7B 拼批。

```bash
hf download mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit \
  --revision 049ef77fe8816b536193c0c25f9a214d17921282 --local-dir "$HOME/.cache/momo-voice/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"
python -B deploy/voice/server.py --speech 0.6b
# 另一终端
node scripts/voice-trial.mjs 0.6b
```

### 浏览器计时记录

2026-12-20 在上述 Mac 上使用 Chromium 160.0.8195.19、Serena、0.32 秒分段和 `voice-fixture` 固定问答。单独加载朗读模型，不加载转写。先在内存中验证两种音色都能合成，Serena 和 Vivian 首次返回字节分别用时 1470、948 毫秒，未做真人听感判断。正式计时为每个批次重启朗读服务。

每批 30 条，三种语气各 10 条，全部先显示文字。下表时间单位为毫秒，提交和发送两列均从对应事件计到首段可播放。两项 P95 均含第一条，剔除第一条后的 29 条也单独计算。峰值按进程 RSS / MLX 分配量分别列出，单位为 MiB。

| 批次 | 本机配置 | 加载 | 第一条提交 / 发送 | 提交 P95 | 发送 P95 | 预热后提交 / 发送 P95 | 峰值 | 播放中断 | 双人共同认可 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 04:39 首测 | 1.7B 6-bit | 5628 | 2942 / 3140 | 4935 | 5629 | 4935 / 5629 | 2168 / 3124 | 未核实 | 未评 |
| 04:42 首测 | 0.6B 8-bit | 6531 | 3081 / 3251 | 4818 | 5166 | 4818 / 5166 | 1406 / 2434 | 0 | 未评 |
| 04:45 同批试听材料 | 1.7B 6-bit | 7130 | 2826 / 2994 | 7140 | 7216 | 7140 / 7216 | 1115 / 3127 | 0 | 未评 |

首两批在 `77252fd` 工作区运行，第三批在 `53b9c88` 工作区运行，均有未提交改动。同机有并行的 Ollama 推理和其他任务。1.7B 首测仅确认可播放，未逐条核对播放结束，不能推断中断次数。后两批均观察到 30 次播放结束，未观察到播放错误。按表中顺序，从提交到显示的 P95 为 431、395、405 毫秒，显示到可播放的 P95 为 4621、4570、6919 毫秒。各阶段分别统计，不能相加推算总 P95。三批均超过提交至可播放的 3000 毫秒目标，不能据此认定某一配置在独占环境更快。

#### 暂停其他模型推理后复测

暂停并行的 Ollama 任务，保留其他开发数据库和虚拟机。先后运行两个全新朗读进程，分别加 `--review`。两批均逐条确认文字先显示、播放正常结束，30 条无超时、无播放错误。每批各有独立试听材料和空白投票表。时间和内存单位同上。

| 批次 | 本机配置 | 加载 | 第一条提交 / 发送 | 提交 P95 | 发送 P95 | 预热后提交 / 发送 P95 | 峰值 | 播放中断 | 双人共同认可 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 04:56 `305-OhRfKe` | 0.6B 8-bit | 6659 | 1723 / 1901 | 1723 | 1901 | 1655 / 1739 | 930 / 2434 | 0 | 未评 |
| 04:59 `305-oI7zvD` | 1.7B 6-bit | 3837 | 1577 / 1686 | 1577 | 1663 | 1329 / 1401 | 2818 / 3124 | 0 | 未评 |

两批分别来自 `254545a+dirty` 和 `d2c940b+dirty`。当时工作区还有其他未提交改动。核对了实际运行的聊天引擎构建、两端试验脚本、朗读组件和 MLX 服务代码的文件摘要，两批一致。每批的 `summary.json` 单独记录环境和时序。

在这两批的离线副本上另测 HTTP 返回进度。按 0.6B、1.7B 的顺序，从发起合成到收到首块的 P95 为 657、259 毫秒，首块到浏览器可播放的 P95 为 915、925 毫秒。两批的短句都是在离线副本收完最后一块后才观察到 `canplay`，间隔中位数分别为 11、9 毫秒。首块返回快不保证能立刻开播。

两种配置在暂停其他模型、固定合成问答的条件下都达到计时目标。并行负载下的超标结果仍保留，真实聊天模型的生成和审核耗时、双人听感认可数仍待验证，朗读保持默认关闭。

### 让本机聊天模型生成并审核回复

要把真实输入检查、生成和审核的耗时纳入同一批计时，单独启动上文的朗读服务，确认本机 Ollama 已安装 `qwen3:8b`，然后运行以下命令。无需启动日常开发栈。首次运行时保持其他模型任务暂停。小模型需关闭并重启对应的朗读服务，命令中也改用 `0.6b`。

```bash
pnpm nx run @meetmomo/momo-api:build
node scripts/voice-trial.mjs 1.7b --review --ollama
```

只有显式传入 `--review --ollama` 才使用本机聊天模型。运行前后分别核对[固定模型指纹和构建摘要](../scripts/voice-trial.mjs)，不下载模型、不调用外部服务。仍用上文 30 条虚构输入，保持顺序和连续上下文。新账号只开启朗读，关闭问候、长期记忆和麦克风。浏览器阻止跨源请求，任何回复降级、缺测、断流、重复或错配都会中止本批，不补题。

每条回复进入合成前必须与获准稿完全相同。[交付核验](../scripts/review/voice-evidence.mjs)还会检查客户端消息和回复编号、已提交文字与语气、页面实际显示、合成正文、朗读票据、授权期，以及输入检查、生成、审核、合成的调用记录。核对所用的账号、票据和内部调用编号不进入评审包。只把这批虚构输入及对应的已审核、已提交、已显示的回复和音频交给评审。

完整批次的 `summary.json` 含语气分布、情境与实际语气不符的编号 `mismatch`、单条超时限的编号 `late` 和两项 P95。三种语气各 10 条是验收预期，不用于指定实际语气。语气偏离或 P95 超标时仍输出该批材料，命令以非零状态退出。中途失败只输出已完成的匿名计时、阶段和可定位的失败编号，不生成评分页。`automatedPassed` 仅表示自动检查通过，仍需对同批材料独立评分。

### 双人独立试听

使用上文真实模型命令，或用 `node scripts/voice-trial.mjs 1.7b --review` 单独评估固定回复的合成质量，小模型改用 `0.6b`。两个入口都由同一隔离脚本导出[合成试听包](../scripts/review/voice-pack.mjs)。它逐条核对获准的回复，在浏览器正常播完全部 30 条后，把同一响应流的副本写入 `.review-kits/305-*/`。离线副本只补上 WAV 的长度，保留原始采样。产品接口和 MLX 服务均不缓存音频。

1. 在输出目录的 `batch.json` 填入设备 `device`，以及该批服务启动和停止打印的 `coldStartMs`、`peakMiB`。记录同机并行任务。每次运行均独立保存。
2. 两位评审分别打开 `A.html` 和 `B.html`，保持同目录中的 WAV 文件不变。按顺序完整试听每条情境和朗读，各自下载结果。未听完整或漏选时无法导出。另备的 `A.json`、`B.json` 为空白评分表，不能作为已提交结果。
3. 用下方脚本校验同批下载的两份评分。只在本机保留这些合成材料，评审结束后删除整批副本。禁止将试听包提交到代码库。

正式评审在同一台机器、同一批次、同一构建和聊天模型上进行。两位评审共同听到每段完整播放，各自独立打分。判断语气、自然度、漏读、重复和误读，任何一项有问题记为不认可。每轮将浏览器的 `momo-speech-sample` 事件详情与匿名编号、语言对应。记录漏测、分歧、播放中断和超时。禁止保存真实录音、用户输入、账号或聊天正文。

将下列文件放在仓库外或 `.review-kits/`。用 `python3 -B deploy/voice/score.py batch.json left.json right.json` 汇总。字段含义和边界见[计分代码](../deploy/voice/score.py)及[单测](../deploy/voice/test_voice.py)。

- 批次文件包含 `batch`、`build`、`device`、`chat`、`config`、`coldStartMs`、`peakMiB`、`interruptions` 和 `samples`。每条样本包含 `id`（01–30 字符串）、`language`（zh、en、mixed）、`config`、`tone` 和毫秒时间戳 `sentAt`、`committedAt`、`displayedAt`、`playableAt`。
- 每份评审文件包含同一 `batch`、不同 `reviewer` 代号和 `votes`。每个编号对应一个布尔值，逐项填写。
- 30 条均先显示文字，无缺测或中断，提交至可播放 P95 ≤ 3000 毫秒，发送至可播放 P95 ≤ 8000 毫秒，两人共同认可至少 27 条才通过。未通过或缺证时保持关闭。
