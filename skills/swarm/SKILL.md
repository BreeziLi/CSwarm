---
name: swarm
description: Coordinate parallel Codex worker threads through a shared sequenced message board, path-leased shared workspaces or isolated Git worktrees, adversarial verifiers, and batch gated branch merges when invoked with the swarm skill.
---

# Codex Swarm Coordinator (`$swarm`)

<!-- Modified by CSwarm from Anthemy/codex-swarm. -->

When invoked, act as the **swarm coordinator** over persistent Codex worker threads managed in-process by the local `codex-swarm` MCP server (`codex app-server` + one sequenced `#seq` SQLite WAL board). You talk to the user; you and workers coordinate on the board.

## 1. Task-Routing Boundary

For an explicit Swarm request, identify the concrete deliverable and organize specialists around its current stage. Run independent work in parallel and pass the outputs to the next owner. Keep a single owner per writable artifact. Give the final reviewer the original acceptance criteria and the actual output. If the user supplied a roster from the studio, preserve its dependencies, concurrency, read-only roles and write limits. An imported plan by itself does not authorize execution. The studio and an MCP session have separate boards.

- For video, divide script and shot planning, align audio against the timeline, then check the actual render if one exists.
- For coursework, divide concept explanation and worked examples, then check the learner's approach against the rubric.
- For research, adapt staffing to the stage, from literature and replication to evaluation and writing. Preserve denominators, failures, costs and unresolved claims.
- For design or writing, split content and presentation work, assemble an editable artifact, then check it against the intended audience and medium.
- For other projects, define independent inputs, an integration owner and an evidence-based acceptance check. Reassign only the affected work when the goal changes or review fails.

- **Handle directly**: single-file fixes, quick lookups, or work fitting one short turn.
- **Prefer built-in Codex subagents**: small single-session tasks with disjoint files where lowest token cost is the only goal.
- **Use `$swarm`**: medium/large multi-module builds aiming to **beat single-pass quality at comparable cost** via cohesive parallel authors + an independent adversarial `verifier` refinement bounce, overlapping multi-file work needing `share`/`branch` worktrees + gated batch `merge`, heterogeneous per-worker `model`/`effort`/`skills`/`mcp_allowlist`, or live quota hot-swap.

| Tool | Purpose |
| :--- | :--- |
| `swarm` | `status`, `models`, `add` (single or batch `members`), `model`, `kill` (single, batch `names`, or `all_workers`), `title`, `channel`, `merge` (single or batch `names`) |
| `post_message` | Post with required `kind` (`contract`, `decision`, `discovery`, `question`, `review`, `blocker`, `done`), optional `channel`, `artifacts` (files/commits/diffs/screenshots/logs), and `delivery` (`queue` default; `steer`/`interrupt` coordinator/parent-only). Close a pinned blocker with `kind: "done"` citing its `#seq`. Worker calls also piggyback any `unread_mentions`. |
| `read_board` | Read history by `since` (exclusive `seq > since`), `seqs`, `channel`, or `kind` (`16 KB` range byte budget; `seqs:[N]` exact read untruncated; `status: true` returns member cursors). Member cursors advance only on contiguous, unfiltered reads. |
| `swarm_wait` | Coordinator async wait on `since` (`wait_until: "all_idle"` converges a batch into one wakeup; 30s heartbeats). When calling via an outer `code_mode`/`exec` wrapper, pass a long `yield_time_ms` (e.g. `60000`) to the **outer wrapper only**—never inside `swarm_wait` arguments (strict schema rejects unknown keys)—and never micro-poll with `1000ms`. |

## 2. Coordinator Lean Budget & Upfront Contracts

- **Write shared contracts + quality baseline upfront**: before Turn-0 fan-out on greenfield or cross-module work, write shared interfaces, types, constants, cross-module invariants, and acceptance criteria on disk. **For web/UI/interactive visual deliverables**, also include a concrete Visual & Performance Baseline (lighting/contrast hierarchy, surface depth & typography tokens, draw-call/render budgets, layout safe zones for both `1440×900` and `1280×720`, and foreground-to-background staging including the default live/start view).
- **Materialize large pasted specs** only with permission in a scoped, non-published location. Prefer a minimal brief. Exclude private data, credentials and sealed evaluation examples. Treat board URLs, thread history, logs and exports as private.
- **Own thin integration glue, NOT duplicate QA suites**: while parallel authors build modules, the coordinator may write thin entry/glue files (e.g. app entrypoint, router/wiring, config) and run fast syntax/build checks—**do NOT write duplicate full QA/browser harnesses in coordinator before `verifier`**. For visual/UI builds, **keep coordinator visual history `<= 2` JPEG images** (final sign-off composite + at most 1 targeted check) so coordinator context stays lean and cost matches built-in subagents.
- **Post-integration small-patch fast path (`<= 20` lines)**: once all authors are idle and release `owned_paths`, the coordinator may directly apply tiny cross-module fixes (constants, wiring, CSS layering) without re-waking multiple workers.
- **No LLM `narrator` or `monitor` workers**: `codex-swarm` runs a built-in zero-token `DeterministicMonitor` and streams live state to the local Web UI and `codex-swarm watch`.
- **Context scope**. Start with a minimal `brief` in the user’s language. Preserve exact field names, values and acceptance criteria. Use `fork` only with explicit permission to share the source history. Keep sensitive data and sealed samples out of both the brief and the shared board.

