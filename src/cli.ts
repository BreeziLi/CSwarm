#!/usr/bin/env node
// Modified by CSwarm from Anthemy/codex-swarm.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PassThrough } from "node:stream";
import { AuthTokenService } from "./engine/auth-tokens.js";
import { checkCleanupWorkspaces } from "./engine/roster-manager.js";
import { WorkspaceManager } from "./engine/workspace-manager.js";
import { CodexInstaller } from "./installer/codex-installer.js";
import { startSwarmMcpServer } from "./mcp-server.js";
import { clearPrivateFiles, writeBoardExport } from "./privacy.js";
import { runResearchCommand } from "./research/command.js";
import { CODEX_SWARM_VERSION, getSwarmPaths, resolveSwarmHome } from "./shared/constants.js";
import type { SwarmRecord, TuiWatchOptions } from "./shared/contracts.js";
import { SwarmStore, toBoardMessageView } from "./store/swarm-store.js";
import { runSqliteTuiWatch, runTuiWatch } from "./ui/tui-watch.js";
import { SwarmWebServer } from "./ui/web-server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "..");

export interface CliDeps {
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  env?: NodeJS.ProcessEnv;
  repoRoot?: string;
  codexHome?: string;
  swarmHome?: string;
  codexBin?: string;
  nodeExecPath?: string;
  fetchImpl?: typeof fetch;
  openBrowser?: (url: string) => Promise<void> | void;
  watchRunner?: (options: TuiWatchOptions) => Promise<void>;
  sqliteWatchRunner?: (options: {
    sqlitePath: string;
    swarmId: string;
    signal?: AbortSignal;
    output?: NodeJS.WritableStream;
  }) => Promise<void>;
  signal?: AbortSignal;
}

interface ParsedCliArgs {
  positionals: string[];
  flags: Set<string>;
  options: Record<string, string>;
}

function parseCliArgs(argv: string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const flags = new Set<string>();
  const options: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        options[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (["codex-home", "swarm-home", "swarm", "approve-acceptance-cwd", "approve-acceptance-command"].includes(key) && next && !next.startsWith("--")) {
          options[key] = next;
          i += 1;
        } else {
          flags.add(key);
        }
      }
    } else if (arg === "-h") {
      flags.add("help");
    } else if (arg === "-v" || arg === "-V") {
      flags.add("version");
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags, options };
}

function writeLine(stream: NodeJS.WritableStream, text: string): void {
  stream.write(`${text}\n`);
}

function printUsage(stdout: NodeJS.WritableStream): void {
  writeLine(
    stdout,
    [
      "Usage: codex-swarm <command> [options]",
      "",
      "Commands:",
      "  studio [--project DIR]  Open the local multi-project Swarm studio. See studio --help",
      "  research <goal>         Plan a research team offline. See research --help",
      "  research-run <action>   Run, review or resume a research task. See research-run --help",
      "  install                 Install into <swarm-home>/profile unless --codex-home <dir> is explicit",
      "  uninstall               Remove only managed configuration and skill files",
      "  doctor                  Verify Node >=22.13, node:sqlite, codex binary, config, and skill",
      "  serve [--private-board] Run stdio MCP with optional in-memory board",
      "    --approve-acceptance-cwd <absolute-dir> --approve-acceptance-command <exact-command>",
      "                          Optional one-use host authorization for this process only",
      "  list [--all] [--json]   List summaries. Add --verbose for titles and paths in text mode",
      "  board [swarmId]         Open live Web board or serve offline read-only board from SQLite",
      "  watch [swarmId]         Stream live SSE board or fall back to direct SQLite WAL tailing",
      "  export <swarmId>        Export private message bodies and a minimal member list",
      "  clean <swarmId> [--force] Remove swarm chats, workspaces, and SQLite records",
      "  privacy-clear logs | exports <swarmId>   Preview exact files; add --confirm to delete"
    ].join("\n")
  );
}

