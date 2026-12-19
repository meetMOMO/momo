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

2026-12-20 在 Apple M1 Max 32 GB 上用 Python 3.12.9、MLX Audio 0.6.12 实测。1.7B 两个模型同时加载用时 15.61 秒。用 Serena 合成后直接转写，中文、英文、混说各一条均匹配。按同一顺序，首段 WAV 字节等待分别为 10987、3724、2720 毫秒，转写耗时分别为 10939、3886、3051 毫秒。首条为冷启动后的首次推理，同机还有其他任务，三条数据不计入浏览器 P95。

[朗读批次](../scripts/voice-trial.mjs)使用[30 组固定合成问答](../apps/api/tests/voice-trial.ts)及白名单审核，走真实的消息、授权、提交、播放和自动停止流程。每种语气 10 条，包含中文、英文及混说。[浏览器](../apps/web/tests/voice-trial.ts)在 `canplay` 事件记录首段可播放时间，按最近秩计算两项 P95。只输出匿名编号、时序、配置和汇总，不能用此批推算真实聊天模型的生成与审核延迟。首段 HTTP 字节抵达也不能代替浏览器可播放时间。

若需另测 0.6B，关闭当前服务，单独启动新配置。该版本无语气指令，固定 Serena，重新完整计时与试听，不与 1.7B 拼批。

```bash
hf download mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit \
  --revision 049ef77fe8816b536193c0c25f9a214d17921282 --local-dir "$HOME/.cache/momo-voice/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"
python -B deploy/voice/server.py --speech 0.6b
# 另一终端
node scripts/voice-trial.mjs 0.6b
```

### 双人独立试听

正式评审在同一台机器、同一批次、同一构建和聊天模型上进行。两位评审共同听到每段完整播放，各自独立打分。判断语气、自然度、漏读、重复和误读，任何一项有问题记为不认可。每轮将浏览器的 `momo-speech-sample` 事件详情与匿名编号、语言对应。记录漏测、分歧、播放中断和超时。禁止保存真实录音、用户输入、账号或聊天正文。

将下列文件放在仓库外或 `.review-kits/`。用 `python3 -B deploy/voice/score.py batch.json left.json right.json` 汇总。字段含义和边界见[计分代码](../deploy/voice/score.py)及[单测](../deploy/voice/test_voice.py)。

- 批次文件包含 `batch`、`build`、`device`、`chat`、`config`、`coldStartMs`、`peakMiB`、`interruptions` 和 `samples`。每条样本包含 `id`（01–30 字符串）、`language`（zh、en、mixed）、`config`、`tone` 和毫秒时间戳 `sentAt`、`committedAt`、`displayedAt`、`playableAt`。
- 每份评审文件包含同一 `batch`、不同 `reviewer` 代号和 `votes`。每个编号对应一个布尔值，逐项填写。
- 30 条均先显示文字，无缺测或中断，提交至可播放 P95 ≤ 3000 毫秒，发送至可播放 P95 ≤ 8000 毫秒，两人共同认可至少 27 条才通过。未通过或缺证时保持关闭。
