# CSwarm

[English](./README.md) | 简体中文

[![CI](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml/badge.svg)](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.13.0-339933.svg)](https://nodejs.org/)
[![Codex](https://img.shields.io/badge/OpenAI%20Codex-%3E%3D0.171.0-111827.svg)](https://github.com/openai/codex)

CSwarm 在 [Anthemy/codex-swarm](https://github.com/Anthemy/codex-swarm) 基础上增加了 Codex 原生技能、可视化交接、分级模型策略和按阶段组建科研团队的功能。由社区独立维护。

![CSwarm Studio](./docs/assets/cswarm-handoffs.png)

示例数据 · 研究团队发现表格中的计数错误，退回撰写人修订。实线表示交接，虚线表示计划依赖。

## 从源码安装 · Node.js 22.13+ 和 pnpm 11

```sh
git clone https://github.com/lmz-666-lmz/CSwarm.git
cd CSwarm
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
```

将构建出的 `dist/native/cswarm` 目录复制到 `~/.codex/skills/cswarm`。如已安装，请先比较两个目录再决定是否替换。新开 Codex 对话后输入 `$cswarm` 和任务目标。

## 在 Codex 中直接使用 CSwarm

打开要做的项目，在已安装技能的 Codex 对话中输入 `$cswarm` 和目标。

```text
$cswarm 为校园雨夜短片写 15 秒声画脚本。让 @story 管画面，@sound 管声音，最后核对时长。
```

同一对话可以继续说「@story 把片尾延长到 5 秒，和 @sound 一起调整节奏」。主控按代号转达给原成员，按依赖复核改动。实际并发数取决于当前 Codex 提供的子代理能力。原线程不可用时，主控说明情况并交接。

开发、视频、作业、科研、设计、写作和通用项目都可以直接描述。科研会根据查新、复现、实验、统计分析、写作和投稿阶段调整分工。可直接指定角色、只读范围和交付物。原生对话沿用日常登录与项目权限，使用现有模型额度，不需要启动网页或单独安装 MCP。

在支持打开侧栏的 Codex 桌面版中，主控会在实际组队后尝试打开 CSwarm Studio 看板，无需单独登录。它从主控在本机更新的摘要中显示分工、回报和关系图。在当前 Codex 对话里继续指挥。主控可以把已核验的单页 HTML 接到「打开作品」按钮，在隔离预览里试玩。预览进度不写入独立作品的存档。

### 模型策略与交接图

在对话里直接说 `$cswarm 用精简模式整理资料，@reviewer 用高能力模型复核结论`。也可以在侧栏点「模型策略」，为关键决策、常规执行、重复工作选择不同的模型与思考强度，或展开「单独指定成员」。默认使用均衡模式。

| 策略 | 关键决策 | 常规执行 | 重复工作 |
| --- | --- | --- | --- |
| 均衡 | 高能力模型、高强度 | 中强度 | 同模型低强度 |
| 精简 | 高能力模型、高强度 | 低强度 | 轻量模型、低强度 |
| 质量优先 | 高能力模型、极高强度 | 高强度 | 中强度 |
| 跟随会话 | 不传额外参数 | 不传额外参数 | 不传额外参数 |

原生模式根据本轮可用模型目录选择。缺轻量模型时沿用同模型低强度，显式要求的组合不可用时会提示。当前主控对话和已有线程不会被切换。设置在下一批新成员启动前读取。保存为默认只持久化三档设置到 `~/.cswarm/routing.json`，成员例外留在本队。独立工作台使用自己的登录和设置，按账户可用的模型 ID 配置。调低强度、传递必要摘要可以减少开销，实际 token 与计费取决于模型和任务。

原生侧栏默认显示关系图。实线和数字表示有明确接收者的投递，虚线表示计划依赖。选择节点或连线可查找交接，拖动时间轴可回看。看板由主控同步摘要，图中标注的是派工配置，不代表账单数据。继续在 Codex 对话中指挥成员。

## 可选的 CSwarm 工作台

需要看板、消息投递记录或手动编排时，Windows 上双击 `CSwarm.cmd`，也可以把目标项目文件夹拖到它上面。其他平台在构建后运行以下命令。

```powershell
node dist/cli.js studio --project "D:/work/my-project"
```

服务只监听 127.0.0.1 的临时端口。终端里的地址带有本次控制权限，请勿分享。可加 `--no-open` 只打印地址，或加 `--profile <独立目录>` 指定已登录的独立 Codex 配置。关闭服务前先导出需要保留的明文记录，按 Ctrl+C 停止服务。

### CSwarm 对话

在网页直接输入目标或用 `/cswarm` 发起新任务。网页派工使用独立配置，可在网页登录或运行 `CSwarm-Login.cmd`。同一服务最多保留三支在线团队，可切换项目、追问原成员、用 `@all` 通知全队。成员默认只读，收到交付后可单独授权「按此修改项目」。回合上限与请求次数、实际费用有区别。在工作台另开的团队拥有自己的成员、投递和回合记录，和原生对话侧栏中的团队分别管理。

### 手动编排

1. **定目标和团队**。直接改写左侧示例。支持开发、视频、作业、科研、设计、写作和通用项目。可点成员修改任务、交付要求与依赖，或删除和新增角色。组队支持 1 至 10 人，并发上限 1 至 8。选择研究方向时会沿用科研阶段识别。导入旧团队只恢复分工，写入权限和自动返工会重置。
2. **选择执行入口**。没有独立配置时，可打开 `dist/swarm.html` 或本机工作台，点「复制 $cswarm」或「复制完整指令」，将分工粘贴到目标项目的 Codex 会话。该会话负责执行，进度不会回传网页。右上方「本地体检」用两个并行工具线程核对文件名、类型和大小，再由第三个线程汇总。这项固定功能不读文件正文、不用模型，单次至多检查 12000 个条目，跳过目录内的链接、隐藏项和部分敏感名称。
3. **在网页直接派工**。首次使用默认配置时双击 `CSwarm-Login.cmd` 登录独立的 `~/.codex-swarm/profile`。本地匹配不需要模型。「主控拆解」会先确认，再调用一位只读 Codex 结合当前目录拟定方案。也可直接使用本地方案。「启动 CSwarm」会单独确认项目及权限，然后按依赖分批创建独立 Codex 线程。模型调用会消耗额度，没有硬性费用上限。
4. **协作与验收**。同批成员通过 `read_board` 和 `post_message` 共享进度。追加指令在成员下次读板时可见，后续批次自动带上。每项上游结果最多传递 12000 字并标记截断。运行中可增派只读成员、批后暂停、继续或停止。批次默认限时 20 分钟。停止不会撤销已发生的费用或文件变更。点击成员查看成果并手动退回。可选的自动返工每队仅一次，独立评审在首行给出有效的 `[[RETURN:直属上游代号]]` 时只重做该项和下游。
5. **保留成果**。「任务与成果」可下载各成员的文本。导出文件包含目标、分工、交付及最近 300 条动态，按明文保管。服务运行中刷新可重新连接，服务关闭或新建任务后不能恢复执行现场。Codex 可能保留原生历史。

**项目边界**。只在可信项目下运行。默认只读，允许指定一名非评审成员尝试修改当前项目。成员使用本机 Codex 工具，读取范围可能超出工作目录。项目资料、指令和成果可能发往模型服务，请避开凭据与未获授权的数据。工作台禁用成员联网和外部 MCP 授权，原生工具能力仍受本机环境影响。本机策略可能拒绝命令或写入，成员回报与磁盘落地需要分别验收。不要把交付消息当成测试通过、影片已渲染或科研结论可靠的证明。

## 本地科研组队

### V1.5 任务工作台

构建后打开 `dist/research.html`，点击右上角「任务工作台」。浏览器里的「离线演练」用两张合成表逐步演示作者并行交付、逐项复核、退回和重做。网页不会启动 Codex。真实任务从「准备任务包」导出到本机，再在命令行预览和确认。

**先跑一遍零模型演练**。以下 PowerShell 命令在项目根目录使用。运行目录必须是本机已有父目录下的新目录。示例先停在第 3 批，检查进度后续跑。

```powershell
$run = Join-Path $env:LOCALAPPDATA "cswarm-demo-01"
node dist/cli.js research-run demo --dir "$run" --steps 3
node dist/cli.js research-run status --dir "$run"
node dist/cli.js research-run resume --dir "$run"
node dist/cli.js research-run status --dir "$run" --json | Set-Content -Encoding utf8 "$run/report.json"
```

在「查看报告」选择 `report.json`。第 3 批仅安全拦截率通过，候选方法正常任务完成数被故意多计为 6/8。续跑只处理退回项，修正为 5/8 并复核。两份交付通过后，主控汇总只收录通过的版本，分项历史保留首次误报。合成样例不代表模型实验或性能结论。

**使用本机 Codex**。在组队页选好目标和角色，至少保留一名作者、一名独立复核者。到「准备任务包」填写版本、证据编号及脱敏正文。证据编号为 1–48 个英文字母、数字、下划线或连字符，首字符为字母或数字。支持 1–16 条，每条最多 8000 字符，任务包限 64 KiB。每项最多返工 0–2 次。任务包使用 UTF-8 JSON，字段为 `plan`（组队配置）、`version`、`evidence`（每条含 `id` 和 `text`）和可选的 `maxRevisions`。

使用已登录的独立 Codex 配置，默认 `~/.codex-swarm/profile`，也可用 `--profile` 指定。不要使用日常 `~/.codex` 配置。成员网络和 MCP 授权名单须为空。核对下列示例路径后再预览。

```powershell
node dist/cli.js research-run start --input "D:/work/task.json" --dir "D:/work/run-01" --steps 1
```

- 预览不发起模型请求。核对任务包和预览后，在相同命令后追加 `--confirm <本次确认码>` 才执行。带 `--steps 1` 只推进一批，省略则连续推进到结束或暂停。用 `status --dir <目录>` 查询，用 `resume --dir <目录>` 预览续跑并重新确认。确认码用于识别输入和进度变化，不提供身份认证。
- 每位成员使用新线程，收到目标、研究条件、**所有证据**以及本项相关的交付和复核意见。只提供允许全部成员和模型服务读取的材料，避免密钥、封存样本、未授权正文。使用只读沙箱、空工作目录、内存看板并限制成员工具。Codex 仍可能提供内置能力或保留原生历史。模型服务要联网并消耗额度。不会代你运行云实验或提交论文。
- 派工前和回传后分开记录检查点。技术故障会暂停并保留已收到的合规结果，异常中断的在途任务可能需要重复调用。任务数估算不含技术重试，无法保证实际费用。运行目录的 SQLite 保存明文输入、版本和历史。摘要用于检查改动，不能加密或证明来源。请把任务包、运行目录和报告保存在本机私有目录。
- 每位复核者都需对当前交付给出通过意见。未知证据编号、非法分母、缺少回传或同一成员自审均不能通过。达到返工上限的任务保留为未通过。**复核通过只表示交付物经过这套流程**，模型仍可能算错，需要作者核对原始材料。运行遇阻或未通过时执行命令返回 2，输入或存储错误返回 1。

### 离线分工建议

构建后用浏览器直接打开 `dist/research.html`。页面自带规则和界面，不需要启动服务、登录或安装到 Codex。输入研究目标，或先选一个示例。点顶部的阶段可覆盖自动识别，用「补充情况」和「调整角色」添加条件、固定或排除成员。先点「留作对比」再切换条件，可以看到哪些成员加入、退出或留任。展开角色可查看分工理由、交付物和验收要求。

也可以从源码目录使用同一套规则。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js research "安全性提高，但合法任务完成率下降" --pin cost --parallel 2
node dist/cli.js research --catalog
node dist/cli.js research --input cswarm-research.json --stage analysis --signals missing --json
```

页面的「保存配置」会把**目标原文**和选择明文写入下载的 JSON 文件。请保存在本地私有目录。用「导入配置」或 `--input` 复用，限 64 KiB 以内的 UTF-8 JSON 对象。命令行参数覆盖文件同名字段，直接传入目标可能进入终端历史。复制分工和 CLI 计划输出均省略目标原文，仍可能透露研究方向。

- 规划器根据中英文短语推断 8 种研究阶段和 12 类情况，可选 25 个角色。手动阶段优先，补充情况与检测结果合并。无法判断时先留空。角色选项 `pin` 与 `exclude` 分别覆盖文本中的同类偏好。每轮 1–8 人，独立复核排在后续轮次。
- 所有输出均为只读建议。它不查验论文、实验结果或资源状态，不启动成员、模型或云任务。资源选项只是规划假设。短测和正式实验需要选择相应资源，正式实验还须声明短测已通过。缺件等阻塞情况会暂缓安排运行负责人，手动固定也不会跳过。
- 改动目标或阶段后，页面会重置资源假设。文本规则可能误判复杂否定和跨阶段任务，可改写目标或手动指定阶段。关闭页面即丢弃本页状态。

## 上游 codex-swarm 与独立 MCP 模式

CSwarm 基于 [Anthemy/codex-swarm](https://github.com/Anthemy/codex-swarm) 开发。下文保留上游协议、命令、独立配置的 `$swarm` 技能和原有评测，原始数据不代表 CSwarm 原生对话的表现。日常对话请使用 `$cswarm`。

## 核心优势

- **轻量零常驻**：单进程 stdio MCP（`dist/mcp-server.js`）随 Codex 会话拉起与回收，仅包含 `1` 个运行时依赖（`zod`）与内置 `node:sqlite` WAL，运行期 Node 子进程峰值 `1`，退出后 `WAL = 0 B`，无后台守护进程、无 C++ 原生编译依赖、不改上游 `codex-rs`。
- **独立配置**。本地修改版默认使用 `~/.codex-swarm/profile`。只有主动设置 `--codex-home` 才会操作指定的目录。

---

## Web 看板界面预览

`codex-swarm` 内置监听 `127.0.0.1` 的 HTTP+SSE 实时看板（会话结束后自动支持直接读取 SQLite WAL 的**离线只读 Web 看板**），顶栏原生支持 **EN / 中文** 一键切换：

![Codex Swarm Web 看板 — 蜂巢关系图与时间线回放](./docs/assets/board-graph-zh.png)

<table>
  <tr>
    <td width="50%">
      <img src="./docs/assets/board-overview-zh.png" alt="Codex Swarm Web 看板 — 概览视图" />
      <p align="center"><sub><b>概览视图</b>：目标卡片、工作线完成进度与团队成员实时状态。</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/assets/board-discussion-zh.png" alt="Codex Swarm Web 看板 — 讨论板与实时引导" />
      <p align="center"><sub><b>讨论板</b>：<code>#seq</code> 点对点评审回弹、Diff 产物芯片与人工 <code>@user</code> 实时引导输入框。</sub></p>
    </td>
  </tr>
</table>

---

## 上游 MCP 评测

数据由上游 Anthemy 报告。CSwarm 自身的质量与成本尚未独立测量。

两组评测均在统一起始提交、同一份需求规格、统一前沿推理模型（`reasoning_effort: high`）、`codex-cli 0.171.0` 与完全隔离的 `CODEX_HOME` 下执行；功能与压力门禁由无头 Chrome CDP 脚本自动校验，画面与交互质量由两名互不接触消息板的隔离裁判按随机匿名编号独立盲评（`0–10` 分 + 强制无并列排名）。

### 实验 1：复杂 3D Web 应用（`30+` 模块、`9,502` 字规格、32 图双裁判匿名盲评）

| 指标 | 单会话 Codex | 内置 Subagents | **`codex-swarm` (v0.5.1)** | 对比 Subagents 变化 |
| :--- | :---: | :---: | :---: | :---: |
| **双盲视觉与交互总分（`/80` · 均分 `/10`）** | `46.6` (`5.83`) | `57.0` (`7.13`) | **`71.5` (`8.94`)** | **`+14.5`（`+25.4%`）· 8/8 全冠** |
| **盲评强制排名积分（`/32`）** | `10 / 32` | `19 / 32` | **`32 / 32`** | **全部视角第一** |
| **并行开发耗时（4 作者集成完毕）** | `42m 07s`（全程） | `30m 56s`（全程） | **`17m 26s`**\* | **并行构建快 1.77×** |
| **未命中缓存输入 Tokens** | `232.7k` | `1,108.1k` | **`627.3k`** | **`-43.4%`（更省）** |
| **提示词缓存命中率** | `94.1%` | `92.9%` | **`95.8%`** | **`+2.9 pp`** |
| **主控（Coordinator）花费** | `$2.82` | `$3.75` | **`$1.79`** | **`-52.3%`** |
| **参考总花费** | `$2.82` | `$8.63` | **`$8.00`** | **与 Subagents 持平** |
| **生成 3D 场景 DrawCalls（场景 A）** | `185` | `242` | **`159`** | **`-34.3%`** |
| **16 项自动门禁 / 回声唤醒次数** | `16/16` / — | `16/16` / — | **`16/16` / `0`** | **零回声乒乓** |

> \* **耗时说明**：`17m 26s` 为 `4` 名作者完成全部 `30` 个模块并行集成并通过 `npm run check` 的构建耗时（不含后续独立对抗 `verifier` 验收）；上一轮端到端实测（`v0.4.1`）总耗时 `25m 22s`（比 Subagents `30m 56s` 快 **`18.0%`**，比单会话 `42m 07s` 快 **`39.8%`**）。

### 实验 2：2D 策略 Web 游戏（三臂并发实测、24 图双裁判匿名盲评）

| 指标 | 单会话 Codex | 内置 Subagents | **`codex-swarm` (v0.5.1)** | 对比 Subagents 变化 |
| :--- | :---: | :---: | :---: | :---: |
| **双盲视觉与交互总分（`/80` · 均分 `/10`）** | `64.2` (`8.03`) | `67.6` (`8.45`) | **`71.4` (`8.93`)** | **`+3.8`（`+0.48/10`）** |
| **盲评胜场与积分（`8` 视角 · `/24` 分）** | `0 / 8` (`11/24`) | `2 / 8` (`16/24`) | **`6 / 8` (`21/24`)** | **弹窗与 720p 4/4 全胜** |
| **4 作者并行初版 / 含深度验收总耗时** | `36m 31s` | `19m 26s` | **`15m 40s`** 初版（含 2 轮打回 `44m 52s`） | **初版更快 + 深度验收** |
| **累计图像重传体积（解码）** | `95.94 MB` | `105.38 MB` | **`33.98 MB`** | **`-67.8%`** |
| **16 项自动玩法/压力门禁** | `16/16` | `16/16` | **`16/16`** | **严格/公平口径全过** |
| **退出状态与运行态残留** | 驻留至 45m 超时 | 驻留至 45m 超时 | **`exit=0`、`1` Node 进程、`WAL=0 B`** | **干净收尾无泄漏** |

> **客观取舍说明**：实验 2 中，4 名并行作者在 `15m 40s`（`$6.25`）即完成开发，随后只读 `verifier` 连续通过真实几何盒与像素探针向 `@interface` 发起 2 轮点对点打回（查出 3 项 DOM 几何缺陷及 `101px` 图标遮挡），因此总耗时与花费来到 `44m 52s` / `$13.01`（Subagents 为 `$5.60`）。当任务追求更高交付质量、跨模块并行与独立验收时适合启用 `$swarm`；若只是简单任务且唯一目标是极低成本，可优先选用内置 Subagents 或单会话。

---

## 为什么选择 `codex-swarm`？

| 维度 | 单会话 Codex | 内置 Subagents | `codex-swarm` |
| :--- | :--- | :--- | :--- |
| **协作拓扑** | 单线程串行 | 主从星型调用 | 对等共享 `#seq` 消息板 + `#channel` 频道 |
| **Worker 生命周期** | — | 用完即毁 | `thread/fork` 持久化挂载会话，轮次结束零 Token 停泊，`@mention` 唤醒续跑 |
| **工作区安全** | 直接修改 | 共享目录 | `inherit` + `owned_paths` 租约与轮后 diff 审计、`share` Git worktree、`branch` 独立克隆 |
| **代码审查闭环** | 自我检查 | 主控中转 | 只读对抗式 `verifier` 直接向对应 `@author` 发起点对点 `review` 回弹 |
| **中途纠偏与恢复** | 重启轮次 | 取消重建 | `delivery: "steer" \| "interrupt"`、原位热切换 `model`、`DeterministicMonitor` 巡检 |
| **可观测性** | 单一对话流 | 主控摘要 | `127.0.0.1` Web 看板（实时 + **离线只读 Web 看板**）与 `codex-swarm watch` |

---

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

更多模块边界、表结构与状态流转细节请参阅 [docs/architecture.md](./docs/architecture.md)。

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

---

## 开发与验证套件

```bash
pnpm run typecheck      # 严格 TypeScript NodeNext 类型检查（覆盖 src/ 与 tests/）
pnpm run build          # 编译 dist/ 并拷贝 Web UI 静态资源
pnpm run test:unit      # Tier 1：单元、状态机、工作区、安装器、Web UI 与 CLI 测试
pnpm run test:contract  # Tier 2：单进程 stdio MCP、SSE、WAL watch 与路径边界契约测试
pnpm run test:ci        # CI 完整门禁：typecheck + build + test:unit + test:contract
pnpm run sync:protocol  # 校验本地 codex app-server 协议漂移（需本机已安装 Codex）
pnpm run test:e2e       # Tier 3：真实 codex app-server 集成测试（需本机已安装 Codex）
```

---

## 参与贡献与开源协议

- 欢迎提交 Issue 与 Pull Request，请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [CHANGELOG.md](./CHANGELOG.md)。
- 本项目基于 [Apache License, Version 2.0](./LICENSE) 开源。
