# CSwarm

English | [简体中文](./README.zh-CN.md)

[![CI](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml/badge.svg)](https://github.com/lmz-666-lmz/CSwarm/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.13.0-339933.svg)](https://nodejs.org/)
[![Codex](https://img.shields.io/badge/OpenAI%20Codex-%3E%3D0.171.0-111827.svg)](https://github.com/openai/codex)

CSwarm extends [Anthemy/codex-swarm](https://github.com/Anthemy/codex-swarm) with a native Codex skill, a visual handoff timeline, per-role model selection and research teams that adapt to the stage of a project. This is an independent community project.

![CSwarm Studio](./docs/assets/cswarm-handoffs.png)

Example with synthetic data. A reviewer sends a counting error back to the writer. Solid lines show handoffs and dashed lines show planned dependencies.

## Install from source with Node.js 22.13+ and pnpm 11

```sh
git clone https://github.com/lmz-666-lmz/CSwarm.git
cd CSwarm
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
```

Copy the built `dist/native/cswarm` directory to `~/.codex/skills/cswarm`. Review any existing installation before replacing it. Open a new Codex conversation and type `$cswarm` followed by your goal.

## Use CSwarm directly in Codex

Open your project in Codex and invoke the installed `$cswarm` skill with a goal.

```text
$cswarm Plan a 15-second campus film. Give @story the shots and @sound the audio, then verify the timing.
```

Follow up in the same conversation with “@story keep five seconds for the title and coordinate the cut with @sound”. The coordinator routes instructions to existing members where available and checks the affected work. Concurrency depends on the current Codex session. The skill uses the current account, model allowance and project permissions. No separate profile, MCP setup or browser is required.

Describe software, film, coursework, research, design, writing or another project. Research roles adapt to the stage, from literature search and reproduction through experiments, analysis, writing and submission. You can specify roles, file access and expected output directly.

When the desktop app supports a side panel, the coordinator opens the existing Studio board for the team. It reads local progress summaries supplied by the coordinator. Continue directing the team in the Codex conversation. A trusted standalone HTML preview can also open in an isolated frame without access to saved progress.

### Model policy and handoffs

Choose **模型策略** in the panel. Balanced keeps decisions and reviews on a high-capability model, uses medium effort for regular work and low effort for repetitive tasks. Economy favors a lightweight model for repetitive tasks. Quality raises effort. Inherit sends no extra model parameters. You can also set each tier and override individual workers. Native assignments resolve against the available models for the session. The current coordinator and existing threads keep their settings. Explicitly saving a default stores only the tier policy in `~/.cswarm/routing.json`. Named overrides stay with the team. Standalone Studio has its own settings and accepts model IDs supported by that profile.

The native side panel opens on the handoff graph. Solid lines count directed deliveries. Dashed lines show planned dependencies. Select a member or scrub the timeline to inspect messages. The coordinator provides progress snapshots. The displayed settings describe assignments and do not measure token usage or savings.

## Optional CSwarm Studio

After building, run `node dist/cli.js studio --project "/path/to/project"`. On Windows, open `CSwarm.cmd` or drag a project folder onto it. Use `--no-open` to print the loopback URL without opening it. Keep this URL private. Stop the service with Ctrl+C.

Start a conversation by typing a goal or `/cswarm` in Studio. One service can keep up to three teams active across projects. Follow up with a member or address `@all`. The board shows deliveries within Studio. Regular Codex conversations run separately. Conversation members work read-only. Once you receive a result, you can separately authorize a project edit. Turn limits do not cap requests or charges.

### Manual planning

Enter any goal, choose an optional preset, and edit roles and dependencies. The seven starting points cover software, video, coursework, research, design, writing and other projects. Open `dist/swarm.html` for standalone planning and copying an execution prompt into an existing Codex session. That session runs separately. The hosted local inventory uses parallel Node workers to inspect filenames and sizes without model calls.

For integrated control, sign in using a dedicated Codex profile (`CSwarm-Login.cmd` on Windows, default `~/.codex-swarm/profile`, or pass `--profile DIR`). Optional model-assisted planning and team execution have separate confirmations. Each batch starts fresh Codex threads, shares a board, and forwards dependency results to later batches. Add read-only members, send guidance, pause after the batch, resume, request scoped rework, stop, and download deliveries. Optional automatic review permits one rework cycle per run.

Use trusted projects only. Model requests consume quota and can include project data. Native tools may read outside the project. Workers default to read-only with at most one explicitly selected workspace writer. A reported delivery needs independent checks for actual edits and validation. The session survives page reloads while the server is alive. Export plaintext results before closing it. Imports restore plans without write privileges, automatic rework or live history.

## Offline research team planner

### V1.5 task workspace

Open `dist/research.html` after building and choose **任务工作台**. The browser can replay a synthetic review, package your selected plan and evidence, and display a saved report. Only the CLI can launch workers. To try the local simulation, use a new run directory under an existing private location.

```bash
node dist/cli.js research-run demo --dir "$HOME/cswarm-demo-01" --steps 3
node dist/cli.js research-run status --dir "$HOME/cswarm-demo-01"
node dist/cli.js research-run resume --dir "$HOME/cswarm-demo-01"
node dist/cli.js research-run status --dir "$HOME/cswarm-demo-01" --json > "$HOME/cswarm-demo-01/report.json"
```

The demo deliberately misreports 5/8 as 6/8. The reviewer returns just that task. The coordinator retains the original and includes only accepted versions in the findings. This exercises the workflow with synthetic data and no model calls.

For live Codex, export a task package using **准备任务包**. It holds the planning input under `plan`, a `version`, 1–16 inline evidence items with `id` and `text`, and an optional `maxRevisions` (0–2, default 1). The file must be UTF-8 JSON up to 64 KiB. Require at least one author and one independent reviewer. Use a signed-in isolated profile (default `~/.codex-swarm/profile`, or pass `--profile`) with worker network and MCP allowlists unset.

```bash
node dist/cli.js research-run start --input "$HOME/task.json" --dir "$HOME/cswarm-run-01" --steps 1
```

Check the preview and input before appending `--confirm <code>` to the same command. The code binds the request to the current snapshot and parameters. Live resume requires fresh confirmation. Omit `--steps` to continue until completion or a pause. Failed or interrupted calls can cost extra on retry. A blocked or paused execution exits with code 2. Input or storage errors return 1.

All members and the model provider receive the goal, constraints and **all** supplied evidence. Review and revision prompts include the relevant prior work. Use only materials cleared for this audience. Separate read-only worker threads, private boards and restricted tools cannot guarantee isolation of native Codex history or built-in capabilities. SQLite checkpoints store plain text. Keep packages, reports and run directories private. Approval by all reviewers records a workflow decision. Authors should still verify the findings.

### Plan only

After building, open `dist/research.html` directly in a browser. The standalone Chinese interface shares its rules with the CLI. It needs no server, Codex profile, login or model. Choose a stage, add evidence conditions, pin or exclude roles, and compare team changes. Expand each assignment to see its rationale, output and acceptance criteria.

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js research "Safety improved but task completion dropped" --pin cost --parallel 2
node dist/cli.js research --catalog
node dist/cli.js research --input cswarm-research.json --stage analysis --signals missing --json
```

The planner matches Chinese and English phrases to eight stages, twelve conditions and 25 roles. Rules can misinterpret nuanced language. Manual stage selection takes precedence, extra signals supplement detected ones, and role lists override the corresponding text preferences. Waves allow one to eight members. Independent reviewers follow authors. No plan initiates work, verifies data, allocates resources or grants permissions. Resource assumptions reset after edits to the goal or stage in the browser.

Saving a configuration downloads a plain-text JSON file **including the original goal**. Keep it private. Reuse it in the browser or with `--input` (UTF-8 JSON object up to 64 KiB). CLI flags override matching fields. Shell history may record positional goals. Copied plans and CLI output omit the original goal but can reveal research topics.

## Upstream codex-swarm and standalone MCP mode

CSwarm builds on [Anthemy/codex-swarm](https://github.com/Anthemy/codex-swarm). The following commands, benchmarks and `$swarm` skill cover the upstream MCP workflow. For normal Codex conversations use `$cswarm`.

## Highlights

- **Lightweight & Zero-Daemon**: Runs as a single-process stdio MCP server (`dist/mcp-server.js`) tied cleanly to the Codex session lifecycle—only one runtime dependency (`zod`), built-in `node:sqlite` WAL storage, `child_node_max = 1`, `WAL = 0 B` after closeout, zero C++ native addons, and zero upstream `codex-rs` patches.
- **Isolated configuration**. This local variant uses `~/.codex-swarm/profile` by default. Only an explicit `--codex-home` selects another profile.

---

## Web Board Showcase

`codex-swarm` ships a built-in `127.0.0.1` HTTP+SSE Web Board (plus a **read-only offline Web board** directly from SQLite WAL) with one-click **EN / 中文** switching:

![Codex Swarm Web Board — Hive Relationship Graph & Playback](./docs/assets/board-graph-en.png)

<table>
  <tr>
    <td width="50%">
      <img src="./docs/assets/board-overview-en.png" alt="Codex Swarm Web Board — Overview" />
      <p align="center"><sub><b>Overview</b>: Goal progress, workstream completion tracking, and live worker states.</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/assets/board-discussion-en.png" alt="Codex Swarm Web Board — Discussion & Composer" />
      <p align="center"><sub><b>Discussion Board</b>: <code>#seq</code> peer review bounces, diff artifact chips, and live <code>@user</code> steering.</sub></p>
    </td>
  </tr>
</table>

---

## Upstream MCP benchmarks

These results were reported by Anthemy for codex-swarm. CSwarm has no independent cost or quality benchmark yet.

All benchmarks were executed from identical baseline commits, identical task specifications, the same frontier reasoning model (`reasoning_effort: high`), `codex-cli 0.171.0`, and isolated `CODEX_HOME` profiles. Functional gates ran via automated headless Chrome CDP suites, and visual/UX quality was scored independently by two isolated blind judges (`0–10` per view with forced non-tied rankings).

### Suite 1 — Complex 3D Web App (`30+` modules, `9,502`-char spec, 32-image double-blind eval)

| Metric | Single Session | Built-in Subagents | **`codex-swarm` (v0.5.1)** | Delta vs Subagents |
| :--- | :---: | :---: | :---: | :---: |
| **Blind Visual/UX Score (`/80`, mean `/10`)** | `46.6` (`5.83`) | `57.0` (`7.13`) | **`71.5` (`8.94`)** | **`+14.5` (`+25.4%`) · 8/8 #1** |
| **Forced Ranking Points (`/32`)** | `10 / 32` | `19 / 32` | **`32 / 32`** | **Clean sweep** |
| **Parallel Build Time (4 Authors Integrated)** | `42m 07s` (total) | `30m 56s` (total) | **`17m 26s`**\* | **1.77× faster build** |
| **Uncached Input Tokens** | `232.7k` | `1,108.1k` | **`627.3k`** | **`-43.4%`** |
| **Prompt Cache Hit Rate** | `94.1%` | `92.9%` | **`95.8%`** | **`+2.9 pp`** |
| **Coordinator / Main-Thread Cost** | `$2.82` | `$3.75` | **`$1.79`** | **`-52.3%`** |
| **Reference Total API Cost** | `$2.82` | `$8.63` | **`$8.00`** | **Cost parity** |
| **Generated 3D DrawCalls (Scene A)** | `185` | `242` | **`159`** | **`-34.3%`** |
| **Automated Functional Gates / Echo Wakeups** | `16/16` / — | `16/16` / — | **`16/16` / `0`** | **Zero echo ping-pong** |

> \* **Timing note**: `17m 26s` measures the 4-author parallel integration phase (`30` modules passing `npm run check`) before the independent adversarial `verifier` pass; in the preceding full end-to-end benchmark (`v0.4.1`), `codex-swarm` completed in `25m 22s` (`-18.0%` vs subagents `30m 56s`, `-39.8%` vs single session `42m 07s`).

### Suite 2 — 2D Strategy Web Game (Concurrent 3-arm run, 24-image double-blind eval)

| Metric | Single Session | Built-in Subagents | **`codex-swarm` (v0.5.1)** | Delta vs Subagents |
| :--- | :---: | :---: | :---: | :---: |
| **Blind Visual/UX Score (`/80`, mean `/10`)** | `64.2` (`8.03`) | `67.6` (`8.45`) | **`71.4` (`8.93`)** | **`+3.8` (`+0.48/10`)** |
| **Forced Ranking Wins (`8` views, `/24` pts)** | `0 / 8` (`11/24`) | `2 / 8` (`16/24`) | **`6 / 8` (`21/24`)** | **4/4 sweep on modals & 720p** |
| **Parallel Author Build / Total E2E** | `36m 31s` | `19m 26s` | **`15m 40s`** build (`44m 52s` w/ 2 QA bounces) | **Fast build + deep QA** |
| **Cumulative Image Retransmission (Decoded)** | `95.94 MB` | `105.38 MB` | **`33.98 MB`** | **`-67.8%`** |
| **Automated Gameplay/Stress Gates** | `16/16` | `16/16` | **`16/16`** | **Strict + fair pass** |
| **Process Exit & Runtime Footprint** | Hung to 45m cap | Hung to 45m cap | **`exit=0`, `1` Node proc, `WAL=0 B`** | **Clean teardown** |

> **Honest Trade-Off**: In Suite 2, the 4 parallel authors finished in `15m 40s` (`$6.25`), while 2 real peer-to-peer `verifier -> @interface` defect-fix bounces (catching 3 DOM geometry defects and a `101px` bitmap icon occlusion) added `~28m` and `$6.77` (`$13.01` total vs `$5.60` for built-in subagents). Use `$swarm` when quality, multi-module parallelism, and adversarial verification matter; use built-in subagents or a single session when lowest cost or latency on a small task is the only goal.

---

## Why `codex-swarm`?

| Dimension | Single Codex Session | Built-in Subagents | `codex-swarm` |
| :--- | :--- | :--- | :--- |
| **Execution Topology** | Serial single thread | Hub-and-spoke tree | Peer-to-peer shared `#seq` board + `#channel`s |
| **Worker Persistence** | — | Ephemeral per call | Attached threads (`thread/fork`) that park at zero tokens and resume on `@mention` |
| **Workspace Safety** | Direct edits | Shared directory | `inherit` + `owned_paths` leases & post-turn audits, `share` Git worktrees, `branch` clones |
| **Peer Review Loop** | Self-check only | Coordinator relays | Read-only adversarial `verifier` bounces directly to owning `@author`s |
| **Mid-Turn Steering & Recovery** | Restart turn | Cancel & respawn | `delivery: "steer" \| "interrupt"`, in-place `model` hot-swap, `DeterministicMonitor` |
| **Observability** | Single transcript | Parent summary | Local `127.0.0.1` Web board (live + **read-only offline Web board**) & `codex-swarm watch` |

---

## Architecture

```mermaid
flowchart LR
  User["User in Codex CLI / Desktop"] --> Coord["Coordinator Thread ($swarm)"]
  Coord -->|"stdio MCP (4 tools)"| MCP["codex-swarm mcp-server.js"]
  MCP -->|"stdio:// or ws:// RPC"| App["codex app-server v2"]
  App -->|"thread/fork (attachToSource)"| Workers["Persistent Worker Threads (3 dynamic tools)"]
  MCP -->|"node:sqlite WAL"| DB[("state-v3.sqlite")]
  MCP -->|"Zero-token scan"| Mon["DeterministicMonitor"]
  MCP -->|"127.0.0.1 HTTP + SSE"| Web["Bilingual Web Board (EN / 中文)"]
  CLI["codex-swarm CLI"] -->|"Offline read / watch / export"| DB
```

- **Single-Process Stdio MCP (`dist/mcp-server.js`)**: Spawned by Codex on session start and torn down cleanly on `stdin` EOF—no background daemon, no IPC socket files, and no secret files on disk.
- **Attached Persistent Worker Chats**: Workers are created via `thread/fork(attachToSource: true)` so they stay out of the main Codex chat list while preserving full turn history. Workers expose three dynamic tools (`swarm`, `post_message`, `read_board`), park after each turn, and wake on `@mention`.
- **Worker permissions**. Sandbox networking, web search, nested native delegation and external tools are off by default. MCP servers and plugins need both host permission and a member request. Workers can still request helpers through the dynamic `swarm` tool. Skills can be attached explicitly.
- **Direct Relational SQLite WAL (`state-v3.sqlite`)**: Uses Node.js 22 built-in `node:sqlite` (`DatabaseSync` in WAL mode) with indexed recipient tables for fast `@mention` and unread lookups across long sessions.
- **Adaptive Workspace Isolation**:
  - `workspace: "inherit"` + `owned_paths`: Validates disjoint globs at `add` time (`OWNED_PATHS_CONFLICT`), narrows sandbox `writableRoots` when directories can be inferred, and audits per-turn `fileChange` events and workspace diffs.
  - `workspace: "share"`: Creates isolated Git worktrees under `~/.codex-swarm/worktrees/` with automatic Git-ignored dependency junctions (`node_modules`, `.venv`, `venv`).
  - `workspace: "branch"`: Creates standalone `git clone --no-hardlinks` copies when isolated Git index state is needed.
- **Batch Operations & Adversarial Verification**: Batch `add{members}`, batch `merge{names, acceptance_cmd}` (attempts to restore `preBatchHead` on failure, leaving any external script effects intact), and batch `kill{names | all_workers}`. Reviewer names (`verifier`, `reviewer`, `auditor`, `scout`, `inspector`, `attacker`) default to `sandbox: "read-only"` and receive the Adversarial Verifier Protocol.
- **Zero-Token `DeterministicMonitor` & In-Place Model Hot-Swap**: Tracks `thread/compacted` degradation (`compaction_count > 2`), `[quota]` errors, unaddressed posts, unanswered `@mention`s, and dependency cycles (`[stall]`), and swaps models in-place via `thread/settings/update` (falling back to `thread/resume` when stopped).

For module boundaries, schema details, and state transitions, see [docs/architecture.md](./docs/architecture.md).

---

## Requirements

- **Node.js**: `>=22.13.0` (uses built-in `node:sqlite` `DatabaseSync` and `path.posix.matchesGlob`; `zod` is the only runtime dependency)
- **Package Manager**: `pnpm` (`11.x` recommended)
- **Git**: `git` CLI (`worktree` support required for `share` / `branch` modes)
- **OpenAI Codex**: `codex` CLI (`>=0.171.0`) or Codex Desktop App supporting `codex app-server` v2 and `thread/fork.attachToSource`

---

## Quick Start

### macOS / Linux (`bash` / `zsh`)

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js install
node dist/cli.js doctor
```

### Windows (`PowerShell`)

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node dist/cli.js install
node dist/cli.js doctor
```

Optional global CLI link on `PATH`:

```bash
pnpm link --global
codex-swarm --version
codex-swarm doctor
```

### What `codex-swarm install` Does

Run the commands above from this modified checkout. Installation registers MCP and the skill in `~/.codex-swarm/profile` by default. Existing configuration is backed up before a change. An ownership receipt prevents silent replacement of other registrations or edited managed files. Uninstall removes only verified managed content. Bulk `--purge-data` is disabled. Use the same explicit `--codex-home <dir>` across install, doctor, uninstall and clean if opting into another profile.

Launch a new Codex session from a separate terminal. Use the path printed by install if customized. Existing desktop sessions keep their original profile. A separate sign-in may be needed.

```powershell
$env:CODEX_HOME = "$HOME/.codex-swarm/profile"
# Uncomment for an in-memory board before launching Codex
# $env:CODEX_SWARM_PRIVATE_BOARD = "1"
codex
```

```bash
# Uncomment for an in-memory board before launching Codex
# export CODEX_SWARM_PRIVATE_BOARD=1
CODEX_HOME="$HOME/.codex-swarm/profile" codex
```

### Runtime and retention

- Workers default to no external tools or sandbox network. Before launch a host can set `CODEX_SWARM_WORKER_NETWORK_ALLOWLIST=literature` for a specific worker name. Recheck before reusing that name. Approved tools can have independent network access. Model requests still go to the provider.
- Merges with `acceptance_cmd` require a one-use host approval. For a dedicated stdio process the host can launch `node dist/cli.js serve --approve-acceptance-cwd "/absolute/repo" --approve-acceptance-command "pnpm run typecheck"`. Only the client connected to this stdio process receives the grant. Other running servers remain unchanged. The real directory and command must match exactly. Approval is consumed on the first matching attempt. Denial stops the merge before changes. Ordinary merges with no check remain possible. Review scripts and proposed changes before granting host execution. Keep these options out of persistent launch configurations.
- The default SQLite file holds messages, plans, paths and live board credentials. Keep board URLs and exports private. Access private boards via the current session’s `board_url` until shutdown. The disk-backed `list`, `board`, `watch`, `export` and `clean` commands cannot see them even while running. Codex thread history and workspaces can persist separately. Retire workers and manage workspaces before exit.
- `export` writes message bodies in plain text. Receipt digests detect changes without providing encryption or proof of origin. `privacy-clear` previews the diagnostic log or a named export. Add `--confirm` to delete only those files. Unrecognized legacy logs and changed or unreceipted exports are preserved.
- `clean` deletes worker chats, workspaces and database records for one swarm. Save results first. Remaining isolated workspaces block cleanup unless forced. Forcing cleanup can discard unmerged work.

---

## Using `$swarm` in the separate upstream MCP profile

Invoke `$swarm` explicitly in a session using the registered profile when a task benefits from parallel module owners, worktree isolation, or an adversarial verifier pass:

```text
$swarm Write shared contracts and types first, then add core, api, and ui in one batch using inherit + owned_paths (or share worktrees for overlapping refactors); once integrated, spawn an adversarial verifier for peer review and summarize the verified results.
```

### MCP Tool Surface

| Tool | Role | Key Actions / Arguments |
| :--- | :--- | :--- |
| `swarm` | Coordinator & Workers | `status`, `models`, `add` (single, `n`, `tasks`, or batch `members` with optional `skills`), `model`, `kill` (single, batch `names`, or `all_workers`), `title` (coordinator-only), `channel`, `merge` (single or batch `names`) |
| `post_message` | Coordinator & Workers | Post to `main` or `#channel` with `kind` (`contract`, `decision`, `discovery`, `question`, `review`, `blocker`, `done`), `delivery` (`queue` default; `steer`/`interrupt` coordinator/parent-only), and structured `artifacts` |
| `read_board` | Coordinator & Workers | Incremental history (`since`), exact untruncated reads (`seqs`), `channel` / `kind` filters, `16 KB` pagination budget, and member cursors (`status: true`) |
| `swarm_wait` | Coordinator only | Event-driven wait from `since` (`wait_until: "mention" \| "all_idle"`) with 30s progress heartbeats and urgent interrupts |

---

## Observability: Web Board & Terminal Watch

- **Live & Offline Web Board (`codex-swarm board`)**:
  - Opens a session-local `127.0.0.1` HTTP+SSE dashboard with **Overview** (goal, workstreams, completion tracking), **Board** (search, channel/kind filters, artifact previews, `@user` message composer with `queue`/`steer`/`interrupt`), **Members** (live streaming output & turn diffs), and **Graph** (Hive & Mentions views with timeline playback).
  - Built-in **English / 中文** switcher in the header (`?lang=en` or `?lang=zh-CN` supported; persisted in `localStorage`).
  - When no live MCP session is running, `codex-swarm board` automatically serves a **read-only offline Web board** directly from `state-v3.sqlite`.
- **Terminal Watch (`codex-swarm watch`)**:
  - Streams live SSE updates (with automatic reconnect and gap recovery) or falls back seamlessly to tailing SQLite WAL when offline.

---

## CLI Reference & Environment Overrides

```text
codex-swarm install                      Register [mcp_servers.swarm] and sync $swarm skill
codex-swarm uninstall                   Remove only owned configuration and skill files
codex-swarm doctor                       Verify Node, node:sqlite, codex binary, config.toml, and skill
codex-swarm serve [--private-board]     Local stdio MCP, optionally with the board in memory
codex-swarm list [--all] [--json] [--verbose]   Summary by default, opt into names and paths in text mode
codex-swarm board [swarmId] [--no-open]  Open live Web board or serve read-only offline Web board
codex-swarm watch [swarmId]              Stream live SSE or tail SQLite WAL directly in terminal
codex-swarm export <swarmId>             Export board.jsonl and members.json from SQLite
codex-swarm clean <swarmId> [--force]    Clean attached worker chats, workspaces, and SQLite records
codex-swarm privacy-clear logs [--confirm]
codex-swarm privacy-clear exports <swarmId> [--confirm]
```

| Variable | Description |
| :--- | :--- |
| `CODEX_SWARM_HOME` | Override runtime state directory (defaults to `~/.codex-swarm`). |
| `CODEX_SWARM_CODEX_BIN` | Explicit path to the native `codex` / `codex.exe` binary. |
| `CODEX_HOME` | Set this in a dedicated shell for Codex. The installer ignores an inherited value. |
| `CODEX_SWARM_WORKER_MCP_ALLOWLIST` | Comma-separated host ceiling on MCP servers and plugins. The worker must also request the name via `mcp_allowlist`. |
| `CODEX_SWARM_WORKER_NETWORK_ALLOWLIST` | Exact worker names with sandbox network access, comma-separated. No wildcards. |
| `CODEX_SWARM_PRIVATE_BOARD` | Set to `1` for an in-memory board and no swarm error logs. |

---

## Security & Privacy Boundaries

- **Loopback-Only Web Server**: Binds strictly to `127.0.0.1` with a per-session random bearer token (`?token=...` / `X-Swarm-Ui-Token`), `Origin`/`Host` validation on mutations, and a strict Content Security Policy (`script-src 'self'`).
- **Allowlisted Artifact Serving**: `/api/swarms/:swarmId/frame` canonicalizes paths via `fs.realpathSync.native` and serves image extensions only inside the swarm's repo, worktree, or state directory.
- **Workspace & Dirty-Worktree Guards**: `owned_paths` narrows writable directories where possible and audits post-turn diffs. Root files or broad patterns can leave the whole workspace writable. Non-force `kill` archives uncommitted worktree changes to `refs/swarm-archive/...` and rejects deletion with `DIRTY_WORKTREE_GUARD`.

---

## Development & Verification Suites

```bash
pnpm run typecheck      # Strict TypeScript NodeNext check across src/ and tests/
pnpm run build          # Compile dist/ and copy Web UI static assets
pnpm run test:unit      # Tier 1: unit, state-machine, workspace, installer, UI, and CLI tests
pnpm run test:contract  # Tier 2: single-process stdio MCP, SSE, WAL watch, and path-boundary tests
pnpm run test:ci        # Full CI gate: typecheck + build + test:unit + test:contract
pnpm run sync:protocol  # Check installed codex app-server protocol for drift (requires local Codex)
pnpm run test:e2e       # Tier 3: live codex app-server integration tests (requires local Codex)
```

---

## Contributing & License

- Contributions are welcome—see [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md).
- Licensed under the [Apache License, Version 2.0](./LICENSE).
