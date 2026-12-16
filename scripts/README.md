# 开发与脚本索引

使用 Node.js 26 和 `package.json` 所指定的 pnpm，从仓库根运行 `pnpm install --frozen-lockfile`。本地和 CI 使用同一套 Nx 目标，首次构建会先编译工作区依赖。运行仓库检查无需业务密钥或外部服务。

## 项目和依赖

| Nx 项目                        | 职责                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `@aiao/ember`                  | [根任务](../project.json)管理脚本测试、格式、工作区和 CI 检查                                   |
| `@aiao/ember-requirements-cli` | [需求 CLI](../apps/requirements-cli/src/main.ts)加载文档，检查本地链接，核对或写入派生视图      |
| `@aiao/ember-requirements`     | [共享库](../packages/requirements/src/index.ts)解析故事与史诗，验证 AC 和前置依赖，渲染两份视图 |

```bash
pnpm nx show projects
pnpm dep-graph
pnpm nx show project @aiao/ember-requirements-cli
pnpm nx test @aiao/ember-requirements
pnpm nx run @aiao/ember-requirements-cli:audit-requirements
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

1. 将可执行项目放入 `apps/<name>`，共享库放入 `packages/<name>`。参考[现有库](../packages/requirements/package.json)和[项目配置](../packages/requirements/project.json)，保持 `package.json` 与 `project.json` 名称相同，使用 `@aiao/ember-` 前缀。仓库内部成员使用 `private: true`。
2. 为普通 TypeScript 项目添加 `src/`、`tests/` 及继承[基础配置](../tsconfig.base.json)的 `tsconfig.json`。声明 `lint`、`typecheck`、`test`、`build` 四个目标即可复用 [nx.json](../nx.json) 默认配置。自定义构建工具时，在对应项目内指定命令、输入与产物目录。
3. 跨项目导入通过包名和 `workspace:*` 依赖声明。Nx 根据依赖图先构建共享库，再编译使用方。默认测试读取编译产物，写在 `tests/**/*.spec.mjs`。读取全仓文件或修改源文件的任务应声明完整输入或关闭缓存。
4. 运行 `pnpm install` 更新锁文件，用 `pnpm nx show projects` 确认发现新成员，再运行 `pnpm test-all`。提交时包含清单、项目配置和锁文件。

[安装前检查](preinstall.mjs)只核对 Node 和 pnpm 环境。[共享路径](workspace.mjs)以仓库根为基准，脚本不会修改本地环境文件或删除依赖目录。
