# Security Policy

<!-- Modified by CSwarm from Anthemy/codex-swarm. -->

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.6.x` | Yes |
| `< 0.6.0` | No |

## Native skill and Studio

Install from a reviewed checkout. The skill runs with the permissions of the current Codex session. The native board reads coordinator-provided summaries. Review markers express recorded decisions and do not grant privileges or prove identity. Local configuration and team files must be controlled by the current user.

Keep loopback URLs private. Use a private, local directory for team files and avoid redirected paths or shared drives. Only preview a trusted self-contained HTML document (up to 32 MiB). Native archives omit private routing settings and unknown fields, but include display text and member details. Inspect exports before sharing. Metrics omit names and text, but counts and timing can still reveal activity.

The skill installer checks the five expected files and refuses to overwrite a different installation by default. Explicit updates keep a backup outside the skills directory. If a process was terminated mid-update, check that no installation is active before removing a leftover `.cswarm-install.lock` directory. Inspect `cswarm-backups` before retrying.

## Separate MCP mode

`codex-swarm` is designed as a local-only developer orchestrator with the following boundaries:

- **Loopback Binding Only**: The HTTP+SSE Web Board binds exclusively to `127.0.0.1` on an ephemeral port and requires a per-session random bearer token (`?token=...` or `X-Swarm-Ui-Token`).
- **Mutation Origin Checks & Strict CSP**: State-changing HTTP endpoints verify `Origin` / `Host` against the local origin and serve static assets with `Content-Security-Policy: default-src 'self'; ...; script-src 'self'`.
- **Canonicalized Artifact Allowlist**: `/api/swarms/:swarmId/frame` resolves paths with `fs.realpathSync.native` and rejects any path outside the active swarm repository, managed worktrees, or swarm state directory, as well as non-image extensions.
- **Sandbox & Lease Enforcement**: Reviewer/verifier roles default to `sandbox: "read-only"`. Workers in `inherit` mode are constrained by `owned_paths` writable roots and audited via per-turn `fileChange` and `git diff` checks.
- **Dirty Worktree Archival**: Non-force `kill` archives uncommitted or unmerged changes to `refs/swarm-archive/...` and rejects destructive deletion unless `force: true` is passed.
- **Host approvals**. A supplied merge acceptance command needs an exact one-use command and directory approval. It runs with host privileges. Review the merged scripts before granting permission.
- **Private data**. The default local SQLite database contains board messages and live access URLs. Private board mode uses memory and skips error logs. Separate Codex history, workspaces and exports can survive. See [runtime and retention](README.md#runtime-and-retention).
- **Worker access**. Worker sandbox networking and external tools are off by default. Tools have their own permissions. Only authorize the minimum needed.

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities in public GitHub issues or pull requests.

Instead, report vulnerabilities privately through **GitHub Security Advisories** (**Security -> Advisories -> Report a vulnerability** on the repository page) with:

1. A clear description of the vulnerability and affected component.
2. Minimal reproduction steps or proof-of-concept.
3. Potential impact (e.g., path traversal, auth bypass, arbitrary command execution, or cross-origin leak).

We aim to acknowledge reports promptly, investigate root causes, and coordinate a patched release before public disclosure.
