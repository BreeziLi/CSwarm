![CSwarm · Codex 多智能体团队](docs/assets/cswarm.svg)

[English](README.md) · [快速开始](#快速开始) · [科研组队](#科研组队) · [安全说明](SECURITY.md)

[![CI](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml/badge.svg)](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache%202.0-167d71)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.13-334155)](https://nodejs.org/)

**在 Codex 对话里组队。谁交付了哪一版，谁做过复核，数据改动后哪些结论需要重查，都能沿着交接记录找到。**

```text
$cswarm 帮我复现论文基线。让 @data 检查样本，@report 重算结果表，
再由独立复核者逐项核对分母。只读分析，不启动云实验。
```

接下来直接在同一段对话里说「@data 检查第 7 条超时样本，通知统计员重算」。支持侧栏的 Codex 桌面端可以在对话旁打开团队关系图。

![CSwarm 工作台演示：更正样本、重算统计表、定位过期讨论稿](docs/assets/cswarm-demo.gif)

**试试找出这份报告的问题。** 一个超时样本让完成率从 **6/8 变成 5/8**。统计表已经改成 62.5%，讨论稿仍写着 75%。打开「复盘」，排在最前面的就是仍需检查的讨论稿。点击「检查上游」可以找到更新后的表格。[合成样例数据](examples/review.json) · [静态截图](docs/assets/cswarm-review.png)

## 快速开始

准备 Git、Node.js 22.13 以上版本和 pnpm 11。实际派工需要支持技能和子代理的 Codex 会话。

```sh
git clone https://github.com/lmz-666-lmz/CSwarm.git
cd CSwarm
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
```

**先离线体验。** 双击打开 `dist/demo.html`，无需登录或调用模型。在「复盘」中点「#5 交付」，再切回「复盘」，查看当时有哪些证据。点「回到最新」对比更正后的状态。

**安装到日常 Codex。** 在仓库根目录运行以下命令，新开对话，用 `$cswarm` 加任务目标即可组队。

```sh
node scripts/install-skill.mjs
node scripts/install-skill.mjs --check
```

默认安装到 `~/.codex/skills/cswarm`。若设置了绝对路径 `CODEX_HOME`，则使用该目录下的 `skills/cswarm`。安装器保留现有登录和配置。更新源码并重新构建后，先用 `--check` 查看差异，再执行 `node scripts/install-skill.mjs --update`。旧版会备份到相同 Codex 主目录的 `cswarm-backups` 下。遇到未知文件或链接会暂停更新。

## 一个团队可以做什么

| 项目 | 分工示例 |
| --- | --- |
| 软件开发 | 实现者与测试者分开写入，独立复核者按验收条件检查结果 |
| 视频制作 | 分镜师规划镜头，声音设计师标记节拍，剪辑师核对转场与总时长 |
| 论文复现 | 按阶段更换角色，逐项检查实验版本、分母、失败样本和缺失对照 |
| 学习与作业 | 两名成员独立解题，让讲解者指出解法分歧和容易遗漏的条件 |

**按任务选模型。** 在「模型策略」里选均衡、精简、质量优先或跟随会话。关键决策、常规执行和重复工作可以分别指定模型与思考强度，也可以单独指定成员。修改对下一批新成员生效，当前主控保持原模型。可用模型与并发数取决于宿主，多人协作可能增加用量。

**沿交接追查。** 实线表示指定接收人的投递，虚线表示计划依赖。点连线查看往来，拖动时间轴回放。原生侧栏展示主控同步的摘要，继续在 Codex 对话中发指令。

**按版本复核。** 每位作者最新的 `done` 是当前交付。主控或指定的独立复核者可以针对某一版通过或退回。被退回的版本需要重新交付。引用的上游版本被替换时，直接和间接依赖都会提示重查。系统只检查明确记录的引用，事实与文件仍需人工或工具核验。[事件格式](native/cswarm/SKILL.md) · [关系图](docs/assets/cswarm-handoffs.png)

```sh
node dist/native/cswarm/scripts/team.cjs --report examples/review.json
```

示例有 **5 版交付，1 次退回，3 份当前交付中 2 份通过**。命令行与「导出统计」使用同一份计算逻辑，只含序号、状态、计数和时间间隔，省略人名和消息正文。记录跨度与复核间隔取自事件时间，无法据此推算模型工时、Token 节省或费用。回放采用固定复核名册，仅统计播放位置之前及当条记录。

## 科研组队

离线打开 `dist/research.html`，从选题查新到投稿返修，共有 **8 个科研阶段、12 类情况、25 种角色**。可固定或排除成员，比较条件变化前后的分工。中英文规则匹配可能误判，可手动指定阶段。

```sh
node dist/cli.js research "复现基线，缺少对照组的评测数据" --stage replication --parallel 2
node dist/cli.js research --catalog
```

进入「任务工作台 → 准备任务包」，先看首批成员、作者提交次数和独立复核次数，再调整返工上限。例如，3 位作者各交付 1 项，1 人逐项复核，最多返工 1 次，合计最多 12 个成员任务。故障重试另计，费用需要单独核对。科研命令行支持本地检查点与续跑。

## 其他入口

- **离线编排**。打开 `dist/swarm.html`，编辑角色和依赖，复制指令到 Codex。
- **回看已保存的 MCP 团队**。运行 `node dist/cli.js board <swarmId>`。实时会话结束后，只读离线看板会从本机 SQLite 加载历史记录。仅保存在内存的私有看板无法回看。
- **独立工作台**。运行 `node dist/cli.js studio --project "D:/work/my-project"`，Windows 也可双击 `CSwarm.cmd`。工作台使用单独的配置和团队，实际派工需要登录。对话成员默认只读，修改项目前需单独授权。
- [工作台与科研操作指南](docs/workflows.zh-CN.md) · [可选 MCP 模式、独立工作树与 CLI](docs/mcp.zh-CN.md) · [架构](docs/architecture.md)

## 数据与权限

本机服务地址包含私有访问凭据，请勿分享。看板可以在沙箱中预览可信的单文件 HTML。展示的消息本身也可能含敏感信息。完整导出、科研证据、SQLite 检查点与 Codex 历史可能以明文留存。只提供允许成员和模型服务读取的材料。[安全说明](SECURITY.md)

## 测试与贡献

`pnpm run test:ci` 执行类型检查、构建、单元和契约测试。GitHub CI 覆盖 Linux、macOS 和 Windows。另跑本机端到端测试需要兼容的 Codex 可执行文件。[贡献指南](CONTRIBUTING.md) · [反馈问题](https://github.com/lmz-666-lmz/CSwarm/issues)

## 致谢与许可

CSwarm 基于 [Anthemy/codex-swarm](https://github.com/Anthemy/codex-swarm) 独立开发，新增原生技能、可视化工作台、模型分级、交付版本复核和分阶段科研工作流。采用 [Apache-2.0](LICENSE) 许可。
