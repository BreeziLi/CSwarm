![CSwarm — Multi-agent teams for Codex](docs/assets/cswarm.svg)

[简体中文](README.zh-CN.md) · [Get started](#get-started) · [Research planner](#research-planner) · [Security](SECURITY.md)

[![CI](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml/badge.svg)](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache%202.0-167d71)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522.13-334155)](https://nodejs.org/)

**Build software with a team in Codex.** Split a feature across design, implementation, testing and documentation. When a requirement changes, see who is still working from the old version.

```text
$cswarm Make CSwarm's team panel open automatically on the right.
Have @spec define the behavior, @dev build it, @audit test it independently
and @docs update the README.
```

Halfway through, add one requirement in the same chat. “If I close the panel, keep it closed when I resume work.” The developer updates the code and the tests pass. Ready to ship?

![CSwarm building its own side panel, from a changed requirement to a code revision and an outdated README](docs/assets/cswarm-demo.gif)

**One detail is still wrong.** The README delivered at #5 tells users to say “continue” to reopen the panel. In **复盘** (review), the **上游有变** badge flags that draft. Click **#10 检查上游** to see the revised behavior, then ask `@docs` to change the instruction to “reopen the panel.” The recording uses [synthetic project events](examples/review.json) and the Chinese Studio UI. [View a still](docs/assets/cswarm-review.png).

## Get started

Use Git, Node.js 22.13+ and pnpm 11. For live teams, use a Codex session with skills and subagents enabled.

```sh
git clone https://github.com/lmz-666-lmz/CSwarm.git
cd CSwarm
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
```

**Try it offline first.** Open `dist/demo.html` in a browser. Choose **复盘** (review), click **#5** and return to **复盘** to see what was known then. Click **回到最新** to jump forward. The demo needs no account or model calls.

**Install in Codex** from this checkout, then start a new conversation and type `$cswarm` followed by your goal.

```sh
node scripts/install-skill.mjs
node scripts/install-skill.mjs --check
```

**The right panel.** On supported Codex desktop builds, the coordinator requests the handoff graph once when a new team starts. Close it and it stays closed when work resumes. Say “reopen the panel” to bring it back. On Windows, if the app is hidden or minimized, the first request waits up to 60 seconds before entering the Codex queue. The team continues working in the meantime.

The installer uses `$CODEX_HOME/skills/cswarm` or `~/.codex/skills/cswarm`. It leaves your login and configuration alone. After rebuilding, inspect differences with `--check`. Run `node scripts/install-skill.mjs --update` to back up the old skill under `cswarm-backups` in the same Codex home and install the build. Unexpected files or links stop the update.

## What you can delegate

| Goal | How the team works |
| --- | --- |
| Ship a feature | Give one worker the implementation, another the tests and a reviewer the acceptance criteria. Keep write scopes separate. |
| Make a short film | Assign shots, sound and editing. Ask the reviewer to check cuts against the running time. |
| Check a paper | Change the stage from reproduction to analysis or submission. Compare the roles and evidence each stage needs. |
| Learn a topic | Have two members solve a problem independently, then ask a tutor to explain where the methods diverge. |

**Model policy.** Use **模型策略** to choose balanced, economy, quality or inherited settings. Set model and reasoning effort separately for critical decisions, regular work and routine tasks, or override an individual member. Changes affect future launches. The current coordinator stays on its model. Availability and parallelism depend on the host. More workers can increase usage.

**Handoffs.** Solid edges represent directed deliveries. Dashed edges represent planned dependencies. Click an edge or scrub the timeline. The native panel reads progress summaries recorded by the coordinator. Continue sending instructions in Codex.

**Review by version.** Each author's latest `done` is their current delivery. The coordinator or a designated independent reviewer can accept or return a specific version. A return requires a new version. If an explicitly cited source is replaced, the panel flags dependent work, including indirect downstream drafts. It cannot infer dependencies from prose or verify the underlying facts. [Event format](native/cswarm/SKILL.md) · [Graph screenshot](docs/assets/cswarm-handoffs.png)

```sh
node dist/native/cswarm/scripts/team.cjs --report examples/review.json
```

The sample has **5 versions, 1 return and 2 of 3 current deliveries accepted**. The CLI and **导出统计** export sequence numbers, states, counts and elapsed intervals without names or message bodies. Times measure gaps between recorded events. They don't establish model runtime, token savings or cost. Replay uses the team's fixed reviewer roster and only events through the cursor.

## Research planner

Open `dist/research.html` offline. Choose among **8 research stages, 12 evidence conditions and 25 roles**. Pin or exclude roles and compare the plan before and after a change. The planner uses editable rules and can misread ambiguous goals.

```sh
node dist/cli.js research "Reproduce a baseline with missing evaluation data" --stage replication --parallel 2
node dist/cli.js research --catalog
```

In **任务工作台 → 准备任务包**, check the first batch, author submissions, independent reviews and maximum planned workload before committing to a run. Adjust the revision limit to see how the plan changes. Retries are extra. The research CLI can pause and resume from local checkpoints.

## Other ways to work

- Open `dist/swarm.html` to plan a team offline. Edit roles and dependencies, then copy the prompt into Codex.
- Revisit a saved MCP team with `node dist/cli.js board <swarmId>`. When the live session ends, the read-only offline Web board uses the local SQLite history. Private in-memory teams have no saved board.
- Run `node dist/cli.js studio --project "/path/to/project"` or open `CSwarm.cmd` on Windows for standalone Studio. Its profile and teams are separate. Model calls require a signed-in profile. Conversational workers start read-only. Review the scope before authorizing any write.
- [Studio and research guide](docs/workflows.md) · [Optional MCP, isolated worktrees and CLI](docs/mcp.md) · [Architecture](docs/architecture.md)

## Runtime and retention

Treat local service URLs as private credentials. A native board can display a trusted standalone HTML preview in a sandbox. Displayed text can still contain sensitive information. Full exports, research evidence, SQLite checkpoints and Codex history can persist in plain text. Only share approved material with workers and the model provider. [Security policy](SECURITY.md)

## Verify and contribute

`pnpm run test:ci` runs type checking, the build, unit tests and contract tests. CI runs on Linux, macOS and Windows. Local end-to-end tests also require a compatible Codex executable. [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/lmz-666-lmz/CSwarm/issues)

## Credits

CSwarm is an independent community project built on [Anthemy/codex-swarm](https://github.com/Anthemy/codex-swarm). It adds the native skill, visual Studio, model policies, version-aware review and staged research workflows. [Apache-2.0](LICENSE).
