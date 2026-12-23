# CSwarm · MCP

<!-- Modified by CSwarm from Anthemy/codex-swarm. -->

[CSwarm](../README.zh-CN.md)

## 架构概览

```mermaid
flowchart LR
  User["Codex CLI / Desktop 用户"] --> Coord["主控线程 ($swarm)"]
  Coord -->|"stdio MCP (4 个工具)"| MCP["codex-swarm mcp-server.js"]
  MCP -->|"stdio:// 或 ws:// RPC"| App["codex app-server v2"]
  App -->|"thread/fork (attachToSource)"| Workers["持久化 Worker 线程 (3 个动态工具)"]
  MCP -->|"node:sqlite WAL"| DB[("state-v3.sqlite")]
  MCP -->|"零 Token 确定性扫描"| Mon["DeterministicMonitor"]
  MCP -->|"127.0.0.1 HTTP + SSE"| Web["双语 Web 看板 (EN / 中文)"]
  CLI["codex-swarm CLI"] -->|"离线查询 / 观测 / 导出"| DB
```

- **单进程 Stdio MCP（`dist/mcp-server.js`）**：由 Codex 在会话启动时拉起，并在 `stdin` 结束时自动回收——无后台守护进程、无 IPC 管道或本地密钥文件残留。
- **挂载式持久化 Worker 线程**：通过 `thread/fork(attachToSource: true)` 创建，不污染 Codex 普通会话列表，同时保留完整历史上下文。Worker 内置 3 个动态工具（`swarm`、`post_message`、`read_board`），轮次结束即自动停泊，收到 `@mention` 时自动唤醒。
- **成员权限**。沙箱网络、网页搜索、Codex 原生多代理和外部工具默认关闭。成员仍可用 `swarm` 的 `add` 请求助手。MCP 与插件需要宿主许可和成员请求同时成立。可显式分配 `skills`。
- **关系型 SQLite WAL 存储（`state-v3.sqlite`）**：直接基于 Node.js 22 内置 `node:sqlite`（`DatabaseSync` + WAL 模式）持久化消息、成员、频道与巡检告警，并建立接收者索引以支撑长会话快速查询。
- **自适应工作区隔离**：
  - `workspace: "inherit"` + `owned_paths`：添加成员时检测 glob 租约重叠（`OWNED_PATHS_CONFLICT`），可推导目录时收窄沙箱 `writableRoots`，并在每轮结束后审计 `fileChange` 与工作区 diff。
  - `workspace: "share"`：在 `~/.codex-swarm/worktrees/` 下创建独立 Git worktree，并自动为已被 Git 忽略的 `node_modules`、`.venv`、`venv` 创建目录联接（Windows Junction / POSIX Symlink）。
  - `workspace: "branch"`：使用 `git clone --no-hardlinks` 创建完全独立的 Git 仓库副本。
- **批量原语与对抗式验收**：支持批量 `add{members}`、批量门禁 `merge{names, acceptance_cmd}`（冲突或验收失败时尝试恢复到 `preBatchHead`，无法撤销脚本的外部操作）以及批量 `kill{names | all_workers}`。名为 `verifier`、`reviewer`、`auditor`、`scout`、`inspector`、`attacker` 的成员默认以 `sandbox: "read-only"` 启动，并自动注入对抗式验证协议。
- **零 Token 确定性巡检与原位热切模**：`DeterministicMonitor` 自动监测上下文压缩退化（`compaction_count > 2`）、`[quota]` 限流、未处理消息、未回复 `@mention` 以及等待环（`[stall]`），并支持通过 `thread/settings/update` 原位热切换模型（已停止线程自动回退 `thread/resume`）。

更多模块边界、表结构与状态流转细节请参阅 [docs/architecture.md](./architecture.md)。

---

## 环境要求

- **Node.js**：`>=22.13.0`（使用内置 `node:sqlite` 与 `path.posix.matchesGlob`，唯一运行时依赖为 `zod`）
- **包管理器**：`pnpm`（推荐 `11.x`）
- **Git**：`git` 命令行工具（`share` / `branch` 模式需要 `worktree` 支持）
- **OpenAI Codex**：`codex` CLI（`>=0.171.0`）或支持 `codex app-server` v2 与 `thread/fork.attachToSource` 的 Codex Desktop App

---

## 快速开始

### macOS / Linux（`bash` / `zsh`）

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js install
node dist/cli.js doctor
```

### Windows（`PowerShell`）

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js install
node dist/cli.js doctor
```

