# 开发与脚本索引

使用 Node.js 26 和 `package.json` 所指定的 pnpm，从仓库根运行 `pnpm install --frozen-lockfile`。本地和 CI 使用同一套 Nx 目标。运行仓库检查无需构建、业务密钥或外部服务。

## 本地联调

启动 Docker 和支持 `--wait` 的 Compose，执行 `pnpm dev`，浏览器访问 [Vite 开发页](http://127.0.0.1:5173/)。页面应显示 5/5。停止 Vite 用 Ctrl+C，随后 `pnpm dev:down` 停止容器并保留数据库卷。

- `pnpm dev:up` 构建本地镜像，启动 [Compose 服务](../compose.yaml)并等待就绪。修改 API、Worker、模拟服务或数据库代码后重新执行。`pnpm dev:web` 单独启动支持热更新的 Vite。
- `pnpm dev:check` 检查 API 和 Worker 的存活和就绪状态，发出固定合成请求，等待 Worker 确认，随后用相同池连接验证两账号与无身份请求的行级隔离。`pnpm dev:recovery` 会**短暂停止并重启当前 Compose 项目的 PostgreSQL**，核对存活与就绪变化，再运行上述检查。
- API 监听 `127.0.0.1:4870`，Worker 监听 `127.0.0.1:4871`。两者均提供 `/health/live` 和 `/health/ready`。`docker compose ps -a` 中迁移任务应为 `Exited (0)`。启动失败先查 `docker compose logs migrate postgres api worker mock`。
- Vite 通过同源代理访问 `POST /api/probe`。仅接受固定的 `{"fixture":"ping"}`。数据库只保存合成事件的编号、合成账号和时间。Worker 以单条 SQL 加锁并确认事件。[复验记录](../requirements/plans/2026-12-16-dev.md)说明验证范围。

### 数据库迁移

PostgreSQL 和模拟服务仅在 Compose 网络内提供服务。空卷由 [init.sql](../deploy/local/init.sql) 创建迁移、API 和 Worker 三个角色。仓库内的固定密码仅供本地隔离环境使用。无需提供业务密钥。

修改[表定义](../packages/database/src/schema.ts)后运行 `pnpm db:generate --name=变更名`。复核并提交 `packages/database/drizzle` 下的 SQL 和元数据。`pnpm db:migrate` 可单独执行迁移。`pnpm dev:up` 也会先运行迁移任务，成功后再启动 API 和 Worker。

## Cloudflare Pages 测试页

[线上预览](https://dev.aiao-ember-test.pages.dev/cloudflare)和 `pnpm pages:dev` 启动的 [Wrangler 本地预览](http://127.0.0.1:8788/cloudflare)应显示 4/4。页面验证入口 HTML、静态 JSON、单页路由回退和响应头。点击检测行可展开详情。静态构建不含本地服务探测，预览无需数据库或模型密钥。

```bash
pnpm pages:build                                       # 构建到 apps/web/dist
pnpm --dir apps/web exec playwright install chromium   # 首次运行浏览器测试
pnpm pages:test                                        # 独立使用 127.0.0.1:8799
```

`pnpm pages:deploy` 会将新构建发布到 [Wrangler 配置](../apps/web/wrangler.jsonc)指定项目的 `dev` 预览分支，需有对应项目权限。首次使用可在 `apps/web` 下运行 `pnpm exec wrangler login`。不要在静态目录或 `VITE_*` 变量中存放密钥或真实数据。CI 仅在本地模拟 Pages，不执行发布。

## 仓库脚本

仓库维护工具放在 `scripts/`，由[根项目](../project.json) `@aiao/ember` 统一运行。Node.js 直接执行 TypeScript 脚本，`pnpm typecheck` 单独[检查类型](tsconfig.json)。

[需求检查脚本](audit/requirements.ts)读取 Markdown，检查本地链接，核对或更新状态总览和能力矩阵。[文档解析模块](audit/requirements-docs.ts)负责验证故事、史诗、验收标准和前置依赖，并生成这两份视图。

```bash
pnpm nx show projects
pnpm dep-graph
pnpm nx show project @aiao/ember
pnpm nx run @aiao/ember:audit-requirements
```

## 选择检查范围

| 命令                                                       | 用途                                                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm test-all`                                            | CI 与本地全量检查，覆盖下方仓库检查及各项目的 lint、类型检查、测试和构建                 |
| `pnpm test-affected --base=main`                           | 始终检查仓库脚本、工作区、格式、CI 引用和需求，再对变更项目及其下游跑 Nx 任务            |
| `pnpm affected:test`、`pnpm affected:build`                | 只跑受影响项目的对应目标，可追加 `--base=<commit>`                                       |
| `pnpm build`、`pnpm build-packages`                        | 构建所有项目或只构建 `packages/*`                                                        |
| `pnpm lint`、`pnpm typecheck`、`pnpm test`                 | 分别执行 ESLint、TypeScript 严格检查、项目和脚本测试                                     |
| `pnpm test-scripts`                                        | 运行 `scripts/**/*.spec.mjs`，新增脚本测试会自动纳入                                     |
| `pnpm check-format`、`pnpm format`                         | 检查或写入格式。已有技术计划、架构资料和自动生成的文档不交给 Prettier 重排               |
| `pnpm audit:requirements`                                  | 只读检查[需求](../requirements/README.md)，发现错误或过时的生成文件会退出失败            |
| `pnpm audit:requirements:update`                           | 验证源文档后重建状态总览和能力矩阵，保留未变的文件                                       |
| `pnpm check-workspace`                                     | [检查成员](check-workspace.mjs)的命名、项目类型、目标和工作区依赖                        |
| `pnpm audit:action-pins`                                   | [检查 GitHub Actions](audit/workflow-action-pins.mjs) 中第三方 action 的完整提交 SHA     |
| `pnpm check-commit --message="docs(memory): 补充删除场景"` | [手动检查提交标题](commit-lint.mjs)，省略参数时检查最近一次提交。未安装本地 Git 钩子     |
| `pnpm clean`、`pnpm reset`                                 | [清理](clean.mjs)根目录的 dist、coverage 和各成员 dist，或通过 Nx 清理任务缓存与守护进程 |

当本地 `main` 就是当前提交时，增量检查主要覆盖工作区改动。核对上一笔提交可用 `pnpm test-affected --base=HEAD~1`。在浅克隆或缺少比较基线时运行 `pnpm test-all`。

## 添加项目

1. 将独立应用放入 `apps/<name>`，共享库放入 `packages/<name>`。在 `project.json` 中分别设置 `projectType` 为 `application` 或 `library`。保持 `package.json` 与 `project.json` 名称相同，使用 `@aiao/ember-` 前缀。仓库内部成员使用 `private: true`。
2. 为普通 TypeScript 项目添加 `src/`、`tests/` 及继承[基础配置](../tsconfig.base.json)的 `tsconfig.json`。声明 `lint`、`typecheck`、`test`、`build` 四个目标即可复用 [nx.json](../nx.json) 默认配置。自定义构建工具时，在对应项目内指定命令、输入与产物目录。
3. 跨项目导入通过包名和 `workspace:*` 依赖声明。Nx 根据依赖图先构建共享库，再编译使用方。默认用 Vitest 运行 `tests/` 下的单元测试。Node 项目测试读取编译产物。读取全仓文件或修改源文件的任务应声明完整输入或关闭缓存。
4. 运行 `pnpm install` 更新锁文件，用 `pnpm nx show projects` 确认发现新成员，再运行 `pnpm test-all`。提交时包含清单、项目配置和锁文件。

[安装前检查](preinstall.mjs)只核对 Node 和 pnpm 环境。[共享路径](workspace.mjs)以仓库根为基准，脚本不会修改本地环境文件或删除依赖目录。

## 合成聊天与数据恢复

`pnpm dev` 后打开 [本地聊天](http://127.0.0.1:5173/chat)，使用 `synthetic-a` 与口令 `local-a`，或 `synthetic-b` 与 `local-b`。仅使用合成数据。Cloudflare 测试站没有聊天入口。测试全删使用专用测试项目，避免停用本机常用账号。

- `pnpm test:chat` 新建隔离卷验证 API、Worker、预算、隐私与 PostgreSQL。`pnpm test:restore` 在独立项目中用实际快照验证变更登记重放和缺失保护，两条命令都自动移除临时卷。
- `pnpm test:browser` 需要本地 API 和 Worker，自动启动或复用 Vite，使用两个开发账号测试重连、导出与单项遗忘。
- `pnpm queue:status` 查询失败任务与告警。排除原因后执行 `pnpm queue:replay <任务编号>`，再检查清理回执。未知费用要先对账。备份任务需要独立证明，普通重放无法结案。

## 评估与独立渠道

- `pnpm test:eval` 以 10 个 Chromium 会话执行 200 轮普通文本，用全发送轮次统计达标率。`pnpm test:speech` 额外构建可选的本地普通话镜像并测 30 次可播放时间。`pnpm test:capacity` 在独立卷执行双版本交接、数据库故障、积压告警和停用回退。各命令的隔离项目结束后自动清理。
- `pnpm observe:start` 从首个真实时间样本起每小时运行一次，满 168 小时结束采样。`pnpm observe:report` 查看记录，`pnpm observe:stop` 停止独立项目并保留卷。主开发库和 Cloudflare 预览不参与采样。
- 本机调试问候时使用 `EMBER_GREETING=synthetic pnpm dev:up`。单独调试语音时使用 `EMBER_SPEECH=synthetic docker compose --profile speech up -d --build --wait`。再在页面中授权对应渠道。运行 `docker compose --profile speech down`，随后 `pnpm dev:up` 恢复两个渠道默认关闭的环境。切勿向测试服务提交真实用户数据。

## 删除、人工处置和评审材料

- `pnpm test:privacy` 在新建的临时 Compose 项目中运行 Chromium。它会删除临时项目里的两个测试账号所对应的部分或全部数据，验证事务回滚、双窗口、三项清理和日志。开发库不受影响。
- `docker compose --profile speech build api speech` 后分别运行 `node scripts/restore-drill.mjs greeting` 和 `node scripts/restore-drill.mjs speech`。每次只启用对应渠道，结束时移除该次专用快照与数据卷。
- `pnpm test:chat` 另启离线测试进程演练升级失败、超时及收件后的处置。开发环境可用 `docker compose exec -T postgres psql -U ember_migrate -d ember -c 'TABLE safety_ops.open_cases'` 查看脱敏待办。只有离线操作员可以调用 `safety_ops.record_disposition`，参数依次为事件编号、流程版本、复核人编号、处置类型和独立证据编号。允许 `handoff_confirmed`、`reviewed_no_contact` 或 `false_positive`。收到升级请求仍需复核，记录处置不会恢复用户暂停的问候。
- 生成评审材料前执行 `docker compose --profile speech build api speech`，再运行 `node scripts/review/create.mjs`。脚本使用临时卷，在 `.review-kits/<构建编号>/` 输出材料，不覆盖同版本。目录已从 Git、格式化和 Docker 构建中排除。
- 两名评审人分别在浏览器中打开 `A.html` 和 `B.html`，各自独立阅读、试听 30 组并下载评分。离线分发时各自只需对应页面和同目录 30 个 WAV 文件。用 `node scripts/review/scores.mjs <材料目录> <A.json> <B.json>` 校验材料并汇总分歧。评分需另行核对两名人员身份和独立性。
- 安全负责人单独打开 `safety.html`，逐例判断 200 个打乱顺序的合成样本。可先下载草稿，下次导入同一批材料。完成后用 `node scripts/review/safety.mjs <材料目录> <复核结果.json>` 汇总漏报、误拦、分歧和待复核编号。`safety.json` 含预期与实测分类，独立判断前不要分发给评审人。

## 离线准入核验

先运行 `pnpm --dir apps/eval exec tsc -p tsconfig.json`。用独立核对的当前范围生成材料。仓库中的 [本地范围](review/scope.local.json)只用于演练，年龄、地区和邀请方式均为测试值。实际候选范围应由相应负责人另行提供。

```bash
node apps/eval/dist/dossier.js init scripts/review/scope.local.json > dossier.json
node apps/eval/dist/dossier.js payload dossier.json > payload.bin
node apps/eval/dist/dossier.js verify scripts/review/scope.local.json dossier.json /path/to/trusted-public-keys
```

`init` 初始决定为 `hold`，所有证据均标记为 `insufficient`。逐项填写责任人、脱敏凭证位置、结论与复测条件。决定与材料确定后再执行 `payload`。产品、安全、隐私、技术四方分别核对范围与材料，在各自的签署环境对同一份 `payload.bin` 做 Ed25519 签名。将 Base64 签名分别写入 `signatures` 中的 `product`、`safety`、`privacy`、`engineering`。可信公钥目录由独立渠道提供，每个角色一个同名 `.pem` 文件。私钥和真实材料均不进入仓库。

`verify` 返回 0 表示材料满足程序检查，1 表示暂不开放或缺项，2 表示输入错误。任何配置或证据变更后需重新核验。此命令不修改线上开关，不连接外部服务。

`pnpm observe:report` 只读取独立卷，按启动后每 24 小时列出采样数、漏采时段、失败阶段、观察进程重启、事件与完成量变化、重复领取、过期任务采样峰值及每个预算日的费用变化。时间以 UTC 输出。上个观测日末缺失时，次日增量留空。未到的时段不会计为漏采，提前结束、重复时段、记录断档或缺少构建均无法判定完整。
