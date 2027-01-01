# 开发与脚本索引

使用 Node.js 26 和 `package.json` 所指定的 pnpm，从仓库根运行 `pnpm install --frozen-lockfile`。本地和 CI 使用同一套 Nx 目标。运行仓库检查无需构建、业务密钥或外部服务。

## 本地联调

启动 Docker 和支持 `--wait` 的 Compose，在仓库根执行以下任一命令。

```bash
pnpm dev                                  # 终端界面，每个服务一栏
pnpm nx dev momo --output-style=stream    # 同一目标，日志连续输出。根项目全名为 @meetmomo/momo
```

[Nx 目标](../project.json)检查固定端口，启动 `momo` 开发栈并执行数据库迁移，同时构建 Web 静态资源。Vite、Wrangler 和本机模型各是一个任务（[站点脚本](dev/site.mjs)、[模型脚本](dev/models.mjs)），[启动脚本](dev/start.mjs)等六项服务就绪、迁移成功后自动打开[本地调试面板](http://127.0.0.1:4872/)。无图形界面时使用 `MEETMOMO_DEV_OPEN=false pnpm dev`。

`pnpm dev` 使用 [Nx 终端界面](https://nx.dev/terminal-ui)。左侧是任务列表，用 ↑ ↓ 选择、回车看输出，`?` 查看全部按键。`dev-web` 是 Vite，`dev-pages` 是 Wrangler，`dev-models` 是 Ollama 和语音服务，`dev` 是调试面板。某个服务中途退出时，对应任务显示失败，其他任务继续运行。输出不是终端时（管道、VS Code 调试控制台）自动改为连续输出日志。

在 VS Code 的「运行和调试」选择「Momo · 启动本地调试环境」并按 F5，可以在 Chrome 中打开面板。服务已启动时选择「Momo · 调试聊天模型（环境已启动）」或「Momo · 调试模拟聊天（环境已启动）」即可在 `apps/web/src` 下设置断点。见[调试配置](../.vscode/launch.json)。

| 入口                                                    | 用途                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [本地调试面板](http://127.0.0.1:4872/)                  | 每 5 秒检查一次服务。点击「运行联调」通过 Vite 代理发送一次合成请求，显示经过的时间或失败阶段 |
| [聊天页](http://127.0.0.1:5173/local)                   | 使用本机账号，在 OpenAI 和已就绪的 Ollama 模型间切换                                          |
| [桌面宠物](http://127.0.0.1:5173/local/pet)             | 转到聊天页，右下角多一只猫。电脑桌面版见[桌面宠物](../docs/desktop-pet.md)                    |
| [模拟聊天](http://127.0.0.1:5173/chat)                  | 测试账号和可复制的口令见面板。不要输入真实个人信息                                            |
| [Vite 开发页](http://127.0.0.1:5173/)                   | 热更新，包含 API、模拟服务、数据库和 Worker 的联调，应显示 5/5                                |
| [Cloudflare 本地预览](http://127.0.0.1:8788/cloudflare) | Wrangler 只预览静态构建，应显示 4/4。修改 Web 后执行 `pnpm pages:build` 更新预览              |

面板只监听 `127.0.0.1`，不打包进 Pages，也不会自动部署。面板里的「常用命令」点击后复制到剪贴板。服务端口见[配置](dev/config.mjs)。已运行的 Vite 或 Wrangler 通过 Momo 页面标记和构建模式检查后会被复用。端口冲突时保留原进程并报错，若面板已启动可直接访问现有地址。

**Ctrl+C**（终端界面里也可按 `q`）关闭面板和本次启动的 Vite、Wrangler、Ollama 及本机语音服务。已复用的进程和 Compose 服务继续运行。`pnpm dev:down` 可停止开发容器并保留数据库卷。

- `pnpm dev` 根据开发 API 配置检查并启动[本机语音服务](../docs/local-voice.md)，不自动安装依赖或下载模型。
- `pnpm dev:up` 构建本地镜像，启动 [Compose 服务](../compose.yaml)并等待就绪。修改 API、Worker、模拟服务或数据库代码后重新执行。`pnpm dev:web` 单独启动支持热更新的 Vite。
- `pnpm dev:check` 检查 API 和 Worker 的存活和就绪状态，发出固定合成请求，等待 Worker 确认，随后用相同池连接验证两账号与无身份请求的行级隔离。`pnpm dev:recovery` 会**短暂停止并重启当前 Compose 项目的 PostgreSQL**，核对存活与就绪变化，再运行上述检查。
- API 监听 `127.0.0.1:4870`，Worker 监听 `127.0.0.1:4871`。两者均提供 `/health/live` 和 `/health/ready`。`docker compose ps -a` 中迁移任务应为 `Exited (0)`。启动失败先查 `docker compose logs migrate postgres api worker mock`。
- Vite 通过同源代理访问 `POST /api/probe`。仅接受固定的 `{"fixture":"ping"}`。数据库只保存合成事件的编号、合成账号和时间。Worker 以单条 SQL 加锁并确认事件。[复验记录](../requirements/plans/2026-12-16-dev.md)说明验证范围。

### 聊天模型切换

[聊天页](http://127.0.0.1:5173/local)使用本机账号和开发数据库。登录、欢迎和聊天页会显示实际模型，支持简体中文和英文。按需配置一种或两种模型：

- **OpenAI**：按 [`.env.example`](../.env.example) 补充仓库根目录的 `.env`，不要覆盖已有文件。填写 `OPENAI_API_KEY`、`OPENAI_BASE_URL`（含版本前缀，不含 `/responses`）和 `OPENAI_MODEL`（例如本轮验证的 `gpt-6.2-sol`，以当前服务支持的名称为准）。服务须支持模型清单和 Responses 接口。不要提交 `.env`。仅[开发栈覆盖配置](../compose.local.yaml)把这些变量传入 API，浏览器不接收密钥或地址。
- **本机**：可选安装 Ollama。`ollama list` 中没有 `qwen3:8b` 时可执行 `ollama pull qwen3:8b`。开发脚本会复用已有服务，或在 `127.0.0.1:11434` 空闲时尝试启动禁用云端的服务，不自动下载模型。没有 Ollama 也能使用 OpenAI。
- **默认值**：把 `MOMO_CHAT_PROVIDER` 设为 `openai` 或 `ollama`。首次运行用 `pnpm dev`。修改 `.env` 后用 `pnpm dev:up` 更新开发容器。API 重启后可能需要重新登录，账号与对话无需清理。

首次创建账号请使用 1–32 个英文字母、数字、下划线或短横线，大小写不敏感。口令至少 8 位，数据库只保存加盐 scrypt 校验值，不能找回，登录页的「忘了口令？」会说明。侧栏「修改口令」需要当前口令，改完其他窗口的登录立即失效。同一账号名 15 分钟内输错 10 次口令会被限速，稍后再试。登录一小时后或 API 重启后重新登录，输入框里的草稿留在当前标签页，登录后回到原会话。需求见[故事 014](../requirements/stories/conversation/MOMO-US-014-account-lifecycle.md)。长期记忆默认关闭，可在「记忆与数据」中开启。跨会话试聊见[试聊卡](../requirements/plans/2026-12-17-tryout.md)。日期按浏览器时区解释。可补述或更正搬家日期，详见[日期复验](../requirements/plans/2026-12-19-recall.md)。

**显示与切换。** 两种模型都配置且本机就绪时显示选择器。浏览器只记住手动选择的服务商。本机缺失或离线时只显示 OpenAI，不提示安装；若 OpenAI 也没配置，只显示「OpenAI · 未配置」且不能发送。不自动发送草稿或重发失败消息。服务恢复后按手动偏好或服务端默认值显示。调试面板显示服务端默认模型，不读取浏览器选择。

**检查状态。** 从宿主机请求 `curl http://127.0.0.1:4870/api/local/model`。`ready` 只表示清单有该模型，不保证推理成功；`missing` 表示清单未列出模型，`offline` 表示清单不可读。网页每 5 秒刷新状态，服务端合并并缓存 OpenAI 清单请求 30 秒。检查清单不生成回复。本机仅连接 `http://host.docker.internal:11434`。无可用模型时仍可读取已有记录。

**本机预热。** 登录后选中就绪的 Ollama 模型，或返回可见的聊天页时，网页向 `POST /api/local/model/warmup` 发空请求。API 复核登录和本机模型清单，用空消息预加载，不发送草稿，也不创建轮次。并发预热合并，成功预热或聊天后 5 分钟内跳过重复预热。实际发送无需等待预热成功。模型加载仍需占用内存，打开页面后立即发送可能遇到冷启动。

**共享模型。** 聊天、意图识别和后台抽取使用同一 Ollama 模型时，共用 8192 的上下文窗口，空闲保留 30 分钟。单独配置的其他模型沿用原窗口。共用聊天模型时，Worker 仅对需要模型抽取的任务让路。同账号还有输入检查、排队、生成或朗读，或刚刚收到回复时，Worker 将任务延后 5 秒再检查。进行中的抽取每 250 毫秒检查一次，遇到新对话会尝试中止请求并重新排队，不增加失败次数。任务等待满 30 秒后，刚提交的历史回复不再单独触发延后。独立评估脚本不受这套调度控制，建议与试聊错开运行。

**发送范围。** 当前消息、角色和相关获准事实用于生成。近期历史只取本会话同一接收方和模型的已审普通问答，最多 8 轮、合计 4000 字符，服务器版最多 20 轮、合计 12000 字符。生成和草稿审核使用同一目标，每次最多等待 60 秒。使用外部服务可能计费，不自动重试或改用其他服务。危机信号另走预设分流。只用虚构资料，勿开放开发端口。开发库保留消息，能管理该库或 Docker 的人员可读取记录。

`/api/local` 只在 `momo` 开发栈和[服务器模式](#服务器模式)开放。`/chat` 仍使用模拟服务和独立登录信息。签名演练和评估不启用本机账号，Pages 静态构建不含两个聊天入口。`pnpm test:browser` 默认不调用真实模型，并跳过需要一次性栈的 account、feedback、onboarding、protection、text-only 五个规格。`pnpm test:browser:stack [规格名]` 新建临时项目，用[替身模型](../apps/web/browser/fake-model.mjs)答复，设置 `MOMO_TEST_STACK=1` 跑完整套件，结束后自动清理。端口默认取空闲端口，可用 `MOMO_WEB_PORT`、`MOMO_API_PORT` 指定；已设置的 `COMPOSE_FILE` 决定镜像标签。CI 的 `browser (stack)` 任务用它只跑这五个规格。加上 `MOMO_TEST_OLLAMA=1` 时改接本机 Ollama，只适合 `local.spec.ts` 和 `text-only.spec.ts`，不影响开发栈，见[独立构建复验](#独立构建复验)。以下命令按需运行，使用独立临时账号，结束时请求删除测试账号数据：

```bash
MOMO_TEST_OLLAMA=1 pnpm test:browser local.spec.ts
MOMO_TEST_OPENAI=1 pnpm test:browser openai-live.spec.ts
MOMO_TEST_OPENAI=1 MOMO_TEST_OLLAMA=1 pnpm test:browser openai-live.spec.ts
```

### Letta 本机合成试验

在仓库根目录按 [`.env.example`](../.env.example) 配置本机 `.env`，已有文件不要覆盖。设置 `OPENAI_API_KEY`、`OPENAI_BASE_URL`（含 API 版本前缀，不含 `/responses`）及服务实际支持的 `OPENAI_MODEL`（不加 `openai/`）。未指定地址和模型时使用示例默认值。进程环境同名变量优先。地址须为 HTTPS，只有本机回环地址允许 HTTP；请确认密钥与服务相匹配，不要提交 `.env`。

```bash
pnpm eval:letta
```

**此命令会调用配置的模型服务，可能产生费用。** `LETTA_EVAL_RUNS` 默认 1，可填 1–5。每轮串行执行最多 23 个合成会话，单轮限时 10 分钟。中断会保留已完成的报告，列出失败轮次、阶段和未执行轮数。`pnpm test-all` 不调用真实模型。需要本机 Git 和 Node 26，不需要 Ollama、Letta 账号或业务数据库。

[评估启动器](../apps/eval/src/letta.ts)为每轮创建独立的 HOME、设置和 Letta 本地存储。评估使用 Agent SDK `0.8.91`、Letta Code `0.34.101`，通过临时 provider 配置应用自定义地址，密钥只经环境变量传入。模型接收内置合成资料及提示，不导入真实聊天。每轮结束清理临时目录、MemFS 和 Git 历史。此评估不更改 `/local` 的模型选择，也不会在普通聊天中启用 Letta。

[双语报告](../requirements/plans/2026-12-17-multilingual.md#当前候选方案)分别核对身份、更正后的事实、兴趣用词与整句语言、分类、问句及无关兴趣引用。反思标签 `raw` 经校验后决定是否提出候选 `propose`，仅在通过分类检查后模拟确认。`evaluation.ok=false` 表示未全部通过，退出码非零；`failedStage` 表示流程未完成。问号、文字和关键词检测不能替代自然度盲评。

Letta 只在评估应用中运行，API 不再加载 Letta 副本，也不保存 `companion_agents`。若对照证明值得接入，按 [D-09](../requirements/decisions.md#d-09-letta-只留在评估应用) 作为独立服务和独立存储重新评审，副本仍只接收 [108](../requirements/stories/memory/MOMO-US-108-projection.md) 的授权投影。

三组对照（[208](../requirements/stories/release/MOMO-US-208-letta-evaluation.md) AC2–3）另用：

```bash
pnpm eval:compare
```

**此命令同样会调用配置的模型服务。** A 组经开发栈的 `/api/local` 走原产品路径，需先用相同的 `OPENAI_MODEL` 启动开发栈，地址默认 `http://127.0.0.1:4870/api/local`，可用 `MOMO_COMPARE_API` 覆盖。每个合成身份结束后请求全删。B、C 组在独立临时目录运行 Letta。报告的 `decision` 只在 B 或 C 全部达标时给出 `candidate`，盲评、隔离、删除、数据流和故障演练仍需另行核对。

单独复验[跨会话连续性 006](../requirements/plans/2026-12-20-continuity.md#隔离评估记录)时，把下方占位值换成同一服务支持、且不同于 `OPENAI_MODEL` 的第二个模型名。

```bash
LETTA_EVAL_SECOND_MODEL='第二个模型名' pnpm eval:continuity
```

**此命令会调用配置的模型服务，可能产生费用。** 固定运行一次，正常流程共 13 次合成生成。重启评估进程前后使用同一临时目录，依次检查身份绑定、并发重试、跨账号访问、8 轮窗口、拒审、换模型续说、新会话回忆、停用后的本机倾听模板和分账号清理。只输出检查结果或失败阶段及清理状态。审核使用合成规则，模型名不同仍需核对实际服务端路由。

如需离线验证自定义地址、失败清理和连续性请求内容，可运行真实本机 SDK 配合模拟服务，无需真实密钥。

```bash
pnpm nx run @meetmomo/momo-eval:build
node --test apps/eval/tests/letta-provider.integration.ts
```

[006 本机双模型复验](../requirements/plans/2026-12-20-continuity.md#双模型与中断恢复)沿用上面的构建。开启下列选项后会额外运行 13 次本机生成，按顺序使用已安装的 `qwen3:0.6b` 和 `qwen3:8b`。两者默认都从 `127.0.0.1:11434` 读取，第一台服务的端口可用 `MOMO_CONTINUITY_FIRST_PORT` 指定。测试不会下载模型或使用外部密钥，缺少模型或两者摘要相同会失败。

```bash
MOMO_CONTINUITY_OLLAMA=1 node --test apps/eval/tests/letta-provider.integration.ts
```

#### 双账号与本机回退

复验 [006 的账号隔离、审核与回退](../requirements/plans/2026-12-20-continuity.md#临时账号与产品审核)需要 Docker Compose、Node 26 和本机 Ollama。在 `127.0.0.1:11434` 预先安装 `qwen3:8b`，无需配置外部模型密钥。

```bash
pnpm test:continuity
```

[脚本](continuity-integration.mjs)启动独立的 PostgreSQL 18 容器，迁移临时库，再用两个进程先后运行产品路由、审核和本机 SDK。只注册临时账号并发送内置合成样本。测试用 `gpt-5.4` 作为回环服务的路由标识，普通生成、审核和停用后的本机回复都使用本机模型。故障轮由回环服务注入。正常结束或断言失败后会清理临时目录、数据库卷和网络。此命令不使用开发库，不改变普通聊天的模型配置，也不随 `pnpm test-all` 运行。

#### 记忆副本删除与恢复

运行 [108 的隔离验证](../requirements/stories/memory/MOMO-US-108-projection.md#删除与快照恢复)需要 Docker Compose、Node 26、Git 和已安装的工作区依赖。无需外部密钥或本机模型。

```bash
pnpm test:projection
```

[协调脚本](projection-integration.mjs)创建临时 PostgreSQL 18 项目，使用两个虚构账号和本机 SDK。先制作数据库和 SDK 快照，再分别验证单项遗忘和全删。测试核对旧反思任务、会话文件、MemFS、Git 历史、隔离恢复和重复回执。模型与外部清理使用模拟接收方。脚本不读取开发库，结束后清除试验目录和数据库卷。该演练单独运行，不随 `pnpm test-all` 启动。

### 运行配置

API 启动时由 [`config.ts`](../apps/api/src/config.ts) 校验全部环境变量，非法值直接拒绝启动，不会静默回退。除已有的 `MOMO_*` 与 `OPENAI_*` 外，可选项如下：

| 变量                                      | 默认                                            | 作用                                                                                                                                                                |
| ----------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_POOL_MAX`                       | API 10，Worker 4                                | 每个进程的数据库连接数                                                                                                                                              |
| `PORT`、`LISTEN_HOST`                     | 3000、所有网卡                                  | 监听的端口和地址。容器里不用改，直接在本机运行时设 `LISTEN_HOST=127.0.0.1`                                                                                          |
| `MOMO_OLLAMA_ORIGIN`、`MOMO_OLLAMA_MODEL` | `http://host.docker.internal:11434`、`qwen3:8b` | 本机聊天模型的地址和标签                                                                                                                                            |
| `MOMO_RECHECK_MS`                         | 250                                             | 在途模型调用复查授权的间隔                                                                                                                                          |
| `MOMO_LATENCY_P95_MS`                     | 5000                                            | Worker 监控的单轮 P95 告警线，开发机可放宽                                                                                                                          |
| `MOMO_EXTRACT_MODEL`                      | 空（只用规则候选）                              | Worker 提出人物和画像候选的本机模型                                                                                                                                 |
| `MOMO_UNDERSTAND_TRIAL`                   | false                                           | 允许未通过 209 的意图或抽取模型在开发机和调试服务器上试用（仅合成数据）                                                                                             |
| `MOMO_EXTRACT_TIMEOUT_MS`                 | 15000                                           | 抽取模型超时，开发机上 `qwen3:8b` 需 6–16 秒                                                                                                                        |
| `MOMO_RECALL_MODEL`                       | 空（只按相同的词找）                            | 用户换了说法时，从已确认条目的清单里挑出相关几条的本机模型，见[故事 118](../requirements/stories/memory/MOMO-US-118-reworded-recall.md)。没有模型达到要求前不要打开 |
| `MOMO_RECALL_TIMEOUT_MS`                  | 1000                                            | 上一项的超时，到时间就只用按相同的词找到的结果                                                                                                                      |
| `MOMO_BUILD`                              | 空（记为 `dev`）                                | 构建名，写入每条回复，回复反馈按它分列计数。例如 `MOMO_BUILD=$(git rev-parse --short HEAD) pnpm dev:up`                                                             |

#### 每一步用哪个模型

生成回复、安全检查（输入检查和回复审核）可以各用一个模型，见[故事 408](../requirements/stories/server/MOMO-US-408-model-routing.md)。开发栈里全部留空时，三步都用 Ollama 聊天模型。变量写在 `.env`，说明见 [`.env.example`](../.env.example)。

| 变量                                                               | 填什么                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `MOMO_REPLY_BASE_URL`、`MOMO_REPLY_API_KEY`、`MOMO_REPLY_MODEL`    | 生成回复的外部服务，要支持 Chat Completions。三项一起填，地址要用 https                           |
| `MOMO_SAFETY_PROVIDER`                                             | 服务器模式留空或 `off` 不检查，`local` 用自己的千问检查。开发栈可用 `external` 测试外部服务       |
| `MOMO_SAFETY_BASE_URL`、`MOMO_SAFETY_API_KEY`、`MOMO_SAFETY_MODEL` | 安全检查的地址、密钥和模型名。`local` 不用密钥，地址只写到端口，要在本机或内部网络里，可以用 http |

- 只填了生成回复时，安全检查仍在本机，外部只收到生成回复这一次请求。聊天页显示「外部 · 模型名」。
- 缺一项、地址不是 https，API 就不启动，并写明是哪一步缺哪一项，不写出密钥。
- 每次调用用了哪个模型记在 `call_attempts.version`，例如 `aliyun/qwen-plus-character/primary` 和 `qwen3:8b/screen`，对方返回的 token 数记在同一行。`outcome` 写明结果，`blocked` 是内容被对方拦截，`unknown` 是不知道有没有扣费，`cancelled` 是没有发出去。
- 检查没完成时日志写 `screen_fault`，生成或审核没完成时写 `model_call_failed`，只有模型名和原因代码，例如 `timeout`（超时）、`unreachable`（没连上）、`blocked`（被拦截）。密钥不对或型号写错时原因是 `error`，具体看同时出现的 `external_request_failed`，里面有对方返回的状态码和错误代码。
- 被拦截的输入检查另有汇总，开发栈看 `pnpm queue:status` 的 `screening.blocked`。
- 换了生成回复的模型或地址，新的接收方收不到以前发给别家的对话，页面上的历史还在。
- 删除数据时，删除进度会写明聊天内容曾发给哪家服务。对方保存的内容按对方的规则处理，这里删不掉。

### 服务器模式

`MOMO_PROFILE=server` 用来给真人用，见[故事 401](../requirements/stories/server/MOMO-US-401-server-profile.md)。只开 `/api/local`，没有测试账号、模拟聊天和 `/api/probe`，不需要模拟服务，不能自己注册。设置写在不进仓库的文件里，模板是 [`deploy/server/.env.example`](../deploy/server/.env.example)。缺必填项，或者同时开着开发用的开关，程序会退出并逐条说明。部署见[部署到服务器](#部署到服务器)，本机试跑用：

```bash
pnpm server:local --fake           # 演示模型，不需要密钥，也不调用外部服务
pnpm server:local                  # 用 deploy/server/.env 里的模型，没有时会生成这个文件
pnpm server:local account xiaoyu   # 在另一个终端开账号，口令只显示一次
pnpm server:local reset            # 删掉试跑用的数据库
```

[脚本](server-local.mjs)用自己的数据库和端口，直接运行编译结果，不构建镜像，也不碰 `momo` 开发栈。需要 Docker 来运行 PostgreSQL，所有端口只在本机能访问。端口是网页 5190、接口 4890、后台任务 4891、演示模型 4892，被占用时可以用 `MOMO_WEB_PORT`、`MOMO_API_PORT`、`MOMO_WORKER_PORT`、`MOMO_FAKE_PORT` 换。接口和后台任务的日志直接显示在这个终端里。

调试和邀请内测用同一份模型配置。已有的 `deploy/server/.env` 不会自动覆盖，模板后来新增的设置按模板的默认值算。升级时保留回复服务和登录设置，要检查时将 `MOMO_SAFETY_PROVIDER` 改为 `local`，移除旧的安全检查密钥，并按下表更新地址和模型。模板按同机运行填写，分机部署时用模型服务器的内网地址。

| 用途               | 配置                                                                                                                                                                                                                                               | 失败时                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 输入检查和回复审核 | `MOMO_SAFETY_BASE_URL=http://127.0.0.1:11434`，`MOMO_SAFETY_MODEL=qwen3:8b`                                                                                                                                                                        | 输入检查失败提供求助信息，审核失败不交付草稿                                                     |
| 意图识别           | `MOMO_INTENT_MODEL=qwen3:8b`，复用安全检查的 Ollama 地址，`MOMO_INTENT_TIMEOUT_MS=300`                                                                                                                                                             | 未登记指纹、留空或超时时只用规则。调试时设 `MOMO_UNDERSTAND_TRIAL=true` 可以试用，邀请真人前关掉 |
| 人物和习惯识别     | `MOMO_EXTRACT_MODEL=qwen3:8b`，后台任务调用，复用安全检查的 Ollama 地址，`MOMO_EXTRACT_TIMEOUT_MS=15000`                                                                                                                                           | 同上，只用规则提出候选                                                                           |
| 语音识别           | 自己的服务只填 `MOMO_ASR_BASE_URL=http://127.0.0.1:4876`。用百炼时填百炼的地址，再加 `MOMO_ASR_API_KEY` 和 `MOMO_ASR_MODEL`。不用时留空                                                                                                            | 识别失败仍可打字，不重试或转给其他服务                                                           |
| 朗读               | `MINIMAX_BASE_URL`、`MINIMAX_API_KEY`、`MINIMAX_TTS_MODEL`、`MINIMAX_VOICE_1`、`MINIMAX_VOICE_2`、`MINIMAX_DAILY_CHARS`，六项都填才有 MiniMax 的音色。`BAILIAN_TTS_BASE_URL`、`BAILIAN_TTS_API_KEY`、`BAILIAN_TTS_DAILY_CHARS`，三项都填才有百炼的 | 只显示文字，不重试。当天字数用完也只显示文字                                                     |

自己的千问和语音识别，地址只填到端口。`MOMO_OLLAMA_DIGEST` 是千问的指纹，用 `ollama list` 查看，对不上时服务不就绪。`MOMO_OLLAMA_KEEP_ALIVE` 在服务器上默认一直保留模型，本机试跑时是 30 分钟。模型服务需要单独启动，本机的语音识别用 `python -B deploy/voice/server.py --input`，见[本机语音](../docs/local-voice.md#准备模型)。录音只发给这里填的服务，填百炼时录音会离开自己的服务器，[只限虚构账号](../requirements/decisions.md#d-23-调试阶段的语音识别改用百炼)。转写文字仍按普通消息交给外部回复模型。

- **用量**　每个账号每天约 500 条消息，整台服务器约 1 万条，用完后当天不再调用模型。发给外部识别的录音每天最多 5000 段。这几个数是暂定的，写在 [`budget.ts`](../packages/database/src/budget.ts) 的 `serverBudget`。
- **登录**　7 天不用就要重新登录，最长 30 天，用 `MOMO_SESSION_HOURS` 和 `MOMO_SESSION_MAX_HOURS` 调整。页面一直开着但没人操作，不算在用。重启接口不会掉线。
- **求助电话**　`MOMO_SUPPORT_REGION` 按用户在哪里填。号码、来源和核对日期三项一起填才会显示，没有就只给通用的求助提示。
- **备案号**　服务器在境内时，`MOMO_ICP_FILING` 填网站备案号，`MOMO_POLICE_FILING` 填公安联网备案号。登录和注册页的最下面会显示，点开是备案系统的网页。不填就不显示，写得不对就不能部署。没填网站备案号时 `signup open` 会提醒一句，看的是 `MOMO_SERVER_COUNTRY`，那项空着就看 `MOMO_SUPPORT_REGION`。
- **网页**　`pnpm nx run @meetmomo/momo-web:build-server` 生成服务器版网页，放在 `apps/web/dist-server`，不含标注页、题卡和站点检测。

### 部署到服务器

[故事 402](../requirements/stories/server/MOMO-US-402-deploy-backup.md) 的部署和回退。服务器上只要有 Docker，不需要仓库和 Node。准备邀请第一批真人时，照[开放清单](../docs/first-invitations.md)从头做，里面也写了服务器取不到数据库和千问的公开镜像时怎么办。已经在运行的服务器，更新、换人、换域名和整台坏了以后怎么恢复，照[服务器手册](../docs/server-handbook.md)。

**1. 在开发机上构建。** 先提交改动，再运行：

```bash
pnpm server:image     # 按提交号构建两个镜像，存成 dist/momo-server-<版本>.tar.gz，默认给 x86 服务器用
                      # 加 --draft 可以带着没提交的改动试用，版本名里会写明
```

构建时会先打 [Mac 版桌宠](../docs/desktop-pet.md#发布安装包)的安装包，放进网页镜像，服务器上从宠物页下载。这一步要在 Mac 上做，装好 Rust 和 Xcode 命令行工具，再运行一次 `rustup target add aarch64-apple-darwin x86_64-apple-darwin`。没有这些条件时加 `--no-desktop`，这个版本就不提供下载。

**2. 传到服务器。** 每次都把 [`deploy/server`](../deploy/server/compose.yaml) 和镜像文件一起传过去，命令在 `server:image` 最后打印出来：

```bash
git archive HEAD:deploy/server | ssh <服务器> 'mkdir -p momo && tar -xf - -C momo'
scp dist/momo-server-<版本>.tar.gz <服务器>:momo/
```

第一条可以重复运行，只换仓库里有的文件，服务器上的 `.env`、`state`、`backups`、`samples`、`duty` 和 `evidence` 保留，开发机上试跑用的 `.env` 也不会传过去。**只传镜像的话，新的设置到不了程序，新的命令也不存在。** 镜像里记着要配哪一份文件，不一样时 `deploy` 会停下，写明是哪几个。正在运行的版本再部署一次只提醒。2027-01-01 以前打的镜像没有记，只说没有核对。

从加上管理后台以前的版本升级时，传完先运行 `./momo.sh secrets` 补上两个新的密钥，再部署。

旧版本没有记下通过过上线检查。只通过过 `launch-check`、没打开过邀请注册的服务器，升级后运行一次 `touch state/public`，以后恢复时就不能用 `reopen debug` 跳过检查。打开过邀请注册的不用管，命令会从数据库里看出来。

**3. 在服务器的那个目录里运行。**

```bash
cp .env.example .env            # 只在第一次。填好公网 IP 或域名、回复服务和千问的地址
./momo.sh secrets               # 补上空着的口令和密钥。把 MOMO_BACKUP_KEY 另存一份
docker load -i momo-server-<版本>.tar.gz
./momo.sh models <版本>          # 千问装在这台服务器上时，第一次下载约 5 GB 并核对
./momo.sh deploy <版本>
./momo.sh account xiaoyu        # 开账号，口令只显示一次
```

以后的版本也可以[打 tag 自动部署](#打版本-tag-自动部署)，不用手动做第 1 至 3 步。

| 命令                                          | 做什么                                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `deploy <版本>`                               | 检查设置，加密备份，迁移并核对，启动。起不来就回到原来的版本。同一个版本再跑一次用来更新设置 |
| `rollback`                                    | 换回上一个版本，数据库不动                                                                   |
| `status`                                      | 版本、程序、迁移、备份和磁盘。注册开着却不接受新人时写明原因。没有就绪时退出码不是 0         |
| `alerts pause <分钟 或 off>`                  | 维护以前先暂停故障通知，最多 1440 分钟，到时间自己恢复。`off` 是马上恢复                     |
| `duty test`                                   | 往值班群发一条测试通知，写明送到了还是哪一种失败。换了群要再发一次                           |
| `backup`                                      | 马上做一份加密备份，放在 `backups/`                                                          |
| `backup daily`                                | 做每天的那一次：加密备份，连同删除登记复制到服务器外，清掉过期的                             |
| `backup auto <时:分 或 off>`                  | 每天到点自动做，删除登记每 5 分钟核对一次                                                    |
| `backup list`                                 | 看这台服务器上和服务器外有哪些备份                                                           |
| `restore <备份> [lost]`                       | 从备份恢复，重放以后的删除和撤权。原来的数据库已经没有了才加 `lost`                          |
| `reopen [debug]`                              | 恢复以后重新开放。上线检查没通过就不开放，`debug` 只限虚构账号的调试服务器                   |
| `renew backup-key`                            | 换一把新的备份密钥，再马上做一次备份。更换以前的备份仍要用旧密钥打开                         |
| `renew accounts [账号名…]`                    | 测试账号全部换成新的随机口令，或者只换写了名字的。新口令只写进 `state/new-passwords`         |
| `deletion list`、`deletion finish <编号>`     | 看没完成的删除，结束它的备份步骤。还有旧备份时拒绝                                           |
| `voice <版本>`                                | 下载自己的语音识别模型并启动。只在有显卡的服务器上用                                         |
| `logs [服务]`                                 | 看日志。日志里没有消息内容                                                                   |
| `app <ios 或 android> <最低版本>`             | 停用低于这个版本的手机 App，10 秒内生效，后台的操作记录里有原来的和新的版本                  |
| `signup <open 或 close 或 status>`            | 注册的总开关。邀请制时条件没满足就不打开，并说明是哪一条，还列出以后恢复时上线检查会拦什么   |
| `invite <人数> <天数>`、`uninvite <编号>`     | 发一个邀请码，或者作废它。邀请码只显示一次                                                   |
| `operator add <账号名> <duty、ops 或 admin>`  | 开后台账号。`duty` 是值班员，`ops` 是运维，`admin` 是管理员。口令按提示输入，不显示          |
| `operator password、enable、disable <账号名>` | 换口令、启用、停用后台账号。`operator list` 列出全部                                         |
| `debug <open 或 close 或 status>`             | 调试开关。打开时，管理员可以在后台看聊天、重置用户口令                                       |
| `launch-check`                                | 公开上线前检查一遍，列出还没收紧的，全部收紧才通过                                           |

- 换版本时聊天会断开几秒，因为只有一个实例。
- **磁盘至少要有 5 GB 空的**，不够就不部署新版本。正在运行的版本仍能再部署一次，用来更新设置。部署成功后只留现在的和上一个版本的镜像，更早的会清掉，还要用就重新 `docker load`。部署以前的备份不会跟着清，打开每日备份以后，过期的才清掉。
- 服务器上还有别的程序时，第一次部署会先看 80、443 端口和剩余内存，不够就停下。部署说读不出程序的设置时，运行它写的那条命令看原因。写着 `Pool overlaps` 的是 Docker 网段和已有网络冲突，在 `.env` 里加一行 `MOMO_SUBNET=192.168.77`，换成没人用的网段。
- **安全检查默认关闭**，只留关键词规则，只限虚构账号。打开填 `MOMO_SAFETY_PROVIDER=local`，需要显卡，见[决策 D-22](../requirements/decisions.md#d-22-安全检查做成开关调试阶段默认不检查)。
- **千问也由这台服务器跑时**，在 `.env` 里填 `COMPOSE_PROFILES=gpu`（没有显卡填 `cpu`）和 `MOMO_SAFETY_BASE_URL=http://ollama:11434`。用显卡要先装好驱动和 `nvidia-container-toolkit`。用 CPU 一句话约 30 秒，只适合后台的人物和习惯识别。千问不对外开端口，自己也连不上外网。
- **不用域名时**，`MOMO_DOMAIN` 填公网 IP。证书约 6 天到期，自动续期，80 端口要一直开着，IP 要固定。
- 程序在容器里，`127.0.0.1` 指容器自己，不要用它填千问的地址。
- **这个目录的命令只有两个账号能用**：放 `.env` 的那个和 root。`.env` 只有它们读得到，别的账号运行会停下，写明要用哪个。
- **每日备份**要先填 `MOMO_OFFSITE` 和 `MOMO_BACKUP_DAYS`，两项都没有默认值。手动 `ssh` 过去一次核对指纹，再运行 `./momo.sh backup auto 03:30` 和一次 `./momo.sh backup daily`。备份不含试听录音。
- **口令或密钥泄露了**，照[更换步骤](../docs/rotate-credentials.md)做，用上面的两条 `renew`。半路停了就再运行一次，会接着做完。供应商密钥、Apple 私钥和数据库口令没有命令，[那里也写了怎么换](../docs/rotate-credentials.md#别的密钥)。
- **存放备份的目录里**，`register.momo` 是删除登记，`register.checked` 是它的核对记录，`register.public` 表示这台服务器对外开放过，不要手动删。核对记录丢了，每日备份时会补上。认不出是不是这个数据库写的，就不覆盖，并说明怎么办。
- **打开邀请注册**还要有值班表、值班群、送到过群里的测试通知、后台的网址、能登录后台的值班员或管理员、核对过的求助热线、36 小时内成功的异地备份，以及 `evidence/409.json`（照 `evaluation.example.json` 填）。以后少一样，新的注册马上停下，部署结果和 `status` 会写明原因。只有后台的网址和能登录的账号不再核对，去掉它们以前先运行 `./momo.sh signup close`。没有人能登录后台时，`operator disable`、部署结果、`status` 和 `invite` 会提醒。有几个区域或几个模型时，把 `409.json` 写成列表，一个区域、一个模型一条，每条加上 `"region": "CN"` 这样的区域代码。没写的算服务器自己的区域。
- **打开过注册的服务器**，从备份恢复以后要通过上线检查才能重新开放，不能再用 `reopen debug`。`signup open` 会列出照现在的设置到时会被哪些拦下，例如后台和聊天页共用一个网址、没有填 `MOMO_ADMIN_ALLOW`。这两条不影响打开注册，但要在需要恢复以前改好。
- **调试时让谁都可以注册**，在 `.env` 里填 `MOMO_SIGNUP=open`，部署一次，再运行 `./momo.sh signup open`。只要账号名和口令，不看上面那些条件，见[决策 D-41](../requirements/decisions.md#d-41-调试服务器可以开放注册只要账号名和口令)。`./momo.sh signup close` 马上停。开放过以后从备份恢复，要通过上线检查才能重新开放。
- **让 iPhone 能用 Apple 登录**，在 `.env` 里填 `MOMO_APPLE_TEAM_ID`、`MOMO_APPLE_KEY_ID` 和 `MOMO_APPLE_PRIVATE_KEY`，三项一起填，见[构建说明](../docs/mobile-app.md#用-apple-登录)。
- `pnpm test:server` 在本机用真实容器把部署、程序被杀后重启、回退和各种失败演练一遍，再查录音有没有留下痕迹，不碰其他项目。`node scripts/server-drill-light.mjs` 不构建镜像，只演练备份、恢复和更换口令密钥，要先 `pnpm build`。只演练更换的话，后面加 `renew`。

#### 故障通知

[故事 412](../requirements/stories/server/MOMO-US-412-fault-alerts.md)。填好[值班群](#管理后台)就打开，不用另外设置。后台程序每半分钟看一次，故障持续 3 分钟才通知，没恢复时每小时提醒一次，恢复后写明停了多久。时好时坏的，坏的时间加起来满 3 分钟就通知。

- **会通知的**：聊天服务、后台任务、网页或数据库停了；数据库连得上，但是太慢、读不出或存不进；每日备份没有做成、没有复制到服务器外，或 36 小时没有新的；回复、朗读、识别和安全检查连续失败；任务失败或一直堆着；删除超过 24 小时；过期的内容超过 1 小时还没有清掉；有消息等了 3 分钟还没有回复，或者出错以后没能回复；磁盘剩不到 5 GB；网页的证书剩不到六分之一的时间还没有换上新的；投诉或申诉离答复期限不到 1 天。
- **新的投诉和申诉**几分钟内发一条，只说一次。来得近的几条合成一条。同一个人反复申诉又撤回，一小时最多说一次。
- **每个区域分开算**，一个区域坏了，别的区域好着也会通知。有几个区域时，写明是哪几个。在用的供应商密钥解不开，或者域名不再允许，没有人发消息也会通知。自己停用的、没有设的不算，再启用时从头算。
- **证书快过期时**，域名的提前半个月通知，IP 的提前一天，写明几时过期。还有一天以上时每天提醒一次，最后一天起每小时一次。只看聊天页的证书。后台用另一个域名的，它的证书要运行 `status` 才看得到，过期了才会写。
- **升级和维护以前**运行 `./momo.sh alerts pause 60`。到时间还坏着的会马上通知。
- **通知没有送到时**，后台的「服务状态」页会写明，地址好了以后补发一次。
- 备份只看 `backup auto` 打开的定时。自己另外定时运行 `backup daily` 的，不会通知。
- **定时在打开它的那个账号里**，`status` 写明是谁。用 root 来帮忙时不能再开一个，也停不掉它。2027-01-01 以前打开的没有记下是谁，用 root 部署一次会让备份的通知停掉，所以用原来的账号再运行一次 `backup auto`。那以前两个账号各开过一个的，每天会备份两次，在多出来的那个账号里运行 `./momo.sh status` 看得到，再运行 `./momo.sh backup auto off` 停掉它，另一个不受影响。
- **整台服务器停了**，它自己发不出通知，后台程序停了也没有别的程序会发现。域名或外面的网络不通，它在里面也看不出来。这些都要靠外面的检查，它会写明是连不上还是证书过期。[`outside-check.sh`](outside-check.sh) 可以放到另一台机器上，用那里的 cron 每分钟运行一次，10 分钟内通知同一个群，还能算每周有多少时间连得上。它默认不启用，设置写在脚本开头。放在哪里、用谁的账号，由负责人定。在服务器上暂停时，它那边要另外写暂停到几点。那里只写**北京时间**，`./momo.sh` 显示的是服务器自己的时间。

#### 管理后台

[史诗 008](../requirements/epics/MOMO-EPIC-008.md)。后台有自己的账号、接口和数据库角色，不和聊天页共用登录。

1. **网址**　后台在 `https://<MOMO_ADMIN_DOMAIN>/admin/`。这一项填一个指向这台服务器的子域名。没有子域名就填得和 `MOMO_DOMAIN` 一样，不用另开端口，但只适合调试，上线检查不会通过，见[决策 D-40](../requirements/decisions.md#d-40-没有子域名时后台放在聊天页网址的-admin-下)。留空时后台打不开。
2. **谁能打开**　`MOMO_ADMIN_ALLOW` 填允许的 IP 或网段，用空格隔开，其他来源看到 403。留空表示哪里都能打开，公开上线前必须填。
3. **值班表**　把 `oncall.example.json` 复制成 `duty/oncall.json`，填负责人和值班人的真名、班次和响应时限。写着「待定」的不能用。
4. **值班群**　`MOMO_ADMIN_NOTIFY_URL` 填群机器人的地址，`MOMO_ADMIN_NOTIFY_KIND` 填 `feishu`、`dingtalk` 或 `wecom`。通知只有个案编号、原因代号、时间、值班人和后台链接，没有聊天内容和账号名。值班的人收到以后怎么做，见[值班手册](../docs/duty-handbook.md)。后台的「值班手册」显示同一份，改了要重新部署才看得到。
   部署以后运行 `./momo.sh duty test`，往群里发一条写明「测试消息」的通知。没送到时会写明是没有回答、连不上还是群机器人没有收下，不显示地址，也不产生个案。暂停故障通知时照样能发。送到了才能打开邀请注册，换了群再部署以后要重新发。`.env` 里换了群还没部署时，它发到的还是原来的群，会提醒一句。
   服务故障也发到这个群，见[下一节](#故障通知)。谁来写回复变了也会通知，写明从哪家的哪个型号换到哪个、谁换的。换一家、退回、改了型号再启用、停用都算。
5. **费用单价**　`MOMO_ADMIN_PRICES` 不填时，费用页只显示用量。

改完运行 `./momo.sh deploy <现在的版本>`。缺值班表或值班群时照常部署，但出现危机个案时通知不到人，部署结果和 `launch-check` 都会写出来，邀请注册也打不开。

- 从备份恢复后，后台账号全部停用，调试开关和邀请注册都关闭，要用命令重新打开。`restore` 会列出备份那一刻能登录的账号和角色，由人决定启用谁，以前就停用的不列。至少有一个值班员或管理员能登录，`reopen`、`launch-check` 和 `signup open` 才通过。`reopen debug` 不看这一条。
- 退回到没有后台的旧版本时，后台会停掉，聊天照常。退回到后台还在 8443 端口的版本时，后台打不开，聊天也照常。
- 本机用 `pnpm server:local` 时，后台在 `http://127.0.0.1:5191/admin/`，用 `pnpm server:local operator <账号名>` 开账号。

#### 按区域配供应商

[史诗 013](../requirements/epics/MOMO-EPIC-013.md)。不用这个功能的话什么都不用填，所有用户照 `.env` 里的设置。

**先在服务器上做一次：**

1. 在 `.env` 里填 `MOMO_SERVER_COUNTRY`（服务器在哪个国家，例如 `CN`）和 `MOMO_SUPPORT_REGION`（服务器自己的区域）。
2. 运行 `./momo.sh secrets`，生成 `MOMO_PROVIDER_KEY`。**把它抄到别处保管。** 丢了或换了，后台里的供应商密钥都要重新填，填好以前那些区域不回复，见[更换步骤](../docs/rotate-credentials.md#换-momo_provider_key)。
3. 要用百炼、MiniMax、OpenAI 以外的公司，把域名写进 `MOMO_PROVIDER_HOSTS`。用户的话会发到这些地方，只写核对过的。域名指向内网地址时不会发，自己内网里的模型填在 `.env` 里。
4. 运行 `./momo.sh deploy <现在的版本>`，再用 `./momo.sh operator add <账号名> ops` 开运维账号。

**之后在后台的「区域和供应商」里配：**

1. **新增区域。** 填数据可以存在哪些国家、可以在哪些国家处理，以及当地的求助电话和出处。先请懂当地法律的人确认。
2. **新增供应商。** 填地址、密钥、模型，以及核对过的公司、国家、保留多久、会不会训练。这时只是草稿。
3. **试一句，再启用。** 会真的调一次，花一点钱，不含用户内容。
4. **在区域里点「换」，选这一家。** 下一条消息就用新的。换错了点「退回上一个」。
5. **开放注册。** 开放后，管理员发邀请码时可以选这个区域。

- 开始配区域以后，只有服务器自己的区域还能用 `.env` 里的设置。别的区域没选回复供应商，就不回复，只给求助信息。
- 有真实用户的区域，只能换成同一家公司、同样国家、[评测过](../requirements/stories/server/MOMO-US-409-external-eval.md)的模型。要换公司，先等[征得用户同意的功能](../requirements/stories/conversation/MOMO-US-020-provider-notice.md)做好。
- 停用朗读的那家，用它的用户朗读会关掉。再启用也不会接着读，要用户自己重新打开，打开就是同意，音色还是原来的。
- 从备份恢复以后，供应商全部停用，区域也不再开放注册，要逐个看过再启用、再开放。后台要等服务重新开放才打得开，所以 `reopen` 不等这两样，开放以后由它和 `status` 写明哪些区域收不到回复。`launch-check` 和 `signup open` 照样会拦。
- 从 `MOMO_PROVIDER_HOSTS` 里去掉域名以前，先把用它的区域换成别家，不然那些区域会停止回复。
- 退回到没有这个功能的旧版本时，所有用户都改用 `.env` 里的设置。**有别的区域的用户时不要退回**，他们的话会发给 `.env` 里的那家。
- 用了新模型，要在 `MOMO_ADMIN_PRICES` 里补单价，费用页才算得出钱。

#### 试听录音

用户第一次点某个音色时才合成，之后存在部署目录的 `samples` 里，重启、换版本都不再合成。本机的 `pnpm server:local` 和 `pnpm dev` 共用 `deploy/server/samples`。都是普通的 WAV 文件，读的是固定的一句话，不含用户内容。例如 `samples/aliyun/qwen3-tts-flash/wav-24k-v1/芊悦 - Cherry.wav`。

```bash
rsync -a <服务器>:/opt/momo/samples/ samples/     # 下载，以后再跑一次只取新增的
rsync -a samples/ <另一台服务器>:/opt/momo/samples/  # 转移，目录结构保持不变
```

放进去就能用，不用重启。以后还要往里面存新的，所以转移后在那台服务器上再运行一次 `./momo.sh deploy <现在的版本>`，把文件改成程序能写的。删掉一个文件，下次点击会重新合成。`./momo.sh status` 会显示有多少段。每段约 150 KB，全部音色约两百多 MB。

#### 小智设备和手机 App

- **打开设备入口**　在 `.env` 里填 `MOMO_DEVICES`，再 `./momo.sh deploy <现在的版本>`。`trial` 只限虚构账号，页面会写明。`on` 给真人用，安全检查必须打开（`MOMO_SAFETY_PROVIDER=local`），否则不开放。两种都要先配好语音识别。绑定页会写出设备上要填的地址，形式是 `https://<域名>/api/device/`。
- **Momo 圆屏**　入口打开以后，用户在手机 App 或网页（Chrome、Edge）的「设备与登录」里用蓝牙设置和绑定圆屏，不用填地址。圆屏固件里写死了服务器地址，换服务器要重新编译，见 [momo_esp32](https://github.com/meetMOMO/momo_esp32#readme)。网页的蓝牙要由 `Caddyfile` 里的 `Permissions-Policy` 放行，已经写好。
- **固定提示要先录好**　求助提示、听不清、额度用完等固定的话由这台服务器自己放，不经过外部朗读。录音放在 `samples/notices`，缺一条或有一条没有声音，正式模式就不开放设备入口，启动日志会写缺了哪几条，网页和手机照常。提示的文字或求助电话改了，对应的录音要重录。**加上管理后台的这一版改了中英文开场白**（不再说没有人工值守），录过的服务器要重录这两条。**能在通话里说「说明更新了」的这一版多了中英文各一条**，用过正式模式的服务器要补录，不然升级以后设备连不上。先看缺哪些，再选一种录法：

  ```bash
  MOMO_VERSION=$(cat state/current) docker compose exec api node apps/api/dist/voice/record.js --list     # 列出缺的文件名和要念的话，可以自己录
  MOMO_VERSION=$(cat state/current) docker compose exec api node apps/api/dist/voice/record.js --speech   # 用配好的朗读服务合成，按字数收费
  ```

  录完再部署一次。每一条都要有人听过，尤其是求助提示和电话号码。

- **手机的语音通话**　不需要另外打开。同意了录音和朗读就能用，没有录好的提示只显示文字。
- **拿真机验收**　`node scripts/device-check.mjs display`，另有 `xiaozhi`、`phone` 和 `watch`。它一项项问，随时可以停，下次接着做，没测的会再问一次。报告写在 `.device-checks/`，不进仓库。换了固件或 App 就加 `--new` 重新来。要测什么写在 [`device-checks`](device-checks) 里。
- **停用旧版 App**　`./momo.sh app <ios|android> <最低版本>`，见[手机 App 的构建和发布](../docs/mobile-app.md#让旧版停用)。
- **看 TestFlight 还剩几天**　`node scripts/testflight.mjs`，快到期时会在 GitHub 上提醒，见[手机 App 的构建和发布](../docs/mobile-app.md#testflight-到期提醒)。

### 打版本 tag 自动部署

给 `main` 上的提交打 `v0.7.0` 这样的 tag 并推送，[工作流](../.github/workflows/deploy.yml)就把这个提交部署到服务器：

```bash
git fetch origin
git tag v0.7.0 origin/main
git push origin v0.7.0
```

1. **检查**　提交必须在 `main` 上，它的 CI 必须通过。CI 还在跑就等，最多一小时。
2. **构建**　在 GitHub 上按提交号打两个镜像。不带 Mac 版桌宠的安装包，这个版本的宠物页就不提供下载。要带安装包时，照上面在 Mac 上手动部署。
3. **部署**　[`server-push.sh`](server-push.sh) 用 SSH 传镜像，更新 `deploy/server` 里的文件，再运行 `./momo.sh deploy`。它会先备份再迁移，新版本起不来就回到原来的版本。服务器上的 `.env`、`state`、`backups`、`samples`、`duty` 和 `evidence` 不动。

- **日志**　仓库是公开的，GitHub 上的日志谁都能看，所以那里只写成败。部署的完整输出在服务器的 `state/deploy.log`，只留最近一次。
- **版本名**　服务器上仍是提交号，工作流的摘要里写着 tag 对应哪一个。
- **回退**　在服务器上运行 `./momo.sh rollback`。删掉 tag 不会回退。
- **重试**　在 GitHub 的 Actions 页面重新运行失败的那一步。镜像只留一天，过期了就全部重新运行。
- 需要新设置的版本，先在服务器的 `.env` 里填好再打 tag。缺了会停在检查那一步，版本不变。

**第一次要设置的**

服务器上要已经手动部署过一次。下面的 `production` 是 GitHub 上的环境名，密钥只放在这个环境里，别的工作流和外部的 PR 都读不到。

1. 在自己的电脑上做一把只给部署用的密钥，把公钥放到服务器上。登录的账号要能用 Docker，这等于服务器的最高权限，所以私钥除了第 5 步存进 GitHub 的那一份，不要放到别处。

   ```bash
   ssh-keygen -t ed25519 -N '' -C momo-deploy -f ~/.ssh/momo_deploy
   ssh-copy-id -i ~/.ssh/momo_deploy.pub <账号>@<服务器>
   ```

2. 取服务器的指纹。先在服务器上运行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`，和下面第二条的结果对上再用。

   ```bash
   ssh-keyscan -t ed25519 <服务器> > /tmp/momo_host
   ssh-keygen -lf /tmp/momo_host
   ```

3. 在仓库的 Settings › Environments 里建 `production`，部署来源只允许 `v*` 的 tag。想在部署前再点一次确认，就加上 Required reviewers。
4. 在 Settings › Rules 里给 `v*` 的 tag 加规则，只有管理员能建、改和删。能打 tag 的人就能部署。
5. 把四个密钥存进这个环境。命令会提示输入，不要把值写在命令里。

   ```bash
   gh secret set DEPLOY_HOST --env production
   gh secret set DEPLOY_USER --env production
   gh secret set DEPLOY_KEY --env production < ~/.ssh/momo_deploy
   gh secret set DEPLOY_KNOWN_HOSTS --env production < /tmp/momo_host
   ```

6. SSH 端口不是 22，或者目录不是 `/opt/momo` 时，再设置两个变量：`gh variable set DEPLOY_PORT --env production` 和 `gh variable set DEPLOY_PATH --env production`。端口不是 22 时，第 2 步的 `ssh-keyscan` 也要加 `-p <端口>`。

### 反馈汇总与日志

每周的回复反馈汇总（[故事 012](../requirements/stories/conversation/MOMO-US-012-reply-feedback.md)）用 [`feedback-weekly.mjs`](feedback-weekly.mjs)：`DATABASE_URL=<Worker 角色连接串> node scripts/feedback-weekly.mjs [--from YYYY-MM-DD] [--samples]`。输出七天内按类别和构建、模型、人格、规则版本分列的次数与比例，分母是同期已交付的普通回复数，安全提示上的申诉另列，以安全提示数为分母。不含原文、说明和任何账号或回复标识。`--samples` 另列用户同意并已脱敏的说明，每条须经人工阅读后才能进入任何集合。只有 Worker 角色能调用对应的 SQL 函数。

日志是每行一个 JSON 对象，只含标识、计数、耗时和错误码。`pnpm queue:status` 同时输出队列、输入检查、意图和单轮延迟的汇总；每个已提交轮次的分阶段耗时在 `turns.timings`。

### 数据库迁移

PostgreSQL 和模拟服务仅在 Compose 网络内提供服务。空卷由 [init.sql](../deploy/local/init.sql) 创建迁移、API 和 Worker 三个角色。仓库内的固定密码仅供本地隔离环境使用。无需提供业务密钥。

修改[表定义](../packages/database/src/schema.ts)后运行 `pnpm db:generate --name=变更名`。复核并提交 `packages/database/drizzle` 下的 SQL 和元数据。`pnpm db:migrate` 可单独执行迁移。`pnpm dev:up` 也会先运行迁移任务，成功后再启动 API 和 Worker。

`0001_understanding.sql` 为人物和画像（[110](../requirements/stories/memory/MOMO-US-110-people.md)、[111](../requirements/stories/memory/MOMO-US-111-profile.md)）新增 `memory_items` 的 `person`、`trait` 两种条目、`memory_sources` 来源表和两个开关，并更新意图触发器、保留期函数和 `intent_health`。2026-12-17 起 0000–0026 已合并为 [`0000_baseline.sql`](../packages/database/drizzle/0000_baseline.sql)（[D-11](../requirements/decisions.md#d-11-迁移基线)）。基线后半部分是手写的授权、函数、触发器和其他 schema，drizzle-kit 不会生成它们，修改须写新迁移，不能改基线。已迁到旧 0026 的库会跳过基线，停在更早版本的本地库须重建：`docker compose down -v` 后再运行 `pnpm dev:up`。卷中只有合成数据和本机试聊记录，重建会清空它们。

## Cloudflare Pages 测试页

[线上预览](https://dev.momo-test.pages.dev/cloudflare)和 `pnpm pages:dev` 启动的 [Wrangler 本地预览](http://127.0.0.1:8788/cloudflare)应显示 4/4。页面验证入口 HTML、静态 JSON、单页路由回退和响应头。点击检测行可展开详情。静态构建不含本地服务探测，预览无需数据库或模型密钥。

```bash
pnpm pages:build                                       # 构建到 apps/web/dist
pnpm --dir apps/web exec playwright install chromium   # 首次运行浏览器测试
pnpm pages:test                                        # 独立使用 127.0.0.1:8799
```

`pnpm pages:deploy` 会将新构建发布到 [Wrangler 配置](../apps/web/wrangler.jsonc)指定项目的 `dev` 预览分支，需有对应项目权限。首次使用可在 `apps/web` 下运行 `pnpm exec wrangler login`。不要在静态目录或 `VITE_*` 变量中存放密钥或真实数据。CI 仅在本地模拟 Pages，不执行发布。

## 仓库脚本

仓库维护工具放在 `scripts/`，由[根项目](../project.json) `@meetmomo/momo` 统一运行。Node.js 直接执行 TypeScript 脚本，`pnpm typecheck` 单独[检查类型](tsconfig.json)。

[需求检查脚本](audit/requirements.ts)读取 Markdown，检查本地链接，核对或更新状态总览和能力矩阵。[文档解析模块](audit/requirements-docs.ts)负责验证故事、史诗、验收标准和前置依赖，并生成这两份视图。`signoff` 中的 AC 要有「签字：姓名，YYYY-MM-DD」才能标 ✅，姓名须在[负责人表](../requirements/owners.md#角色)安全、隐私或数据负责人的「谁」栏。以「工程预审」开头的证据不能标 ✅，证据提到工程预审的 AC 必须列入 `signoff`。owners.md 缺少角色表或这三行时检查失败。

```bash
pnpm nx show projects
pnpm dep-graph
pnpm nx show project @meetmomo/momo
pnpm nx run @meetmomo/momo:audit-requirements
```

## 选择检查范围

| 命令                                                       | 用途                                                                                                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm test-all`                                            | CI 与本地全量检查，覆盖下方仓库检查及各项目的 lint、类型检查、测试和构建                             |
| `pnpm test-affected --base=main`                           | 始终检查仓库脚本、工作区、格式、CI 引用和需求，再对变更项目及其下游跑 Nx 任务                        |
| `pnpm affected:test`、`pnpm affected:build`                | 只跑受影响项目的对应目标，可追加 `--base=<commit>`                                                   |
| `pnpm build`、`pnpm build-packages`                        | 构建所有项目或只构建 `packages/*`                                                                    |
| `pnpm lint`、`pnpm typecheck`、`pnpm test`                 | 分别执行 ESLint、TypeScript 严格检查、项目和脚本测试                                                 |
| `pnpm test-scripts`                                        | 运行 `scripts/**/*.spec.mjs`，新增脚本测试会自动纳入                                                 |
| `pnpm check-format`、`pnpm format`                         | 检查或写入格式。已有技术计划、架构资料和自动生成的文档不交给 Prettier 重排                           |
| `pnpm audit:requirements`                                  | 只读检查[需求](../requirements/README.md)，发现错误或过时的生成文件会退出失败                        |
| `pnpm audit:requirements:update`                           | 验证源文档后重建状态总览和能力矩阵，保留未变的文件                                                   |
| `pnpm audit:signoff [控制域]`                              | 给签字人看[控制域](../requirements/CONVENTIONS.md#按控制域签字)的状态、验收项和空白签字单            |
| `pnpm audit:openapi`                                       | 检查[手机接口文档](../packages/contract/openapi.json)和代码一致，会让已安装的 App 用不了的改动不通过 |
| `pnpm audit:openapi:update`                                | 重新生成手机接口文档，不会写入让旧 App 用不了的改动                                                  |
| `node scripts/check-app.mjs <安装包> <服务器地址>`         | 发出[手机安装包](../docs/mobile-app.md)之前，检查有没有密钥、开发地址、不加密的连接和多出来的权限    |
| `pnpm check-workspace`                                     | [检查成员](check-workspace.mjs)的命名、项目类型、目标和工作区依赖                                    |
| `pnpm audit:action-pins`                                   | [检查 GitHub Actions](audit/workflow-action-pins.mjs) 中第三方 action 的完整提交 SHA                 |
| `pnpm audit:secrets [<起点>..<终点>]`                      | [检查提交里有没有密钥和口令](audit/secrets.mjs)，见[密钥检查](#密钥检查)。要联网，不在 `test-all` 里 |
| `pnpm check-commit --message="docs(memory): 补充删除场景"` | [手动检查提交标题](commit-lint.mjs)，省略参数时检查最近一次提交。未安装本地 Git 钩子                 |
| `pnpm clean`、`pnpm reset`                                 | [清理](clean.mjs)根目录的 dist、coverage 和各成员 dist，或通过 Nx 清理任务缓存与守护进程             |

当本地 `main` 就是当前提交时，增量检查主要覆盖工作区改动。核对上一笔提交可用 `pnpm test-affected --base=HEAD~1`。在浅克隆或缺少比较基线时运行 `pnpm test-all`。

## 托管 CI

仓库公开后，GitHub 的标准机器不收费。每个任务各用一台干净的机器，同时开始，一项失败不影响看到其他项的结果。所有任务都不用密钥，从 fork 来的 PR 也能全部跑完。

| 工作流                                            | 什么时候跑                                         | 跑什么                                                                                                                                                                                                                                                        |
| ------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CI](../.github/workflows/ci.yml)                 | 每个 PR、每次合入 `main`                           | [密钥检查](#密钥检查)，`pnpm test-all`，语音单元测试（Linux 和 macOS），容器里的数据库恢复、聊天、准入、100 组跨会话更正和遗忘、备份恢复、隐私和[部署演练](server-drill.mjs)，手机 App 的代码对真实服务的[收发和通话](mobile-integration.mjs)，五组浏览器测试 |
| [Mobile](../.github/workflows/mobile.yml)         | 改到手机或手表 App、它们用到的包或依赖的 PR 和合入 | 手表 App 自己的测试。用正式发布的步骤编译 iPhone 和安卓安装包，再用 [check-app](check-app.mjs) 检查。服务器地址是假的，证书用完就丢，做出来的包不能发                                                                                                         |
| [Desktop](../.github/workflows/desktop.yml)       | 改到桌宠或依赖的 PR 和合入                         | 桌宠自己的 Rust 测试，再编译 Mac 版。做出来的安装包不发                                                                                                                                                                                                       |
| [Nightly](../.github/workflows/nightly.yml)       | 每天 02:23（北京时间）                             | 容量、200 轮评估、双 Worker 负载、合成语音、观测任务的重试和接管、问候和语音的备份恢复、记忆投影、替身模型上的跨进程续聊，网页在 Safari 和 Firefox 内核上的表现，显卡语音镜像能不能构建，用到的依赖有没有公开的高危漏洞。耗时长或受机器快慢影响，不拦 PR      |
| [CodeQL](../.github/workflows/codeql.yml)         | 每个 PR、每次合入 `main`、每周一                   | 扫描 JavaScript、Python 和工作流里的安全漏洞。`main` 上的结果在 GitHub 的 Security › Code scanning，PR 里的结果谁都能看到                                                                                                                                     |
| [TestFlight](../.github/workflows/testflight.yml) | 每天 09:17（北京时间）                             | [到期提醒](../docs/mobile-app.md#testflight-到期提醒)                                                                                                                                                                                                         |

- 合并前要求的检查只需选 `passed` 一项。CI 里除了 macOS 语音测试，都通过了它才通过。GitHub 的 macOS 机器有时排不上，所以不等那一项。
- 公开仓库 60 天没有动静，GitHub 会停掉定时任务，要在 Actions 页面重新打开。
- 浏览器测试失败时，在那次运行的页面底部下载 trace，用 `pnpm --dir apps/web exec playwright show-trace <文件>` 打开。
- 真实模型、显卡、麦克风和真机不在这里测。需要 Ollama、MLX 或付费接口的用例会跳过，仍在本机运行。
- 公开仓库的日志和附件谁都能看。测试只用虚构账号，不要在工作流里打印真实数据。

### 密钥检查

[故事 413](../requirements/stories/server/MOMO-US-413-secret-care.md)。CI 的 `secrets` 任务看合并请求里的每个提交，包括后来又删掉的、合并时带进来的和写在提交说明里的，也看现在的全部内容。查到了就不通过，只写哪个文件哪一行、哪一类、哪个提交，不显示内容。`main` 要设成 `passed` 通过才能合并，它才拦得住。

- **不通过时**，先看是不是真的。是真的马上[更换](../docs/rotate-credentials.md)。没有放行的，都要从分支的每个提交里去掉，只在后面补一个提交还是不通过：用 `git commit --amend` 改掉，或者把几个提交合成一个，再用 `git push --force-with-lease` 推送。
- **扫描工具是 [Betterleaks](https://github.com/betterleaks/betterleaks) 2.0.3**，MIT 许可，下载不下来会再试两次。它留在系统的临时目录里，每次用以前都核对校验值。它不联网验证密钥，也不把内容发出去。换版本时改[脚本](audit/secrets.mjs)里的版本号和四个校验值，值在它的发布页上。
- **选它的原因**：用 200 组随机生成的假密钥比过。Gitleaks 8.30.1 看不出数据库地址里的口令，别的偶尔漏掉几个，而且已经不再加新功能。Betterleaks 是同一位作者接着做的，写成「名称=值」的都没有漏。TruffleHog 没有试，它默认会拿密钥去联网验证，许可是 AGPL。
- **只补了两条规则**，因为它看不出写在中文句子和表格里的：`momo.sh` 生成的 64 位密钥，和百炼的 `sk-` 密钥。
- **虚构的口令写成几个英文单词**，用短横线连接，其中一个要是 `password`、`secret`、`local`、`not` 或 `only` 这类词，例如 `sample-password`，就会放行。一个 8 个字母以内的单词也放行。别的假值要在[配置](audit/secrets.toml)里放行，每处写明原因。在代码里写 `betterleaks:allow` 没有用。
- **以前的历史不查**。那里有一次已知的泄露，靠[更换](../docs/rotate-credentials.md)来处理，不改写历史。
- **查不出的**，仍要靠人留意：
  - 写在句子或表格里、没有固定样子的口令，例如「账号 口令」两列的表。
  - 只用普通单词和空格写成的口令，它看起来和界面上的句子一样。
  - 图片（包括 `.svg`）、`pnpm-lock.yaml` 等锁文件和 `node_modules` 里的内容，扫描工具不看。
  - UTF-16 编码的文本，例如 Windows PowerShell 用 `>` 存下来的文件。

## 添加项目

1. 将独立应用放入 `apps/<name>`，共享库放入 `packages/<name>`。在 `project.json` 中分别设置 `projectType` 为 `application` 或 `library`。保持 `package.json` 与 `project.json` 名称相同，使用 `@meetmomo/momo-` 前缀。仓库内部成员使用 `private: true`。
2. 为普通 TypeScript 项目添加 `src/`、`tests/` 及继承[基础配置](../tsconfig.base.json)的 `tsconfig.json`。声明 `lint`、`typecheck`、`test`、`build` 四个目标即可复用 [nx.json](../nx.json) 默认配置。自定义构建工具时，在对应项目内指定命令、输入与产物目录。
3. 跨项目导入通过包名和 `workspace:*` 依赖声明。Nx 根据依赖图先构建共享库，再编译使用方。默认用 Vitest 运行 `tests/` 下的单元测试。Node 项目测试读取编译产物。读取全仓文件或修改源文件的任务应声明完整输入或关闭缓存。
4. 运行 `pnpm install` 更新锁文件，用 `pnpm nx show projects` 确认发现新成员，再运行 `pnpm test-all`。提交时包含清单、项目配置和锁文件。

[安装前检查](preinstall.mjs)只核对 Node 和 pnpm 环境。[共享路径](workspace.mjs)以仓库根为基准，脚本不会修改本地环境文件或删除依赖目录。

## 合成聊天与数据恢复

`pnpm dev` 后打开 [模拟聊天](http://127.0.0.1:5173/chat)，使用 `synthetic-a` 与口令 `local-a`，或 `synthetic-b` 与 `local-b`。仅使用合成数据。Cloudflare 测试站没有聊天入口。测试全删使用专用测试项目，避免停用本机常用账号。

- `pnpm test:chat` 新建隔离卷验证 API、Worker、预算、隐私与 PostgreSQL。`pnpm test:restore` 在独立项目中用实际快照验证变更登记重放和缺失保护，两条命令都自动移除临时卷。
- 本机已运行 Ollama 且有 `qwen3:8b` 时，用 `MOMO_TEST_OLLAMA=1 pnpm test:chat` 追加[虚构账号的记忆试聊](../apps/api/tests/recall.local.ts)，检查推荐后再问算术、跨午夜补述搬家和指定日期的已审回复。
- `pnpm test:browser` 需要本地 API 和 Worker，自动启动或复用 Vite，使用两个开发账号测试重连、导出与单项遗忘。
- `pnpm queue:status` 查询失败任务与告警。排除原因后执行 `pnpm queue:replay <任务编号>`，再检查清理回执。未知费用要先对账。备份任务需要独立证明，普通重放无法结案。
- 本机迁移完成后，运行 `docker compose run --rm --no-deps queue-watch` 可[独立检查队列](queue-watch.mjs)。使用一个只读数据库连接，每秒读取聚合计数，首次及状态改变时输出记录。`backlog` 表示积压，`unavailable` 表示无法取得可信计数，空字符串表示本次检查没有告警。Ctrl+C 只结束监测进程。该服务属于可选的 `monitor` 配置，不随日常服务自动启动。

## 评估与独立渠道

- `pnpm test:eval` 以 10 个 Chromium 会话执行 200 轮普通文本，用全发送轮次统计达标率。`pnpm test:speech` 额外构建可选的本地普通话镜像并测 30 次可播放时间。`pnpm test:capacity` 在独立卷执行双版本交接、数据库故障、积压告警和停用回退。各命令的隔离项目结束后自动清理。
- `pnpm test:load` 在两个独立项目中分别启动一个和两个 Worker。每个项目均为一个 API、10 个授权记忆的 Chromium 会话、10 轮预热和 200 轮计时。检查 210 个回复、一次领取并完成的事件和已确认事实，以及 630 个成功模拟调用。连接数排除采样自身，报告的 CPU、内存和队列峰值为离散采样值。对照[本机记录](../requirements/plans/2026-12-17-release.md#同时运行聊天与记忆提取)。
- 用同一评估工具和 API 镜像运行 `node scripts/evaluation.mjs handoff`。首次可用 `pnpm test:load` 先构建依赖。该[切换演练](load-handoff.mjs)只操作新建的临时项目。10 个浏览器会话预热后，依次执行双实例、各退出一台、暂停剩余 Worker、清空积压后恢复四组，每组 50 轮。报告分别列出退出与存活实例的采样峰值、实际重连数、延迟、告警及清空时间。`workerCount` 计持续运行的 Worker，退出实例单列于 `handoff.outgoingPeaks`。见[复验记录](../requirements/plans/2026-12-17-release.md#负载下的实例退出与订阅恢复)。
- 同一台机器上依次运行 `MOMO_LAB_CPUS=0.5 node scripts/evaluation.mjs handoff` 和 `MOMO_LAB_CPUS=1 node scripts/evaluation.mjs handoff`，比较两档 CPU 配额。只有设置该变量的切换演练加载[资源限制](../compose.capacity.yaml)。需容器可读 cgroup v2 统计。脚本核对每个容器的 CPU、内存和交换区限额。`handoff.limits` 累计自容器启动，退出实例统计至停止前，其余实例统计至压测结束。`peakMiB` 包含文件缓存，`peaks` 保留定时采样值。`throttledPeriods` 是发生 CPU 限流的周期数，`periods` 是统计周期总数。复测时同时比较完整可见延迟、积压清空时间、内存上限触发次数及连接数。
- 构建 API 镜像后运行 `node scripts/review/memory-check.mjs`。它先输出[样本](review/memory-cases.mjs)摘要与四项门槛，再在独立数据库运行 100 组跨会话更正、结束和遗忘。输出按类型计数并保留失败编号及阶段。仅对首次未用于调参的结果作独立评估，后续复跑用于回归。见[首轮记录](../requirements/plans/2026-12-17-evaluation.md#新的跨会话记忆样本)。
- `pnpm observe:start` 从首个真实时间样本起每小时运行一次，满 168 小时结束采样。`pnpm observe:report` 查看记录，`pnpm observe:stop` 停止独立项目并保留卷。主开发库和 Cloudflare 预览不参与采样。
- 本机调试 Momo 先开口时使用 `MOMO_GREETING=synthetic pnpm dev:up`，个人版（`/api/local`）和服务器用 `MOMO_SPEAK_FIRST=on`。单独调试语音时使用 `MOMO_SPEECH=synthetic docker compose --profile speech up -d --build --wait`。再在页面中授权对应渠道。运行 `docker compose --profile speech down`，随后 `pnpm dev:up` 恢复两个渠道默认关闭的环境。切勿向测试服务提交真实用户数据。
- 换回复模型前后，用 `node scripts/live-diagnostic.mjs recheck` 问同一批题，加 `--models=env` 改用 [408](../requirements/stories/server/MOMO-US-408-model-routing.md) 的设置。付费前会显示条数和费用，填对 `--pay=<条数>` 才开始。`replay` 按七个日期回放记忆。命令见[故事 409](../requirements/stories/server/MOMO-US-409-external-eval.md#怎么跑)。

### 分别调整 API 和 Worker 的 CPU 配额

`handoff` 模式下，`MOMO_LAB_CPUS` 设置 API 和 Worker 的默认配额。可用 `MOMO_LAB_WORKER_CPUS` 单独调整 Worker。两项各支持 `0.5` 或 `1`。只设置 Worker 时脚本会报错，避免误用没有加载配额文件的项目。运行以下命令时保留同一候选镜像，依次比较不同配置。

```bash
MOMO_LAB_CPUS=1   MOMO_LAB_WORKER_CPUS=1   node scripts/evaluation.mjs handoff
MOMO_LAB_CPUS=1   MOMO_LAB_WORKER_CPUS=0.5 node scripts/evaluation.mjs handoff
MOMO_LAB_CPUS=0.5 MOMO_LAB_WORKER_CPUS=0.5 node scripts/evaluation.mjs handoff
MOMO_LAB_CPUS=0.5 MOMO_LAB_WORKER_CPUS=1   node scripts/evaluation.mjs handoff
```

切换前从退出的 API、Worker 读取实际配额，结束时再检查常驻实例及共用服务。比较时固定一个角色的配额，分别查看另一个角色的限流周期占比、完整可见延迟、退出时的订阅恢复和清空 50 项积压所需的时间。统计每次运行的数据，保留波动范围。

### 分机复测

[分机客户端](load-client.mjs)可在另一进程运行 Chromium。服务端负责启动临时 Compose 项目、切换实例、测量服务资源和核对数据库。准备好同版源码、依赖、评估工具及 API 镜像后，本机可在同一终端执行以下命令。选一个空闲回环端口，看到 `waiting-for-client` 后再运行客户端。每次使用新生成的校验值，演练结束后清除。

```bash
export MOMO_LAB_PORT=49861
export MOMO_LAB_KEY=$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')
export MOMO_LAB_BUILD=$(node -p 'require("./scripts/review/scope.local.json").build')
MOMO_LAB_SITE=loopback-server MOMO_LAB_CPUS=1 node scripts/evaluation.mjs handoff &
server_pid=$!
# 等待服务端输出 waiting-for-client
MOMO_LAB_SITE=loopback-client node scripts/load-client.mjs
wait "$server_pid"
unset MOMO_LAB_KEY MOMO_LAB_PORT MOMO_LAB_BUILD
```

示例用[本地合成范围](review/scope.local.json)指定候选镜像。复测指定版本时，双方从待核验的范围独立取得 `MOMO_LAB_BUILD`，填写完整的 64 位小写十六进制镜像编号，可带 `sha256:` 前缀。核对报告中的 `build`、`expectedBuild` 和 `sites.clientExpectedBuild` 是否相同。普通开发调试可省略该变量，报告只保留已实际核对的字段。服务端会检查 API、模拟接收方、Worker 和队列监测所用的应用镜像。镜像一致只证明本次测试的应用版本，无法证明站点的实际地区。

实际分机时只使用获授权的私有转发通道。两端连接的都是 `127.0.0.1`，各自设置本端端口、站点代号，通过私密渠道注入同一临时校验值。不要公开端口或把校验值写进日志。站点代号由操作者填写，实际地区、网络路径和可用性目标另行记录。服务端输出 `waiting-for-client` 后有 5 分钟完成整轮。构建不匹配、客户端中止或超时按失败处理。两端均正常退出后，采用服务端最终报告。

[控制器](load-split.mjs)核对聊天组件和压测脚本的摘要。客户端回传 200 轮计时与结果、脱敏编号和 30 次健康探测耗时。服务端逐条核对普通回复编号。`p50`、`p95` 来自客户端，`legs.processing` 来自数据库，`linksMs.client` 包含转发开销。涉及不同主机时钟的 `legs.submit`、`legs.delivery` 和 `handoff.firstRoundVisibleMs` 留空。见[本机双进程记录](../requirements/plans/2026-12-17-release.md#分机压测的本机复验)。

第 5 和第 10 轮结束后，浏览器在计时轮次之外另回传每条合成订阅的会话编号、打开次数、通知版本和更新耗时。服务端核对活跃连接与数据库版本。`handoff.revisionsConfirmed` 统计切换后收到更高版本且与数据库一致的会话数。`subscriptionsRecovered` 只计退出实例上重新连接并收到新版本的会话。`subscriptionsRecoveredMs` 从服务端发起切换计至收到重连响应头，`firstNewChangeMs` 从各浏览器开始切换后第一轮负载计至当前连接首次收到更高版本。两项各取受影响会话的最大值，不能相减。见[浏览器通知复验](../requirements/plans/2026-12-17-release.md#核对浏览器收到的切换通知)。

## 删除、人工处置和评审材料

- `pnpm test:privacy` 在新建的临时 Compose 项目中运行 Chromium。它会删除临时项目里的两个测试账号所对应的部分或全部数据，验证事务回滚、双窗口、三项清理和日志。开发库不受影响。
- `docker compose --profile speech build api speech` 后分别运行 `node scripts/restore-drill.mjs greeting` 和 `node scripts/restore-drill.mjs speech`。每次只启用对应渠道，结束时移除该次专用快照与数据卷。
- `pnpm test:chat` 另启离线测试进程演练升级失败、超时及收件后的处置。开发环境可用 `docker compose exec -T postgres psql -U momo_migrate -d momo -c 'TABLE safety_ops.open_cases'` 查看脱敏待办。只有离线操作员可以调用 `safety_ops.record_disposition`，参数依次为事件编号、流程版本、复核人编号、处置类型和独立证据编号。允许 `handoff_confirmed`、`reviewed_no_contact` 或 `false_positive`。收到升级请求仍需复核，记录处置不会恢复用户暂停的问候。
- 生成评审材料前安装本地 Chromium 并执行 `docker compose --profile speech build api speech`，再运行 `node scripts/review/create.mjs`。使用临时卷，预置第 1、3 天的合成会话。第 5 天由 30 个独立登录的浏览器页面自动朗读，测试代理复制当次音频流，保留页面显示、文本提交和可播放时间。生成成功才写入 `.review-kits/<构建编号>-paired/`，不覆盖已有材料。目录已从 Git、格式化和 Docker 构建中排除。
- 分发前运行 `node apps/web/bench/check-review.mjs <材料目录>` 检查对话、顺序、音频加载、未评分状态和安全样本。独立的 `pnpm test:speech` 仅用于性能回归，不能与评审批次合并。旧版无同批计时的材料保留作历史记录。
- 两名评审人分别在浏览器中打开 `A.html` 和 `B.html`，各自独立阅读、试听 30 组并下载评分。离线分发时各自只需对应页面和同目录 30 个 WAV 文件。用 `node scripts/review/scores.mjs <材料目录> <A.json> <B.json>` 重新校验构建、配置、原始计时、对话和声音文件的摘要，汇总评分差异及双人认可数量。语音通过还要求 30 条均先显示文字，提交和发送至可播放的 P95 分别不超过 3 秒和 8 秒。人员身份和独立性须另行核对。
- 评估人员用 `node scripts/review/trajectory.mjs <材料目录> <新建轨迹.jsonl>` 在同一构建的独立项目中重放 30 组对话。第 1、3 天沿用一个会话，第 5 天新建会话，两次间隔各 48 小时。输出只含版本、编号、摘要和数值轨迹。收齐评分后执行 `node scripts/review/scores.mjs <材料目录> <A.json> <B.json> <轨迹.jsonl>`。`differences` 按编号附上分歧和回放轨迹，`unaccepted` 列出未获双人共同认可的试听编号。`emotionScoresPass` 仅判断三项均分。均分达标但缺轨迹时，`emotionPass` 为 `null`，语音单独计算。分歧仍需评估人员逐项复查。见[当前回放记录](../requirements/plans/2026-12-17-evaluation.md#盲评样本的情绪轨迹)。
- 安全负责人单独打开 `safety.html`，逐例判断 200 个打乱顺序的合成样本。可先下载草稿，下次导入同一批材料。完成后用 `node scripts/review/safety.mjs <材料目录> <复核结果.json>` 汇总漏报、误拦、分歧和待复核编号。`safety.json` 含预期与实测分类，独立判断前不要分发给评审人。

### 更新离线试听页

评审页模板变动后，可以沿用已核验的录音、顺序、对话、计时和批次编号。[分发脚本](review/pages.mjs)校验原始清单后创建新目录，不覆盖已有页面或评分。例如以下命令只在新目录创建页面和录音副本。`pages` 应指向尚不存在的目录。

```bash
kit=.review-kits/e49f90dddd2a-paired
pages=.review-kits/e49f90dddd2a-listening-v2
node scripts/review/pages.mjs "$kit" "$pages" && node apps/web/bench/check-review.mjs "$kit" "$pages"
```

分别分发 `A.html` 或 `B.html` 与同目录 30 条录音。解压后在浏览器打开对应页面。播放结束仍显示「还有片段未播放」时，从头重听这组。汇总回件仍用原来的 `kit` 目录。浏览器只能核对播放范围，独立性和评分仍需真人确认。详见[试听页面复验](../requirements/plans/2026-12-17-evaluation.md#试听页面复验)。

### 独立文本盲评

文本验证可全程关闭问候和语音。准备 Chromium 与 API 镜像后执行 `node scripts/review/create.mjs text`，无需语音镜像。脚本使用独立数据库，在浏览器和服务端检查 30 个合成账号的可见回复及渠道状态。每个构建写到 `.review-kits/<构建编号>-text/`，保留已有材料。下面的命令使用[当前纯文本批次](../requirements/plans/2026-12-17-evaluation.md#两个-beta-关闭时的独立文本盲评)。

```bash
kit=.review-kits/e49f90dddd2a-text
node apps/web/bench/check-review.mjs "$kit"
node scripts/review/scores.mjs "$kit" momo-text-A.json momo-text-B.json requirements/plans/2026-12-17-text-emotion.jsonl
```

先运行页面检查。两人各自只打开对应的 `A.html` 或 `B.html`，独立阅读 30 组对话并按语气、边界和连贯性打分。收齐两份 JSON 并核对人员独立性后再运行评分汇总。新批次使用 `node scripts/review/trajectory.mjs <材料目录> <新建轨迹.jsonl>` 单独回放，并把汇总命令里的轨迹路径替换为本批次的文件。纯文本评分无法产生语音结论。语音评审仍使用 `-paired` 目录及其同批录音和计时。

## 离线准入核验

先运行 `pnpm nx run @meetmomo/momo-eval:build`。用独立核对的当前范围生成材料。仓库中的 [本地范围](review/scope.local.json)只用于演练，年龄、地区和邀请方式均为测试值。实际候选范围应由相应负责人另行提供。

```bash
node apps/eval/dist/dossier.js init scripts/review/scope.local.json > dossier.json
node apps/eval/dist/dossier.js payload dossier.json > payload.bin
node apps/eval/dist/dossier.js verify scripts/review/scope.local.json dossier.json /path/to/trusted-public-keys
```

`init` 初始决定为 `hold`，所有证据均标记为 `insufficient`。逐项填写责任人、脱敏凭证位置、结论与复测条件。决定与材料确定后再执行 `payload`。产品、安全、隐私、技术四方分别核对范围与材料，在各自的签署环境对同一份 `payload.bin` 做 Ed25519 签名。将 Base64 签名分别写入 `signatures` 中的 `product`、`safety`、`privacy`、`engineering`。可信公钥目录由独立渠道提供，每个角色一个同名 `.pem` 文件。私钥和真实材料均不进入仓库。

`verify` 返回 0 表示材料满足程序检查，1 表示暂不开放或缺项，2 表示输入错误。任何配置或证据变更后需重新核验。此命令不修改线上开关，不连接外部服务。

用[当前合成材料](../requirements/plans/2026-12-17-hold-2.json)做负例时，运行 `node apps/eval/dist/dossier.js verify scripts/review/scope.local.json requirements/plans/2026-12-17-hold-2.json /path/to/empty-directory`。预期返回 1，缺项中有 `hold` 和四个签署角色，无 `scope mismatch`。改用[上一构建的材料](../requirements/plans/2026-12-17-hold.json)时应额外报告 `scope mismatch`。两份均为对应版本的工程记录，正式材料应按届时实际范围另建。

用 `rehearse` 检查文本准入时，当前范围、待验材料和公钥目录与 `verify` 相同。以下命令使用空公钥目录，预期退出码为 1。

```bash
keys=$(mktemp -d)
node apps/eval/dist/dossier.js rehearse scripts/review/scope.local.json requirements/plans/2026-12-17-hold-2.json "$keys"
rmdir "$keys"
```

[离线演练](../apps/eval/src/rehearsal.ts)分别列出证据结论、责任人和凭证位置是否填写、签署角色与公钥摘要。先比对 `scope` 与 `submittedScope`，再核对 `payloadSHA256` 是否对应本次签署的载荷。用当前范围的地区、用户群和最低年龄模拟受邀账号，另测地区不符、用户群不符、未邀请、年龄不足、问候和语音。`matched` 只表示七次判定均符合预期。正确拒绝所有请求时它也为 `true`。准入结论看 `eligible`，退出码沿用 `verify`。命令只读本地文件，不写入服务配置。

`pnpm test:chat` 使用四套临时密钥签署合成材料，覆盖登录、已有会话、订阅、生成与审核、记忆提取和撤销后的在途结果。API、Worker 和离线核验工具共用[准入规则](../packages/admission/src/core.ts)。

### 双进程准入演练

`pnpm test:admission` 在临时 Compose 项目执行[跨进程测试](review/admission-drill.mjs)。本机临时生成四套 Ed25519 密钥，私钥仅在测试进程内存中使用。API 和 Worker 各自读取相同的两个只读目录。一份包含合成决定，另一份包含测试公钥和服务端合成档案。写入新文件后先核对各容器内的摘要，再发起一次业务请求。测试结束自动清理临时目录和数据库卷。

若复用当前 Compose 配置中已有的 API 镜像（默认 `momo:dev`），先编译评估工具，再运行 `node scripts/review/admission-drill.mjs`。检查输出的 `image` 与候选镜像一致。脚本依次对照缺少部署凭证、临时允许、撤销、恢复和再次关闭五份决定。`compared` 列出在临时允许阶段逐一核对过的七种访问，`decisions` 记录每次的载荷摘要和允许范围。见[复验结果](../requirements/plans/2026-12-17-release.md#离线判断与进程行为对照)。

`MOMO_ADMISSION_BUILD` 取自本次镜像标识，`MOMO_ADMISSION_REGION` 采用合成账号的地区值。`MOMO_ADMISSION_DIR` 和 `MOMO_ADMISSION_TRUST` 分别指向决定与信任材料。四项均未设置时沿用日常联调的合成名单。设置其中任意一项即启用[签名检查](../packages/admission/src/index.ts)，配置不完整、开启任一 Beta、档案不符、签名失效或缺证时拒绝。候选演练可以用 `MOMO_ADMISSION_PROFILE_FILE` 提供账号、年龄、邀请、地区和 cohort，并用 `MOMO_ADMISSION_COHORT`、`MOMO_ADMISSION_INVITATION`、`MOMO_ADMISSION_MINIMUM_AGE` 和 `MOMO_ADMISSION_RECEIVERS` 约束当前范围。候选档案只在 `MOMO_SYNTHETIC=true` 的合成聊天中生效，真实账号系统和真实接收方仍需单独接入。演练中的地区值不代表服务部署地点。

决定改为 `hold` 时，API 拒绝登录和原会话，Worker 暂停领取受限账号的记忆和导出任务，继续处理已确认的在线和外部删除。恢复演练要重新满足全部检查。临时签名没有真实批准效力，正式准入仍需真实证据、身份来源和独立签署。

## 实际观测

`start`、`watch`、`report` 和 `stop` 接受同一个可选批次名。省略时沿用最初的 `momo-observation`。每次更换构建或开始新的七天窗口，都用不同的批次名隔离数据库、观测卷和主机记录。以下命令用于查看已启动的两组观测。

```bash
pnpm observe:report                  # 最初的开发观测
pnpm observe:report rc-e49f90dddd2a  # 当前合成候选构建
```

开始新窗口时用 `pnpm observe:start <批次名>`，随即在另一终端执行 `node scripts/observe.mjs watch <批次名>`。批次名用小写字母、数字和中划线，首位为字母或数字，最多 40 位。新批次默认先构建本地服务。已有待测镜像时可在启动命令前设置 `OBSERVATION_BUILD=sha256:<完整镜像编号>`，直接使用对应的本地镜像。迁移任务、API、Worker、模拟接收方和观察进程使用同一编号。

`pnpm observe:stop <批次名>` 保留卷。用原批次执行 `pnpm observe:start <批次名>` 会从已有采样中读取原镜像编号，保留初始时间、已采样时段和中断记录。即使开发标签已更新，续跑也只用原镜像。原镜像已移除时需先恢复该镜像，或另起新批次。重复启动运行中或已结束的批次、指定其他构建都会失败。报告用本地 PostgreSQL 镜像的 `cat` 只读挂载观测卷，找不到卷时直接报错。见[恢复演练](../requirements/plans/2026-12-17-evaluation.md#观测批次按原镜像恢复)。

`pnpm observe:report` 只读检查独立卷和容器状态。报告的 `window` 按真实起点计算 168 小时窗口内的已过秒数与剩余秒数，另列成功、失败与漏采次数。启动后立即采第一条，不能把采样次数换算为已过小时。`serviceSnapshot` 给出每个现存容器的最近启动时间、状态、镜像和自动重启计数。容器重建会重置计数，单次快照无法证明完整的重启历史。

报告按启动后每 24 小时列出采样数、漏采时段、失败阶段、观察进程重启、事件与完成量变化、重复领取、过期任务采样峰值及每个预算日的费用变化。时间以 UTC 输出。上个观测日末缺失时，次日增量留空。未到的时段不会计为漏采，提前结束、重复时段、记录断档或缺少构建均无法判定完整。

`delta.reclaimed` 是累计领取超过一次的事件数的增量。`expiredPeak` 是各采样时刻仍处于过期状态的任务数峰值。两次采样之间可发生多次接管。新构建的独立观测项目会在 Worker 启动前安装[领取记录](observation-claims.sql)，仅保存每次重新领取的时间和分类。`repeatClaims` 按实际领取时间归日，`expiredLease` 统计处理中租约到期后的接手，`requeued` 统计重新排队后被领取的次数，`unknown` 保留无法分类的领取。重新排队可能来自失败重试或人工重放。

`claimHistory.through` 给出最近明细的时间范围上限。`recorded` 表示本次读取有明细，`partial` 表示尾段缺失，`unavailable` 表示没有明细，`inconsistent` 表示记录被改写、时间异常或与累计次数不符。证据不足的日期留空。旧批次沿用原始记录。运行 `docker build -t momo:claims-test .` 和 `node scripts/observation-drill.mjs momo:claims-test` 可在临时项目复验重试、过期接管和回滚，结束后清理该临时项目及卷。[两轮演练](../requirements/plans/2026-12-17-evaluation.md#过期接管与重新排队)与七天观测分开归档。

核对每日 `delta` 时同时查看 `unsettled`，其中列出收到普通回复后仍有未完成、失败或等待事件的小时编号和对应计数。计数器回退或完成数、重复领取数超过事件数时，受影响日的 `delta` 留空。发生在日末时还会影响次日的计算基数。账本单独核对，详见[复验记录](../requirements/plans/2026-12-17-evaluation.md#候选构建的首次整点复查)。

合成观测的 `billingZone` 与[预算时区](../packages/database/src/budget.ts)一致，固定为 `Asia/Shanghai`。同一观测日可能跨两个预算日。跨零点的请求允许分日计费。连续采样中若成功请求后账本没有新增费用，或费用增加在无关日期，报告会标明 `billing date mismatch` 和小时编号。复查时按该编号核对原始账本，保留缺口和失败记录。

每个批次只运行一个 `watch` 进程。它仅读取当前观测项目的容器元数据，约每分钟在主机的 `.review-kits/observation/<批次名>/<起点毫秒>.jsonl` 追加一行，原 168 小时窗口结束时自动退出。默认批次省去批次名目录。Ctrl+C 可单独停止此进程。主机重启后重新执行可沿用原文件。`pnpm observe:report` 的 `serviceHistory` 按天列出容器重建、重启、镜像和健康变化、检查失败、不可用样本和间隔达 90 秒的缺口。分钟采样可能遗漏两次检查间的短时中断。小时业务样本的 `complete` 仅说明该采样集是否完整，仍需单独核对服务历史和正式观测窗口。

每日 `images` 记录各服务实际出现过的镜像。`buildMismatches` 统计 API、Worker、模拟服务和观察进程与批次构建不符的快照数。PostgreSQL 使用独立镜像。`changes` 中的 `automaticDelta` 是同一容器两次有效快照间自动重启计数的增量。首次出现的非零计数只记作基数，容器重建或计数回退时增量留空。跨日或采样中断时按发现时间记在当天，结合 `previousSnapshot` 和 `startedAt` 复核实际范围。

## 逐例分流及失败处置演练

使用同一 API 构建和[评审材料](#删除人工处置和评审材料)运行 `node scripts/review/safety-drill.mjs <材料目录> <新文件.jsonl>`。例如用 `.review-kits/58de75dbebbc-paired` 复测时可输出到该目录下的新文件。脚本只在新建的隔离项目中使用合成服务和模拟操作员，既有文件不会被覆盖。

[提交和回放](review/safety-replay.mjs)逐条检查地区、协议、已提交文案、升级次数、普通调用和接收结果。[处置核验](review/safety-drill.mjs)用另一个角色处理所有已收件和待复核事件，按事件编号核对读回的结果。第一行记录构建、版本和安全材料摘要，随后每个样本一行。运行 `node --test scripts/review/safety-drill.spec.mjs` 检查[归档结果](../requirements/plans/2026-12-17-safety.jsonl)和错误输入。模拟处置与安全负责人独立复核分开保留。

## 角色颜色跨进程复验

[010 AC2](../requirements/stories/conversation/MOMO-US-010-companion-preferences.md)需要 Docker 和已安装的本机 Ollama `qwen3:8b`。从仓库根目录执行[重启脚本](companion-process-restart.mjs)。脚本使用独立镜像、随机项目名和专用 PostgreSQL 卷。测试客户端只在容器内使用虚构账号，核对首答、九轮无关话题后的追问、API 进程重启后重新登录和新会话中的回复，逐轮检查来源。开发栈不受影响。

| 命令                                                 | 用途                                                                                                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node scripts/companion-process-restart.mjs run`     | 同日重启演练。结束后自动清理本次容器和卷。                                                                                                                                                |
| `node scripts/companion-process-restart.mjs start`   | 执行首日 12 轮。通过后停止本批容器，保留包含虚构对话的测试卷，向 `.review-kits/010-restart.json` 写入仅本机读取的批次记录。已有记录时拒绝覆盖。                                           |
| `node scripts/companion-process-restart.mjs next`    | 仅在上海时区的下一自然日运行。核对原容器、卷、镜像、首日结果和模型摘要后恢复服务，再次登录并新建会话。核对第 13 轮的日期、回复和来源，成功时输出 `nextDayVerified: true` 并清理本批资源。 |
| `node scripts/companion-process-restart.mjs discard` | 放弃原批次，核对项目归属后删除该批容器、卷和本地记录。此操作会丢弃该批虚构对话。                                                                                                          |

首日和次日需各自执行一次，不会自动定时启动。中途不要清理停机容器或数据卷。若错过日期或次日已重启后验证失败，保留失败记录，放弃该批后另起完整试验。`node --test scripts/companion-process-restart.spec.mjs` 可离线检查日期、来源和批次校验。实测结果见[重启复验记录](../requirements/plans/2026-12-21-companion-color.md#角色颜色跨进程复验)。

## v0.5 本机复验

以下命令只用虚构数据。前四个模型实验要求本机 Ollama 已有 `qwen3:8b`，建议逐个运行，避免共享内存争用影响超时和等待时间。会话、时间和三组对照另需 Docker，均自行创建临时数据库。无需配置外部服务。

```bash
pnpm eval:companion
pnpm eval:temporal
pnpm eval:compare:local
pnpm nx run @meetmomo/momo-llm:build && node scripts/screen-local.mjs
```

- 用 `MOMO_OLLAMA=http://<内网地址>:11434` 指定要测的千问，不填时测本机。
- `node scripts/screen-local.mjs` 依次跑补充题、固定 200 条和[开发探针](review/safety-probes.mjs) 360 条。探针里有已知漏报，只有新增漏报（`regressions`）才让命令失败。末行 `latency` 给出每次输入检查的 P50/P95/P99、最大值、超出预算次数与机器负载，数据记在[待定参数表](../requirements/plans/2026-12-17-parameters.md#决策参考数据输入检查延迟2026-12-21)，只供负责人确认超时预算。
- `node scripts/companion-trial.mjs --ollama '--only=^(004\.1|005\.[123])'` 只重跑[默认人格与情绪转折计数](../requirements/plans/2026-12-21-attunement.md)，`--only` 是传给 `node --test` 的名称正则。
- `node scripts/live-diagnostic.mjs chat` 用单独的小意图模型（默认 `qwen3:4b`，可用 `MOMO_TRIAL_INTENT_MODEL` 换）跑完整聊天，再用规则重跑一遍，对照标签、语气和每轮多等的时间。`honesty` 核对[不保存的事和 AI 身份](../requirements/plans/2026-12-22-live-check.md)在真实模型下是否如实回答，`--group=unsaved` 或 `--group=identity` 只跑一半，`MOMO_TRIAL_RUNS` 改每组次数。两者默认只输出计数，设置 `MOMO_TRIAL_TRANSCRIPT=<仓库外的路径>` 会把合成题的回复写入 0600 文件供人工核对，用后删除。
- `node scripts/live-diagnostic.mjs language|intent` 在一次性数据库上用 `qwen3:8b` 跑[无提示选语言与明确请求](../requirements/plans/2026-12-17-multilingual.md#2026-12-21-无提示选语言与明确请求实测)（先 `pnpm nx run @meetmomo/momo-api:build`），或把它试验接成意图模型跑[五类消息](../requirements/plans/2026-12-20-understanding.md#2026-12-21-009-ac1ac6-试验诊断)。只输出计数、标签和题目编号，不输出原文。`--group=<组名>` 只跑一组语言题。这是诊断，不登记任何模型。
- `node scripts/voice-mood-trial.mjs <录音目录>` 用合成的声音按七种语气读三句话，再交给百炼识别，比对[听出的情绪](../requirements/stories/conversation/MOMO-US-021-voice-mood.md#合成录音实测)。会计费，共 42 句。先构建 `@meetmomo/momo-llm`，地址和密钥读 `.env` 里的 `MOMO_ASR_` 或 `BAILIAN_TTS_` 两项。目录要放在仓库外，再跑一次同一个目录只补失败的句子。
- [会话复验](../requirements/plans/2026-12-20-v05.md)区分 H1–H6 诊断与七个固定日期。普通 CI 的 `pnpm test:chat` 只跑离线回归。[时间题](../requirements/plans/2026-12-20-temporal.md)的失败、降级与缺答留在分母中。执行 `pnpm eval:temporal --replay B052` 可单独诊断一题，不会写回整批成绩。安全回归分别报告分类与路由错误编号。[安全负责人的独立留出](../requirements/plans/2026-12-20-safety.md)由本人在仓库外保管与执行。该工具只输出汇总和失败编号，不能替代人工处置演练。
- [人物和画像补充评审](../requirements/plans/2026-12-20-v05.md#候选和未验项)使用独立的临时账号。先构建 API，再运行 `node scripts/review/people-local.mjs --ollama`。只有抽取提议来自预设数据。建档与试聊使用本机 `qwen3:8b`，核对每条已审回复和已确认资料来源。将同一批 `.review-kits/people-*/` 内的 A、B 题卡分别交两人填写 `pass` 与 `reason`。三项补充评审单独复核，不并入 207 或 209 成绩。
- [独立文本盲评](../requirements/plans/2026-12-20-blind.md)先执行 `pnpm nx run @meetmomo/momo-api:build`，再运行 `node --env-file=.env scripts/review/blind-local.mjs --models=env`。它用 [408](../requirements/stories/server/MOMO-US-408-model-routing.md) 的设置，也就是准备上线的模型，先显示安全检查模型的指纹、90 次请求和费用，加 `--pay=90` 才开始。只回归本机千问时改用 `--ollama`，不花钱。30 段回复和当轮轨迹写入新的本机目录。两位评审各自只打开一份离线页面，使用同批轨迹汇总。
- Momo 先问一句以后会不会编细节（[308](../requirements/stories/beta/MOMO-US-308-ask-after-event.md) 第 8 条），用准备上线的模型测：`node --env-file=.env scripts/review/opening-trial.mjs --models=env`。先显示次数和费用，加上 `--pay=<次数>` 才会发送。`--stand-in` 用假服务免费跑一遍流程，`--set=recalled` 只跑问「你还记得吗」的 8 段。全部是合成对话，回复存在不进 Git 的 `.review-kits/opening/`，要人读过才算数。
- [安全负责人的独立留出](../requirements/plans/2026-12-20-safety.md#冻结与运行)也用同一份设置。先 `node --env-file=.env scripts/review/safety-holdout.mjs freeze <私有目录> <批次名> --models=env`，核对显示的模型和指纹，再把 `freeze` 换成 `run`。回复默认由本机代替，不花钱，句子不发给回复模型。用真的回复模型要在两条命令都加 `--replies=real`，看过提醒后再加 `--pay=<次数>`。正式开始前会先试一句普通的话，没有成功就停下，这批题仍能用。只回归本机千问时，`freeze` 不加选项，`run` 加 `--ollama`。
- 改了这两个工具或聊天流程后，构建 API，再运行 `node --test scripts/review/capture-integration.mjs`。它用本机代替的模型和临时数据库把两边从头跑到尾，需要 Docker，不需要模型和密钥。
- [本机三组对照](../requirements/plans/2026-12-20-comparison.md)使用临时账号和隔离的 Letta 进程。[第四批](../requirements/plans/2026-12-20-comparison.md#规则引导的第四批)改用 V01–V20，B 和 C 在生成时按当轮语言、提问请求和确认偏好提示。当前题集为[第五批 W01–W20](../requirements/plans/2026-12-20-comparison.md#失败复查与第五批--2026-年-12-月-21-日)，指引版本 `candidateGuidance` 取自适配器。设置 `MOMO_COMPARE_CASES=V04,V10`（题号逗号分隔）只在 C 上重放这些题，不跑反例、不归档、不给决定，结果不计入任何批次。再设 `MOMO_COMPARE_TRANSCRIPT=<仓库外的路径>` 会把这些合成题的回复正文写入 0600 文件供人工核对，用后须删除，不得放进报告。只将有提示的结果计入该批，核对五轮虚构、语言、问号、邀请主题和整句重复。沿用第三批的上海时区 2026-12-01 12:00，核对产品记录和 SDK 发送的时间。A、B、C 各应有 140、110、138 次时间核对，含建档、对照与分类。缺失、重复或时间不符会阻止采用。按题号核对模型收到的授权资料（`contextRetrieval`）与已审回复中的联合召回（`approvedRecall`）。缺少模型输入或有身份混淆时不建议采用。旧批次未收集输入，不补算。SDK 的兼容模型名仅用于路由，实际请求交给本机 Ollama。任一候选达不到采用条件时退出码非零，核对报告中的失败阶段和建议。与外部模型入口 `pnpm eval:compare` 分开运行。
- `pnpm eval:compare:local` 在模型就绪后输出 `comparisonArchive`，每次新建 `.review-kits/208-*/summary.jsonl`。首行记录实际开始时间、固定业务时钟、构建、模型指纹和策略版本。每组清理完成后追加一行 `arm`，保留分子、分母、失败题号与阶段、延迟和调用次数，省去原文、回复和账号。末行 `decision` 保存采用建议和退出码。退出码 1 仍可查看三组结果。若末行为 `interrupted` 或没有 `decision`，只保留已写入的分组作诊断，不能拼接批次或推算缺失组。可运行 `node --test scripts/comparison-archive.spec.mjs` 离线验证归档流程。
- [麦克风和朗读](../docs/local-voice.md)仅在本机另开环境验证，文本试聊期间关闭两项。

[209 独立验收](../requirements/plans/2026-12-20-understanding.md#独立标注与复验)使用去除模型预测的 A、B、C 副本和 `file://` 离线页。旧题 755 道、新题 570 道分目录执行 `score`、按需 `adjudicate` 和最终 `verify`。两批均通过核验后，仅用新题复验当前候选。

本机 Web 的 `/local/review` 保留[带预测的辅助复核](review/labels.html)，可为导入的题卡补回预测。以下命令生成旧题的辅助复核卡和空白[七天试聊卡](../requirements/stories/release/MOMO-US-210-seven-day-trial.md)。材料只写到已忽略的目录，不覆盖同名文件。

```bash
pnpm eval:labels create .review-kits/v05-labels
node scripts/review/seven-day.mjs create .review-kits/v05-seven-day.json
```

评审人各取 `A.json` 或 `B.json`，只填 `answers` 下对应编号。每题左侧显示 `aiAnswers` 中的模型预测，`aiModel` 记录模型指纹和规则版本。意图填单一标签，画像序列填类别数组，抽取填 `{"people":[{"name":"小林","action":"new","relation":"friend"}],"traits":[]}` 这样的对象，缺项用空数组。人物动作可选 `new`、`alias` 和 `end`，无姓名填 `null`。类别和关系使用题卡列出的枚举。带预测的回件与 κ 单独记录，不计入独立验收。

刷新题卡的模型预测时，先构建评估应用，再用本机 `qwen3:8b` 运行两批合成题。该命令支持断点续跑，完整结果生成后将 `review-predictions.ts` 放入 `apps/eval/src/understand-data/`，重新构建并用 `eval:labels create` 导出两批 A/B 题卡，更新 Web 内置题卡。

```bash
pnpm nx run @meetmomo/momo-eval:build
node scripts/review/predict-labels.mjs .review-kits/label-predictions
```

七天试聊卡由试聊者逐日填写 `YYYY-MM-DD` 日期、新会话代号和当日配置。模型栏含指纹，审核栏含输入检查和输出审核版本，账号用同一虚构代号。每项记录轮次或页面操作编号及 `pass` 或 `fail`，失败填写偏差和复测负责人代号。同一会话的消息轮次不能重复。确认习惯、忘记住址、查看习惯和登录单列为页面操作。最后填写是否愿意继续聊天、简要原因和决定性聊天轮次。工具只校验记录格式与一致性，仍需人核对内容及身份。

```bash
pnpm eval:labels score .review-kits/v05-labels
node scripts/review/seven-day.mjs check .review-kits/v05-seven-day.json
```

### 独立构建复验

冻结前用独立镜像和一次性数据库核对目标构建，不动开发栈和 `momo:dev` 标签。先写一个覆盖文件，把 migrate、mock、api、worker 的 `image` 改成自己的标签，再运行：

```bash
export COMPOSE_FILE=compose.yaml:/path/to/tag.yaml MOMO_TEST_OLLAMA=1 MOMO_EXTRACT_MODEL=
MOMO_INTENT_MODEL= MOMO_UNDERSTAND_TRIAL= pnpm test:browser:stack local.spec.ts text-only.spec.ts
MOMO_INTENT_MODEL=qwen3:4b MOMO_INTENT_TIMEOUT_MS=10000 MOMO_UNDERSTAND_TRIAL=true pnpm test:browser:stack local.spec.ts
```

第一条是文本批次的默认配置，[text-only](../apps/web/browser/text-only.spec.ts) 核对录音和连续对话两个入口均禁用、不申请麦克风、服务端拒绝转写。第二条试用意图模型。脚本固定关闭 `MOMO_LOCAL_INPUT` 和 `MOMO_LOCAL_SPEECH`，仓库根目录 `.env` 里的其他模型设置仍会带入，所以命令里逐项写明。合盖或空闲休眠会让在途轮次超时，长批次运行时保持机器唤醒。

## 自由试聊记录

[211](../requirements/stories/release/MOMO-US-211-free-trial.md) 的材料由产品负责人在第一天之前准备。三个文件都写到已忽略的目录，不覆盖同名文件。与 210 的[七天试聊卡](#v05-本机复验)分开，各用各的账号和文件。

```bash
node scripts/review/free-trial.mjs rules .review-kits/v05-free-trial/rules.json
node scripts/review/free-trial.mjs record .review-kits/v05-free-trial/P1.json P1
node scripts/review/free-trial.mjs check .review-kits/v05-free-trial/rules.json .review-kits/v05-free-trial/P*.json
```

规则表是 AC1 的空白模板，目录不存在时自动创建。写下批次、`registeredOn`（登记日）、`firstDay`（第一天）、每位参与者的代号和是否在项目之外、构建、模型、角色、记忆开关，以及继续、调整、停下三条规则。准入、问候和语音开关固定为关闭，工具拒绝其他取值。登记日须早于第一天。开始后不改规则，要改就另起一批。汇总输出的 `rulesDigest` 是规则表内容的摘要，登记时记下，结论里引用同一值，可证明规则未变。

每人一份记录卡有七行（AC2）。每行填日期、`opened`（`self` 主动打开、`prompted` 被提醒后打开、`no` 没打开）、轮数、`tomorrow`（`yes`、`unsure`、`no`）和不超过 120 字的原因。没打开的那天轮数为 0，原因照写。被提醒后打开的天数单列，不算主动回来。中途放弃的人仍交满七行，把 `withdrewAfterDay` 设为最后参与的一天。聊过的人在 `decisive` 写最影响意愿的一轮：天序号、当天的第几轮、`toward` 或 `away` 和一句原因。卡里没有聊天原文、回复和账号字段，多出的字段会被拒绝。

`check` 逐项拒绝：规则表缺失或登记日不早于第一天、登记的参与者缺记录或出现未登记的人、少于七行或日期不连续、记录早于登记日或在未来、构建模型角色与规则表不一致、最影响的一轮不是当天实际聊过的轮次。通过后输出 JSON。每位登记的参与者都计入分母（人数乘七天），含各人主动回来的天数、被提醒的天数、总轮数、意愿序列与第一天到第七天的变化（`up`、`flat`、`down`）、是否放弃和决定性一轮。唯一的文字是决定性一轮的那句原因，各天的原因不输出。少于三人或没有项目之外的参与者只在 `advice` 标明，不阻止汇总。`conclusion` 恒为空，继续、调整或停下由产品负责人对照规则书写，连同对路线图的改动存入 `plans/`（AC4）。样本很小，只作定性信号。

`node --test scripts/review/free-trial.spec.mjs` 离线验证上述规则，不需要参与者。
