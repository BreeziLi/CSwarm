# CSwarm Studio and research workflows

[CSwarm](../README.md)

## Optional CSwarm Studio

After building, run `node dist/cli.js studio --project "/path/to/project"`. On Windows, open `CSwarm.cmd` or drag a project folder onto it. Use `--no-open` to print the loopback URL without opening it. Keep this URL private. Stop the service with Ctrl+C.

Start a conversation by typing a goal or `/cswarm` in Studio. One service can keep up to three teams active across projects. Follow up with a member or address `@all`. The board shows deliveries within Studio. Regular Codex conversations run separately. Conversation members work read-only. Once you receive a result, you can separately authorize a project edit. Turn limits do not cap requests or charges.

### Manual planning

Enter any goal, choose an optional preset, and edit roles and dependencies. The seven starting points cover software, video, coursework, research, design, writing and other projects. Open `dist/swarm.html` for standalone planning and copying an execution prompt into an existing Codex session. That session runs separately. The hosted local inventory uses parallel Node workers to inspect filenames and sizes without model calls.

For integrated control, sign in using a dedicated Codex profile (`CSwarm-Login.cmd` on Windows, default `~/.codex-swarm/profile`, or pass `--profile DIR`). Optional model-assisted planning and team execution have separate confirmations. Each batch starts fresh Codex threads, shares a board, and forwards dependency results to later batches. Add read-only members, send guidance, pause after the batch, resume, request scoped rework, stop, and download deliveries. Optional automatic review permits one rework cycle per run.

Use trusted projects only. Model requests consume quota and can include project data. Native tools may read outside the project. Workers default to read-only with at most one explicitly selected workspace writer. A reported delivery needs independent checks for actual edits and validation. The session survives page reloads while the server is alive. Export plaintext results before closing it. Imports restore plans without write privileges, automatic rework or live history.

## Offline research team planner

### Task workspace

Change the revision limit in the package preview to compare submission and review workloads.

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