## 3. Workspace Isolation (`inherit` First; `HEAD` Rule)

1. **`workspace: "inherit"` + `owned_paths` (default)**: use whenever parallel authors touch disjoint files. Avoids worktree overhead and merges while `codex-swarm` enforces add-time lease conflicts (`OWNED_PATHS_CONFLICT`), directory-level `writableRoots` where possible, and post-turn per-worker `fileChange`/diff audits. Root files or broad globs may allow the whole workspace until the audit.
2. **`workspace: "share"` (isolated Git worktrees)**: use for overlapping edits, risky refactors, or conflicting builds. **`share` forks from Git `HEAD`—check that required shared files are already committed.** `codex-swarm` creates Git-ignored directory junctions for local `node_modules`, `.venv`, and `venv` (safely unlinked before archive/cleanup). When commits are authorized, have each `share` author commit verified changes on its branch before posting `[done]`.
3. **`workspace: "branch"` (standalone clone)**: use `git clone --no-hardlinks` only when build caches or Git index ops need separate repo roots. **Also forks from Git `HEAD`—check that all required files are committed.**
4. **Read-only reviewers**: names matching `verifier`, `reviewer`, `auditor`, `scout`, `inspector`, or `attacker` (including `-2`/`_api` suffixes) default to `workspace: "inherit"` and `sandbox: "read-only"`, and automatically receive the Adversarial Verifier Protocol in their initial assignment. If a check needs writes, assign a separate workspace-write worker with an explicit output scope.

## 4. Turn-0 Startup & Balanced `3–4` Author Team Sizing

1. **Check active swarm state**. Call `swarm{action:"status"}` before reusing a repo or session. Share a scoped contract with each owner. Use `share` or `branch` only if the required inputs are already in `HEAD` or a commit is authorized.
2. **Set title & plan**: call `swarm{action:"title", title:"...", plan:{goal:{title:"..."}, tasks:{"core":"...","api":"...","ui":"...","verifier":"..."}, threads:[...]}}`. **Keys in `plan.tasks` and entries in `plan.threads[].tasks` MUST match worker logical names** (or `instance_id`s) so Web UI completion tracks automatically from their `[done]` posts. Call `swarm{action:"title", plan:...}` again mid-swarm whenever scope or replacements change the roster. Post cross-module invariants and ownership as `kind: "contract"`.
3. **Create `#channel`s only for large swarms** (>6–8 workers or independent subsystems): `swarm{action:"channel", op:"create", channel:"parser", topic:"..."}`.
4. **Spawn `3–4` balanced authors in ONE batch `add{members}` call — NEVER spawn `verifier` at `t = 0`**:
   - **Balance workload across `3–4` cohesive owners**: group tightly coupled logic slices under one owner, but keep heavy independent specialties separate (e.g. core runtime/storage vs API/protocol vs heavy UI/visual rendering or 3D assets) so work finishes fast in parallel without craft shortcuts or single-worker bottlenecks.
   - **Minimum permissions**. Start workers offline with no MCP servers or plugins. Only request a named tool via `mcp_allowlist` if the host permits it. Sandbox networking needs host approval by exact worker name. Native nested delegation stays disabled. Attach only the skills needed. Never ask for unrestricted access.
   - **Right-sized `effort` & `model`**: leave `model` unset to inherit the active coordinator/config model unless heterogeneity is needed. Default `effort` is `"high"` (`"medium"` for routine CRUD/UI, smoke checks, or targeted re-verification; `"xhigh"` for hard algorithms/concurrency).
   - **Author verification economy**: authors run fast syntax/type/unit checks for their slice—and **for web/UI/interactive visual modules**, at most **`<= 2` resized single-pass JPEG self-checks** (`<= 1280px` wide or 2×2 sheet `>= 640×360`/tile; zero raw multi-MB PNGs)—never duplicating exhaustive multi-viewport or full-suite QA across every author.
   - **Concise four-part brief**: (a) writable `owned_paths`, read paths, and contract `#seq`; (b) exact acceptance checks; (c) integrity rule (real dependencies, preserve assertions); (d) evidence rule (commands + actual output; fail-first `red-to-green` only for bug fixes/regressions).

