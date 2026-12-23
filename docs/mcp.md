# CSwarm · MCP

<!-- Modified by CSwarm from Anthemy/codex-swarm. -->

[CSwarm](../README.md)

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

For module boundaries, schema details, and state transitions, see [docs/architecture.md](./architecture.md).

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