如需将 `codex-swarm` 全局加入 `PATH`：

```bash
pnpm link --global
codex-swarm --version
codex-swarm doctor
```

### `codex-swarm install` 的操作说明

从当前修改版源码目录运行上述命令。安装程序默认在 `~/.codex-swarm/profile` 中登记 MCP 和技能，备份将要修改的已有配置。它使用收据识别自己安装的内容，遇到同名配置、技能或修改过的托管文件时停止。卸载只移除能核对归属的部分，保留用户文件。旧的 `--purge-data` 已停用。若显式指定 `--codex-home <目录>`，安装、诊断、卸载和清理需使用同一路径。

以下命令只影响新启动的 Codex，已经打开的桌面会话仍使用原配置。在单独的终端窗口运行对应示例。如果使用其他状态目录，请采用安装命令打印的实际路径。新配置可能需要单独登录，避免把登录文件复制进项目。

```powershell
$env:CODEX_HOME = "$HOME/.codex-swarm/profile"
# 需要私密看板时，在启动前取消下一行注释
# $env:CODEX_SWARM_PRIVATE_BOARD = "1"
codex
```

```bash
# 需要私密看板时，在启动前取消下一行注释
# export CODEX_SWARM_PRIVATE_BOARD=1
CODEX_HOME="$HOME/.codex-swarm/profile" codex
```

### 运行和数据边界

- 默认拒绝子代理外部工具和沙箱联网。宿主在启动前指定允许名单，仅给需要检索的成员开网，例如 `$env:CODEX_SWARM_WORKER_NETWORK_ALLOWLIST = "literature"`。权限绑定成员名，重用同名成员前先核对。外部工具自身可能联网。模型服务仍会处理发送给它的内容。
- 合并时传入 `acceptance_cmd` 需要本次服务进程的独立授权。宿主可以为一次受控启动使用 `node dist/cli.js serve --approve-acceptance-cwd "实际绝对目录" --approve-acceptance-command "pnpm run typecheck"`。该命令仅对接入这个标准输入输出进程的客户端有效，不能给已启动的服务补授权。只接受匹配的真实目录和精确命令，首次匹配尝试即消耗许可。未授权时合并前停止。未要求运行验收命令时仍可普通合并。先审阅脚本和待合入的代码，获批命令以宿主权限运行。避免把批准参数写进常驻配置。
- 默认 SQLite 会保留正文、计划和路径，运行时包含本地看板访问凭据。完整看板地址和导出内容请保密。私密看板只通过当前会话给出的 `board_url` 访问，退出后无法恢复。`list`、`board`、`watch`、`export` 和 `clean` 都读取磁盘，运行中也找不到私密蜂群。Codex 自身的对话记录和工作目录仍可能保留，退出前应按需处理。
- `export` 仍以明文保存消息正文。导出收据中的摘要只用于识别文件改动，不能加密或证明来源。`privacy-clear` 先列出将清理的日志或指定导出文件，加 `--confirm` 才删除。它保留无法识别归属的旧日志、无收据或已改动的导出，以及数据库、工作区和配置。
- `clean` 会删除指定蜂群的会话、工作区和数据库记录，请先保存成果。仍存在隔离工作区时默认停止，`--force` 可能丢失未合并工作。

---

## 在上游独立 MCP 配置中使用 `$swarm`

当任务可拆分为多个模块并行开发、需要隔离工作树或需要独立对抗审查时，在加载了上述独立配置的 Codex 会话中显式调用 `$swarm`：

```text
$swarm 先落地共享类型与契约文件，再按 inherit + owned_paths 一次性批量启动 core、api 和 ui 成员（如存在重叠改动则使用 share worktree）；集成完成后启动只读 verifier 进行对抗式评审并汇总验证结果。
```

### MCP 工具概览

| 工具 | 可见角色 | 核心能力与参数 |
| :--- | :--- | :--- |
| `swarm` | 主控 & Worker | `status`、`models`、`add`（单人、`n`、`tasks` 或批量异构 `members` 含 `skills`）、`model`、`kill`（单人、批量 `names` 或 `all_workers`）、`title`（仅主控）、`channel`、`merge`（单人或批量 `names`） |
| `post_message` | 主控 & Worker | 向 `main` 或 `#channel` 发帖，支持 `kind`（`contract`/`decision`/`discovery`/`question`/`review`/`blocker`/`done`）、`delivery`（默认 `queue`；`steer`/`interrupt` 仅限主控或上级）与结构化 `artifacts` |
| `read_board` | 主控 & Worker | 增量拉取（`since`）、精确无截断读取（`seqs`）、按频道/类型筛选、`16 KB` 分页预算与成员游标状态（`status: true`） |
| `swarm_wait` | 仅主控 | 基于 `since` 的事件驱动等待（`wait_until: "mention" \| "all_idle"`），每 30 秒推送进度心跳，遇到紧急阻塞或提问立即唤醒 |