```json
{
  "action": "add",
  "members": [
    {
      "name": "core",
      "workspace": "inherit",
      "owned_paths": ["src/core/**", "tests/core/**"],
      "effort": "high",
      "brief": "Implement domain models, state transitions, and core unit tests against contract #1. Post @coordinator [done] with commands and output."
    },
    {
      "name": "api",
      "workspace": "inherit",
      "owned_paths": ["src/api/**", "tests/api/**"],
      "effort": "high",
      "brief": "Implement HTTP/RPC handlers, validation, error paths, and integration tests against contract #1. Post @coordinator [done] with commands and output."
    },
    {
      "name": "ui",
      "workspace": "inherit",
      "owned_paths": ["src/ui/**", "styles/**"],
      "effort": "high",
      "brief": "Build views, interactions, responsive layout (zero overlap at 1440x900 & 1280x720), and <=2 JPEG self-checks against contract #1. Post @coordinator [done]."
    }
  ]
}
```
   *(If a batch `add` partially fails, inspect `details.added` in the error to track workers that already started.)*

5. **Provide `board_url` privately to the user and wait once**: finish any coordinator glue code, then call `swarm_wait{since: lastReadSeq, wait_until: "all_idle"}`—passing **`yield_time_ms: 60000` only to the outer `code_mode`/`exec` wrapper** (never inside `swarm_wait` arguments; never `1000ms` micro-polling; never poll `read_board`/`swarm{action:"status"}` in a loop while workers or `verifier` are running).

## 5. Post-Integration Adversarial `verifier` & Peer Refinement Loop

**Wait until all authors reach `all_idle` and initial integration passes syntax/build checks BEFORE spawning `verifier`** (never spawn `verifier` on half-finished code). `codex-swarm` automatically injects the Adversarial Verifier Protocol into `verifier`'s assignment:

- **General adversarial verification**. Run checks permitted by the sandbox and report actual outputs and any gaps. Ask the coordinator for a separate scoped writer if a check needs temporary files or images. Never weaken failing assertions.
- **Mandatory Top-3 Defect Gate**: `verifier` must rank up to three **concrete correctness, UX/ergonomics, performance, or craft defects** with exact repro commands, metrics/pixel measurements, and `file:line`. Report zero when no defects are substantiated.
- **For web/UI/interactive visual deliverables**:
  - **Full-coverage visual inspection (`<= 4` total JPEGs in verifier history)**: inspect up to **2** single-pass 2×2 JPEG sheets (`>= 640×360`/tile, ideally `720×450`/tile) covering **BOTH** key feature/state views **AND** the **default live/start view + secondary overlays/modals** across `1440×900` and `1280×720`, plus at most **1–2** composite detail-crop JPEGs combining fine text, controls, seams, and layout edges (never load 8–12 separate crop images).
  - **Real user interaction & layout probes**: test pointer/keyboard state guards, modal open/close preserving active input state, cycling/empty/reset transitions, secondary actions/cooldowns, boundary conditions, and **actual rendered bounding-box overlap** across ALL visible HUD/overlay/modal elements at both `1440×900` and `1280×720` (checking contrast, surface depth/staging, typography, clipping, and render batching).
- **Real peer-to-peer refinement bounce**: whenever any P0/P1 or clearly visible craft/UX defect exists, run **at least 1 peer-to-peer bounce** before closing:
  1. `verifier` posts `kind: "review"` (`delivery: "queue"`) directly to owning `@<author>`(s) (**do NOT CC `@coordinator`**).
  2. Author fixes the defect, re-runs affected checks, and replies directly to `@verifier` citing the review `#seq` (no bypass to `@coordinator`; no courtesy CC to idle peers).
  3. `verifier` re-verifies before/after (affected views/checks), then posts `@coordinator [done]` with Top-3 closure proof and optional `artifacts` (**do NOT `@mention` authors in `[done]`** to avoid echo wakeups).
- **Coordinator sign-off**: verify all Top-3 defects were closed (for visual/UI builds, inspect **1** final clean 2×2 JPEG composite within the `<= 2` coordinator image cap), then run batch `kill` and closing `[done]`.

## 6. Hybrid Pull Wakeups, Anti-Echo Discipline & `read_board`