function defaultOpenBrowser(url: string): void {
  if (process.platform === "win32") {
    spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
}

function openReadStore(swarmHome: string): SwarmStore | null {
  const paths = getSwarmPaths(swarmHome);
  if (!fs.existsSync(paths.sqlitePath)) return null;
  return new SwarmStore(paths.sqlitePath, { readOnly: true });
}

async function isLiveBoardReachable(boardUrl: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const parsed = new URL(boardUrl);
    if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || !parsed.port) return false;
    const origin = `${parsed.protocol}//${parsed.host}`;
    const token = parsed.searchParams.get("token") ?? "";
    const res = await fetchImpl(`${origin}/api/swarms?token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(800), redirect: "error"
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  if (argv[0] === "studio") {
    const { runStudio } = await import("./studio/command.js");
    return runStudio(argv.slice(1), {
      stdout, stderr, open: deps.openBrowser ?? defaultOpenBrowser, signal: deps.signal,
      profile: path.join(deps.swarmHome ?? resolveSwarmHome(deps.env ?? process.env), "profile")
    });
  }
  if (argv[0] === "research") return runResearchCommand(argv.slice(1), stdout, stderr);
  if (argv[0] === "research-run") {
    const { runWorkflowCommand } = await import("./research/run/command.js");
    return runWorkflowCommand(argv.slice(1), stdout, stderr, {
      profile: path.join(deps.swarmHome ?? resolveSwarmHome(deps.env ?? process.env), "profile"),
      signal: deps.signal
    });
  }
  const env = deps.env ?? process.env;
  const repoRoot = path.resolve(deps.repoRoot ?? DEFAULT_REPO_ROOT);
  const parsed = parseCliArgs(argv);
  const cmd = parsed.positionals[0];

  if (parsed.flags.has("version")) {
    writeLine(stdout, `codex-swarm ${CODEX_SWARM_VERSION}`);
    return 0;
  }

  if (!cmd || parsed.flags.has("help") || cmd === "help") {
    printUsage(stdout);
    return 0;
  }

  const swarmHome = path.resolve(parsed.options["swarm-home"] ?? deps.swarmHome ?? resolveSwarmHome(env));
  const codexHome = parsed.options["codex-home"] ?? deps.codexHome;
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  const installer = new CodexInstaller({
    codexHome,
    swarmHome,
    repoRoot,
    nodeExecPath: deps.nodeExecPath
  });

  try {
    for (const key of ["codex-home", "swarm-home"]) {
      if (parsed.flags.has(key) || parsed.options[key]?.trim() === "") throw new Error(`Missing --${key} directory.`);
    }
    switch (cmd) {
      case "install": {
        const result = installer.install();
        writeLine(stdout, `Installed codex-swarm (single-process MCP) into ${result.configPath}`);
        if (result.backupPath) writeLine(stdout, `Backup saved to ${result.backupPath}`);
        writeLine(stdout, `Synced $swarm skill to ${result.skillPath}`);
        writeLine(stdout, `Start a separate Codex session with CODEX_HOME set to ${path.dirname(result.configPath)}.`);
        return 0;
      }

      case "uninstall": {
        const result = installer.uninstall({ purgeData: parsed.flags.has("purge-data") });
        writeLine(stdout, `Removed [mcp_servers.swarm] from ${result.configPath}`);
        if (result.removedSkill) writeLine(stdout, "Removed managed $swarm skill files.");
        return 0;
      }

      case "doctor": {
        const report = await installer.doctor({ codexBin: deps.codexBin });
        for (const item of report.checks) {
          writeLine(stdout, `[${item.ok ? "OK" : "FAIL"}] ${item.name}: ${item.detail}`);
        }
        return report.ok ? 0 : 1;
      }

      case "serve": {
        const cwd = parsed.options["approve-acceptance-cwd"];
        const command = parsed.options["approve-acceptance-command"];
        const hasApproval = cwd !== undefined || command !== undefined ||
          parsed.flags.has("approve-acceptance-cwd") || parsed.flags.has("approve-acceptance-command");
        if (hasApproval && (!cwd || !path.isAbsolute(cwd) || !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory() ||
            !command?.trim() || parsed.flags.has("approve-acceptance-cwd") || parsed.flags.has("approve-acceptance-command"))) {
          throw new Error("One-use approval requires --approve-acceptance-cwd <absolute-dir> and --approve-acceptance-command <exact-command>.");
        }
        const handle = await startSwarmMcpServer({
          swarmHome, repoRoot, env: { ...env, CODEX_HOME: installer.codexHome, CODEX_APP_SERVER_URL: "" },
          privateBoard: parsed.flags.has("private-board") || env.CODEX_SWARM_PRIVATE_BOARD === "1",
          acceptanceApproval: cwd && command ? { cwd, command } : undefined
        });
        await new Promise<void>((resolve) => {
          const done = (): void => { void handle.close().finally(resolve); };
          process.once("SIGINT", done);
          process.once("SIGTERM", done);
          process.stdin.once("end", done);
        });
        return 0;
      }

      case "list": {
        const includeAll = parsed.flags.has("all");
        const asJson = parsed.flags.has("json");
        const store = openReadStore(swarmHome);
        const swarms: SwarmRecord[] = store ? (() => { try { return store.listSwarms(includeAll); } finally { store.close(); } })() : [];

        if (asJson) {
          const summaries = swarms.map(({ swarmId, status, headSeq, createdAtMs, updatedAtMs }) =>
            ({ swarmId, status, headSeq, createdAtMs, updatedAtMs }));
          writeLine(stdout, JSON.stringify({ swarms: summaries }, null, 2));
          return 0;
        }
        if (swarms.length === 0) {
          writeLine(stdout, "No swarms found.");
          return 0;
        }
        for (const s of swarms) {
          const detail = parsed.flags.has("verbose") ? `  "${s.title}"  (${s.cwd})` : "";
          writeLine(stdout, `${s.swarmId}  [${s.status}]  #${s.headSeq}${detail}`);
        }
        return 0;
      }

      case "privacy-clear": {
        if ([...parsed.flags].some(key => key !== "confirm") ||
            Object.keys(parsed.options).some(key => !["swarm-home", "codex-home"].includes(key))) {
          throw new Error("Unknown privacy-clear option. Only --confirm authorizes deletion.");
        }
        const confirmed = parsed.flags.has("confirm");
        const files = clearPrivateFiles(swarmHome, parsed.positionals, confirmed);
        for (const file of files) {
          writeLine(stdout, `${confirmed ? "Deleted" : "Would delete"} ${file}`);
        }
        if (!files.length) writeLine(stdout, "No matching files.");
        return 0;
      }

      case "export": {
        const swarmId = parsed.positionals[1];
        if (!swarmId) {
          writeLine(stderr, "Usage: codex-swarm export <swarmId>");
          return 1;
        }
        const paths = getSwarmPaths(swarmHome);
        const store = openReadStore(swarmHome);
        if (!store) {
          writeLine(stderr, `No swarm database found at ${paths.sqlitePath}`);
          return 1;
        }
        try {
          const swarm = store.getSwarm(swarmId);
          if (!swarm) {
            writeLine(stderr, `Swarm "${swarmId}" not found.`);
            return 1;
          }
          const messages = store.listBoardMessages(swarmId);
          const board = messages.map(m => JSON.stringify(toBoardMessageView(m, true))).join("\n");
          const members = store.listMembers(swarmId, { includeKilled: true });
          const outDir = writeBoardExport(swarmHome, swarmId, board ? `${board}\n` : "", members);
          writeLine(stdout, outDir);
          return 0;
        } finally {
          store.close();
        }
      }

      case "board": {
        const paths = getSwarmPaths(swarmHome);
        const store = openReadStore(swarmHome);
        if (!store) {
          writeLine(stderr, "No swarms found.");
          return 1;
        }
        let target: SwarmRecord | null = null;
        try {
          const requestedId = parsed.options.swarm ?? parsed.positionals[1];
          target = requestedId
            ? store.getSwarm(requestedId)
            : (store.listSwarms(false)[0] ?? store.listSwarms(true)[0] ?? null);
        } finally {
          store.close();
        }
        if (!target) {
          writeLine(stderr, "No active swarm found.");
          return 1;
        }
        if (target.boardUrl && (await isLiveBoardReachable(target.boardUrl, fetchImpl))) {
          writeLine(stdout, target.boardUrl);
          if (!parsed.flags.has("no-open")) {
            const opener = deps.openBrowser ?? defaultOpenBrowser;
            await opener(target.boardUrl);
          }
          return 0;
        }

        // Offline read-only Web Board fallback backed directly by SQLite WAL
        const offlineStore = new SwarmStore(paths.sqlitePath, { readOnly: true });
        const auth = new AuthTokenService();
        let offlineBaseUrl = "";
        const web = new SwarmWebServer({
          store: offlineStore,
          readOnly: true,
          swarmHome,
          getBaseUrl: () => offlineBaseUrl,
          auth
        });
        const sockets = new Set<Socket>();
        const server = http.createServer(async (req, res) => {
          try {
            if (await web.handleRequest(req, res)) return;
            if (!res.writableEnded) {
              res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ error: "Not found" }));
            }
          } catch (err) {
            if (!res.writableEnded) {
              res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
              res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Internal error" }));
            }
          }
        });
        server.on("connection", (socket) => {
          sockets.add(socket);
          socket.on("close", () => sockets.delete(socket));
        });

        try {
          await new Promise<void>((resolve, reject) => {
            server.once("error", reject);
            server.listen(0, "127.0.0.1", () => {
              server.removeListener("error", reject);
              resolve();
            });
          });
          const port = (server.address() as AddressInfo).port;
          offlineBaseUrl = `http://127.0.0.1:${port}`;
          const offlineUrl = `${offlineBaseUrl}/board?swarm=${encodeURIComponent(target.swarmId)}&token=${encodeURIComponent(auth.getUiToken())}`;
          writeLine(stdout, offlineUrl);
          writeLine(
            stderr,
            `Serving offline read-only Web board for "${target.swarmId}" (Ctrl+C to stop).`
          );
          if (!parsed.flags.has("no-open")) {
            const opener = deps.openBrowser ?? defaultOpenBrowser;
            await opener(offlineUrl);
          }
          await new Promise<void>((resolve) => {
            if (deps.signal?.aborted) {
              resolve();
              return;
            }
            const onStop = (): void => {
              deps.signal?.removeEventListener("abort", onStop);
              process.removeListener("SIGINT", onStop);
              process.removeListener("SIGTERM", onStop);
              resolve();
            };
            if (deps.signal) {
              deps.signal.addEventListener("abort", onStop, { once: true });
            } else {
              process.once("SIGINT", onStop);
              process.once("SIGTERM", onStop);
            }
          });
          return 0;
        } finally {
          web.close();
          for (const socket of Array.from(sockets)) socket.destroy();
          sockets.clear();
          await new Promise<void>((resolve) => {
            if (!server.listening) {
              resolve();
              return;
            }
            server.close(() => resolve());
          });
          offlineStore.close();
        }
      }

      case "watch": {
        const paths = getSwarmPaths(swarmHome);
        const store = openReadStore(swarmHome);
        if (!store) {
          writeLine(stderr, "No swarms found to watch.");
          return 1;
        }
        let target: SwarmRecord | null = null;
        try {
          const requestedId = parsed.options.swarm ?? parsed.positionals[1];
          target = requestedId ? store.getSwarm(requestedId) : (store.listSwarms(false)[0] ?? null);
        } finally {
          store.close();
        }
        if (!target) {
          writeLine(stderr, "No active swarm found to watch.");
          return 1;
        }

        if (target.boardUrl && target.uiToken && (await isLiveBoardReachable(target.boardUrl, fetchImpl))) {
          const u = new URL(target.boardUrl);
          const runner = deps.watchRunner ?? runTuiWatch;
          await runner({
            daemonUrl: `${u.protocol}//${u.host}`,
            uiToken: target.uiToken,
            swarmId: target.swarmId,
            signal: deps.signal,
            output: stdout
          });
          return 0;
        }

        const sqliteRunner = deps.sqliteWatchRunner ?? runSqliteTuiWatch;
        await sqliteRunner({
          sqlitePath: paths.sqlitePath,
          swarmId: target.swarmId,
          signal: deps.signal,
          output: stdout
        });
        return 0;
      }

      case "clean": {
        const swarmId = parsed.positionals[1];
        if (!swarmId) {
          writeLine(stderr, "Usage: codex-swarm clean <swarmId> [--force]");
          return 1;
        }
        const paths = getSwarmPaths(swarmHome);
        if (!fs.existsSync(paths.sqlitePath)) {
          writeLine(stderr, `No swarm database found at ${paths.sqlitePath}`);
          return 1;
        }
        let swarm: SwarmRecord | null = null;
        let activeWorkingCount = 0;
        let hasWorkerThreads = false;
        const inspectStore = new SwarmStore(paths.sqlitePath, { readOnly: true });
        try {
          swarm = inspectStore.getSwarm(swarmId);
          if (swarm) {
            const allMembers = inspectStore.listMembers(swarmId, { includeKilled: true });
            if (!parsed.flags.has("force")) checkCleanupWorkspaces(allMembers);
            activeWorkingCount = allMembers.filter(
              (m) => m.phase !== "KILLED" && m.role === "worker" && m.runState === "working"
            ).length;
            hasWorkerThreads = Boolean(
              swarm.workerTemplateThreadId ||
                allMembers.some((m) => m.role === "worker" && Boolean(m.threadId))
            );
          }
        } finally {
          inspectStore.close();
        }
        if (!swarm) {
          writeLine(stderr, `Swarm "${swarmId}" not found.`);
          return 1;
        }
        const force = parsed.flags.has("force");
        if (activeWorkingCount > 0 && !force) {
          writeLine(
            stderr,
            `Swarm "${swarmId}" still has ${activeWorkingCount} working member(s); pass --force to remove.`
          );
          return 1;
        }
        if (
          hasWorkerThreads &&
          swarm.boardUrl &&
          swarm.uiToken &&
          (await isLiveBoardReachable(swarm.boardUrl, fetchImpl))
        ) {
          const url = new URL(`/api/swarms/${encodeURIComponent(swarmId)}`, swarm.boardUrl);
          if (force) url.searchParams.set("force", "true");
          const response = await fetchImpl(url, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${swarm.uiToken}` }
          });
          if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as { error?: string };
            throw new Error(body.error ?? `Swarm cleanup failed (HTTP ${response.status}).`);
          }
        } else if (hasWorkerThreads) {
          const server = await startSwarmMcpServer({
            stdin: new PassThrough(),
            stdout: new PassThrough(),
            env: { ...env, CODEX_HOME: installer.codexHome, CODEX_APP_SERVER_URL: "", CODEX_SWARM_PRIVATE_BOARD: "0" },
            cwd: swarm.cwd,
            repoRoot,
            swarmHome,
            codexBin: deps.codexBin,
            enableWebUi: false
          });
          try {
            await server.lifecycle.cleanSwarm(swarmId, force);
          } finally {
            await server.close();
          }
        } else {
          const writeStore = new SwarmStore(paths.sqlitePath);
          try {
            const workspaces = new WorkspaceManager({ store: writeStore, swarmHome });
            await workspaces.cleanupSwarmWorkspaces(swarmId, swarm.repoRoot);
            writeStore.deleteSwarm(swarmId);
          } finally {
            writeStore.close();
          }
        }
        writeLine(stdout, `Cleaned swarm ${swarmId}.`);
        return 0;
      }

      default: {
        writeLine(stderr, `Unknown command "${cmd}". Run "codex-swarm --help" for usage.`);
        return 1;
      }
    }
  } catch (err) {
    writeLine(stderr, err instanceof Error ? err.message : String(err));
    return 1;
  }
}

function isDirectCliInvocation(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(entry)).href;
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  }
}

if (isDirectCliInvocation()) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(`${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
      process.exitCode = 1;
    }
  );
}