---

## 可观测性：Web 看板与终端 Watch

- **实时与离线 Web 看板（`codex-swarm board`）**：
  - 启动绑定 `127.0.0.1` 的 HTTP+SSE 本地看板，包含 **概览**（目标、工作线与完成统计）、**讨论板**（搜索、频道/类型过滤、产物与截图预览、`@user` 发言框支持 `queue`/`steer`/`interrupt`）、**成员**（实时流式输出与本轮 diff）、**关系图**（蜂巢图与提及图支持时间线回放）。
  - 顶栏内置 **EN / 中文** 一键语言切换按钮（也支持 URL 参数 `?lang=en` / `?lang=zh-CN`，偏好自动保存在 `localStorage`）。
  - 当 MCP 会话已退出时，`codex-swarm board` 会自动直接从 `state-v3.sqlite` 启动**离线只读 Web 看板**。
- **终端观测（`codex-swarm watch`）**：
  - 优先连接实时 SSE 事件流（支持断线重连与增量补齐），离线状态下自动无缝切换为直接轮询 SQLite WAL 日志。

---

## CLI 命令与环境变量

```text
codex-swarm install                      注册 [mcp_servers.swarm] 并同步 $swarm 技能
codex-swarm uninstall                   仅移除托管的设置和技能文件
codex-swarm doctor                       检查 Node、node:sqlite、codex 二进制、config.toml 与技能文件
codex-swarm serve [--private-board]     运行本地 stdio MCP，可选内存看板
codex-swarm list [--all] [--json] [--verbose]   默认摘要，普通列表可选标题和路径
codex-swarm board [swarmId] [--no-open]  打开实时 Web 看板或启动离线只读 Web 看板
codex-swarm watch [swarmId]              在终端实时监听 SSE 或直接追踪 SQLite WAL
codex-swarm export <swarmId>             从 SQLite 导出 board.jsonl 与 members.json
codex-swarm clean <swarmId> [--force]    清理挂载的 Worker 会话、工作区与 SQLite 记录
codex-swarm privacy-clear logs [--confirm]
codex-swarm privacy-clear exports <swarmId> [--confirm]
```

| 环境变量 | 说明 |
| :--- | :--- |
| `CODEX_SWARM_HOME` | 覆盖运行时状态目录（默认为 `~/.codex-swarm`）。 |
| `CODEX_SWARM_CODEX_BIN` | 显式指定原生 `codex` / `codex.exe` 可执行文件路径。 |
| `CODEX_HOME` | 在新终端中指向所选独立配置，安装程序忽略继承的该变量。 |
| `CODEX_SWARM_WORKER_MCP_ALLOWLIST` | 宿主允许的逗号分隔的 MCP 服务和插件名称。成员还需通过 `mcp_allowlist` 明确请求。 |
| `CODEX_SWARM_WORKER_NETWORK_ALLOWLIST` | 允许沙箱访问网络的成员名，逗号分隔，精确匹配，禁止通配。 |
| `CODEX_SWARM_PRIVATE_BOARD` | 设为 `1` 仅在内存保存看板，不写蜂群错误日志。 |

---

## 安全与隐私边界

- **仅限本机回环访问**：Web 看板严格监听 `127.0.0.1`，看板和数据接口校验每会话随机 Bearer Token（`?token=...` / `X-Swarm-Ui-Token`），浏览器写操作校验 `Origin`/`Host`，并强制开启严格 CSP（`script-src 'self'`）。
- **静态产物白名单读取**：`/api/swarms/:swarmId/frame` 先通过 `fs.realpathSync.native` 规范化路径，仅允许读取所属仓库、托管工作区或蜂群目录内的常见图片扩展名。
- **路径租约与未提交保护**：`owned_paths` 尽量按目录收窄写入范围，根目录文件或宽泛通配符可能允许整个工作区写入。轮后审计具体改动。未传 `force: true` 时，`kill` 会将未提交/未合入的 worktree 变更归档至 `refs/swarm-archive/...` 并拦截删除（`DIRTY_WORKTREE_GUARD`）。