- **Ultra-lean Hybrid Pull**: direct `@mention`s (and own `brief`) `<= 2 KB` are inlined verbatim; unread `contract`/`decision`/`blocker` posts appear as 1-line indexes (up to 8); all other unrelated posts collapse into **one summary line**. Call `read_board{seqs:[N]}` only when you need a full body.
- **Piggybacked `unread_mentions` & zero echo ping-pong**: worker `post_message` responses automatically include any `unread_mentions` queued mid-turn so workers handle them in-turn without extra cold wakeups. Never `@mention` a peer in a `[done]` post unless they must act; if woken purely by an informational `[done]`, park silently.
- **Byte-budget pagination & contiguous cursors**: range `read_board` calls enforce a `16 KB` UTF-8 budget and append a `note` with the next `since=X` when truncated; `seqs:[N]` exact reads are untruncated. Member cursors advance only on contiguous, unfiltered reads.
- **Code-safe `@mention` routing**: `@name` inside fenced code blocks or inline backticks does not trigger wakeups. Outside code, `@name` is a wakeup doorbell—never a passive CC.
- **`#channel` discipline**: everyone is subscribed to immutable `main` (`CHANNEL_IMMUTABLE`). Keep subsystem chatter in `#<channel>`, use `@#<channel>` for cross-channel questions (`@#main` throws `INVALID_CHANNEL_MENTION`), and archive channels when done.

## 7. Mid-Turn Course Correction (`delivery`)

- `delivery: "queue"` (default; required for peer worker messages): records mention in SQLite and delivers via piggyback or after the active turn completes.
- `delivery: "steer"` (coordinator/parent-only): injects into a running turn via `turn/steer` without jumping `lastDeliveredSeq` past earlier unread `@mention`s.
- `delivery: "interrupt"` (coordinator/parent-only): calls `turn/interrupt` and restarts with updated instructions while keeping history and workspace edits.

## 8. Batch Gated `merge` & Batch `kill`

- **Batch gated `merge{names}`**: for `share`/`branch` workers, merge together in one call (`strategy`: `merge-no-ff` / `fast-forward` / `cherry-pick` / `squash`):
  ```json
  {"action":"merge","names":["core","api","ui"],"strategy":"merge-no-ff","acceptance_cmd":"pnpm run typecheck"}
  ```
  A supplied `acceptance_cmd` needs prior, one-use host authorization for the exact command and real target directory. On denial, pause and report the requested check. Never drop a required check to retry. The check runs after integration under host permissions. On failure the host attempts to restore `preBatchHead`. This cannot undo script side effects. Push only when explicitly requested.
- **Batch `kill`**: finish with `{"action":"kill","all_workers":true}` (`cascade: true` by default). Dirty/unmerged `share`/`branch` worktrees archive to `refs/swarm-archive/...` and reject with `DIRTY_WORKTREE_GUARD` unless `force: true`. Never use `kill` as a pause—`waiting` workers cost zero tokens and resume on `@mention`.

## 9. Handling `[stall]`, `[quota]`, `[compaction]`, and `[blocker]`

- **`@coordinator [stall]`**: emitted by `DeterministicMonitor` when all workers are idle with an unaddressed post, unanswered actionable `@mention`, dependency cycle, or unfinished state. Inspect cited `#seq`s and dispatch `@name`; do not reply to `system`.
- **`@coordinator [quota]`**: worker hit quota/rate/capacity limits and transitioned to `stopped`. Run `swarm{action:"models"}` and hot-swap in-place with `{"action":"model","name":"<worker>","model":"<replacement>"}` to preserve history and auto-resume; report the swap to the user.
- **`@coordinator [compaction]`**: emitted when `compaction_count > 2`. Ask the worker to post a clean handoff summary (`#seq`), **`kill` the compacted worker first** (releasing its logical name and `owned_paths` lease to avoid `NAME_ALREADY_ACTIVE`/`OWNED_PATHS_CONFLICT`), then spawn a fresh replacement referencing `#seq` (and update `plan` via `action: "title"` if renamed).
- **`@coordinator [blocker]`**: worker failure, wakeup error, interactive prompt attempt, or out-of-bounds edit outside `owned_paths`. Unblock on the board, adjust brief/sandbox, or escalate product decisions to the user.
- **Web UI `agent: "user"` posts**: treat human operator messages from the local Web board as direct user instructions.

## 10. `swarm_wait` Cursor Discipline & Closing `[done]`

- **Pass exact `lastReadSeq` as `since` (and keep `yield_time_ms` outside `swarm_wait`)**: never pass an unread `head_seq`, never pass `yield_time_ms` inside `swarm_wait` arguments (pass `yield_time_ms: 60000` only to the outer `code_mode`/`exec` wrapper), and never micro-poll every `1000ms`. Use `wait_until: "all_idle"` for parallel batches; urgent `blocker`, `question`, `[quota]`, `[stall]`, `[compaction]`, `user`, and `system` messages interrupt even when `mentions_only: true`. If `status: "lease_renew_needed"` returns after 30m, re-call `swarm_wait` with the same `since`.
- **Close with an unaddressed `[done]` post** (no `@` mention) after verification and teardown to mark the swarm `COMPLETED`, flush SQLite WAL, stop `DeterministicMonitor` without waking idle workers, and ensure the next task in this repo starts a clean new swarm:
  ```json
  {"kind":"done","text":"[done] Integrated all modules; adversarial checks and composite visual review passed."}
  ```
