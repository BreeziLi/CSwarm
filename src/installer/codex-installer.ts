// Modified by CSwarm from Anthemy/codex-swarm.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { resolveCodexBinary } from "../protocol/binary-resolver.js";
import { resolveSwarmHome } from "../shared/constants.js";
import {
  backupConfig, checkDirectory, checkProfileDirs, profileFiles, readFile, removeIfEmpty,
  updateFiles, type ProfileFiles
} from "./profile-files.js";

const execFileAsync = promisify(execFile);

export interface InstallerOptions {
  codexHome?: string;
  swarmHome?: string;
  repoRoot: string;
  nodeExecPath?: string;
}

export interface DoctorCheckItem {
  name: string;
  ok: boolean;
  detail: string;
}

export interface DoctorOptions {
  codexBin?: string;
}

const digest = (text: string): string => crypto.createHash("sha256").update(text).digest("hex");
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const receiptSchema = z.object({
  version: z.literal(1),
  id: z.string().uuid(),
  createdConfig: z.boolean(),
  separator: z.enum(["", "\n", "\r\n"]),
  block: sha256,
  markdown: sha256,
  yaml: sha256
}).strict();
type Receipt = z.infer<typeof receiptSchema>;

function assertNoSwarmRegistration(text: string): void {
  // Never parse and reserialize the user's TOML. Only append to it. Reject
  // ambiguous inline definitions as well as quoted, dotted and child tables.
  let inMcpTable = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/["'\s]/g, "");
    if (line.startsWith("[")) inMcpTable = line.startsWith("[mcp_servers]");
    if (/^\[{0,2}mcp_servers(?:\.swarm[.\]=]|=)/.test(line)
      || (inMcpTable && /^swarm[.=]/.test(line))
      || line.startsWith("#codex-swarm:begin")) {
      throw new Error("Existing or unowned [mcp_servers.swarm] configuration. Choose another --codex-home.");
    }
  }
}

function buildBlock(
  id: string, node: string, script: string, home: string, swarmHome: string, eol: string
): string {
  const inherited = [
    "CODEX_THREAD_ID", "CODEX_SWARM_CODEX_BIN", "CODEX_SWARM_WORKER_MCP_ALLOWLIST",
    "CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "CODEX_SWARM_PRIVATE_BOARD",
    "CODEX_CLI_PATH", "SYSTEMROOT", "COMSPEC", "PATH",
    "PATHEXT", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA"
  ];
  return [
    `# codex-swarm:begin ${id}`,
    "[mcp_servers.swarm]",
    `command = ${JSON.stringify(node)}`,
    `args = ["--no-warnings=ExperimentalWarning", ${JSON.stringify(script)}]`,
    `env = { "CODEX_HOME" = ${JSON.stringify(home)}, "CODEX_SWARM_HOME" = ${JSON.stringify(swarmHome)} }`,
    `env_vars = ${JSON.stringify(inherited)}`,
    "startup_timeout_sec = 30",
    "tool_timeout_sec = 3600",
    `# codex-swarm:end ${id}`,
    ""
  ].join(eol);
}

function inspectProfile(files: ProfileFiles) {
  checkProfileDirs(files);
  const config = readFile(files.config);
  const text = config ?? "";
  const raw = readFile(files.receipt);
  if (raw === null) {
    assertNoSwarmRegistration(text);
    if (checkDirectory(files.skill)) throw new Error(`Unowned skill directory: ${files.skill}`);
    return { config, raw, receipt: null, markdown: null, yaml: null, before: text, after: "" };
  }

  const parsed = receiptSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error(`Invalid installation receipt: ${files.receipt}`);
  const receipt = parsed.data;
  const begin = text.indexOf(`# codex-swarm:begin ${receipt.id}`);
  const endMarker = `# codex-swarm:end ${receipt.id}`;
  const end = text.indexOf(endMarker, begin) + endMarker.length;
  const stop = end + (text.startsWith("\r\n", end) ? 2 : 1);
  const before = text.slice(0, begin);
  const after = text.slice(stop);
  if (begin < 0 || (before && !before.endsWith("\n")) || !before.endsWith(receipt.separator)
      || digest(text.slice(begin, stop)) !== receipt.block) {
    throw new Error("Managed [mcp_servers.swarm] changed or missing. Nothing was overwritten.");
  }
  const nextLine = after.split(/\r?\n/).map(line => line.trim()).find(line => line && !line.startsWith("#"));
  if (nextLine && !nextLine.startsWith("[")) {
    throw new Error("Additional [mcp_servers.swarm] settings found outside the managed block.");
  }
  assertNoSwarmRegistration(before + after);
  const markdown = readFile(files.markdown);
  const yaml = readFile(files.yaml);
  if (markdown === null || digest(markdown) !== receipt.markdown || yaml === null || digest(yaml) !== receipt.yaml) {
    throw new Error("Managed swarm skill changed or missing. Nothing was overwritten.");
  }
  return { config, raw, receipt, markdown, yaml, before, after };
}

function checkNodeFloor(): DoctorCheckItem {
  const [major = 0, minor = 0] = process.versions.node.split(".").map((n) => Number.parseInt(n, 10));
  const ok = major > 22 || (major === 22 && minor >= 13);
  return {
    name: "node_version",
    ok,
    detail: ok
      ? `Node.js v${process.versions.node} (>= 22.13.0)`
      : `Node.js v${process.versions.node} is below required >= 22.13.0`
  };
}

async function checkNodeSqlite(): Promise<DoctorCheckItem> {
  try {
    const sqlite = await import("node:sqlite");
    const db = new sqlite.DatabaseSync(":memory:");
    db.exec("SELECT 1;");
    db.close();
    return { name: "node_sqlite", ok: true, detail: "Built-in node:sqlite available" };
  } catch (err) {
    return { name: "node_sqlite", ok: false, detail: `Failed to load node:sqlite: ${(err as Error).message}` };
  }
}

export class CodexInstaller {
  public readonly codexHome: string;
  private readonly swarmHome: string;
  private readonly repoRoot: string;
  private readonly nodeExecPath: string;

  public constructor(options: InstallerOptions) {
    this.swarmHome = path.resolve(options.swarmHome || resolveSwarmHome());
    this.codexHome = path.resolve(options.codexHome || path.join(this.swarmHome, "profile"));
    this.repoRoot = path.resolve(options.repoRoot);
    this.nodeExecPath = options.nodeExecPath ?? process.execPath;
  }

  public install(): { backupPath: string | null; configPath: string; skillPath: string } {
    checkDirectory(this.swarmHome);
    const files = profileFiles(this.codexHome);
    const current = inspectProfile(files);
    const source = profileFiles(this.repoRoot);
    checkProfileDirs(source);
    const markdown = readFile(source.markdown, { packageAsset: true });
    const yaml = readFile(source.yaml, { packageAsset: true });
    if (!markdown || !yaml) throw new Error(`Missing swarm skill assets in ${source.skill}`);

    const id = current.receipt?.id ?? crypto.randomUUID();
    const eol = current.config?.includes("\r\n") ? "\r\n" : "\n";
    const separator = current.receipt?.separator ?? (current.before && !current.before.endsWith("\n") ? eol : "");
    const script = path.join(this.repoRoot, "dist", "mcp-server.js");
    const block = buildBlock(id, this.nodeExecPath, script, this.codexHome, this.swarmHome, eol);
    const config = current.before + (current.receipt ? "" : separator) + block + current.after;
    const receipt: Receipt = {
      version: 1, id, separator,
      createdConfig: current.receipt?.createdConfig ?? current.config === null,
      block: digest(block), markdown: digest(markdown), yaml: digest(yaml)
    };
    fs.mkdirSync(this.codexHome, { recursive: true, mode: 0o700 });
    checkProfileDirs(files);
    const backupPath = current.config !== null && current.config !== config
      ? backupConfig(files.config, current.config) : null;
    updateFiles([files.skills, files.skill, files.agents], [
      { path: files.markdown, before: current.markdown, after: markdown },
      { path: files.yaml, before: current.yaml, after: yaml },
      { path: files.receipt, before: current.raw, after: JSON.stringify(receipt, null, 2) + "\n" },
      { path: files.config, before: current.config, after: config }
    ]);
    return { backupPath, configPath: files.config, skillPath: files.markdown };
  }

  public uninstall(options?: {
    purgeData?: boolean;
  }): { configPath: string; removedSkill: boolean; purgedData: boolean } {
    if (options?.purgeData) {
      throw new Error("--purge-data is disabled to protect profile and user files. Use clean <swarmId> for individual swarms.");
    }
    checkDirectory(this.swarmHome);
    const files = profileFiles(this.codexHome);
    const current = inspectProfile(files);
    if (!current.receipt) return { configPath: files.config, removedSkill: false, purgedData: false };
    // Remove the added newline only when nothing was appended after our block.
    const remaining = current.after
      ? current.before + current.after
      : current.before.slice(0, current.before.length - current.receipt.separator.length);
    const config = current.receipt.createdConfig && !remaining ? null : remaining;
    updateFiles([], [
      { path: files.config, before: current.config, after: config },
      { path: files.markdown, before: current.markdown, after: null },
      { path: files.yaml, before: current.yaml, after: null },
      { path: files.receipt, before: current.raw, after: null }
    ]);
    removeIfEmpty(files.agents);
    removeIfEmpty(files.skill);
    return { configPath: files.config, removedSkill: true, purgedData: false };
  }

  public async doctor(options?: DoctorOptions): Promise<{ ok: boolean; checks: DoctorCheckItem[] }> {
    const checks: DoctorCheckItem[] = [checkNodeFloor(), await checkNodeSqlite()];

    let codexPath = options?.codexBin?.trim() || "";
    try {
      if (!codexPath) codexPath = resolveCodexBinary();
    } catch {
      codexPath = "";
    }
    if (!codexPath || (path.isAbsolute(codexPath) && !fs.existsSync(codexPath))) {
      checks.push({
        name: "codex_binary",
        ok: false,
        detail: `Codex executable not found${codexPath ? ` (${codexPath})` : ""}`
      });
    } else {
      let versionDetail = codexPath;
      let runnable = true;
      try {
        const { stdout, stderr } = await execFileAsync(codexPath, ["--version"], {
          env: { ...process.env, CODEX_HOME: this.codexHome, CODEX_APP_SERVER_URL: "" },
          timeout: 4_000,
          windowsHide: true
        });
        const ver = (stdout || stderr).trim().split(/\r?\n/)[0]?.trim();
        if (ver) versionDetail = `${codexPath} (${ver})`;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") runnable = false;
      }
      checks.push({ name: "codex_binary", ok: runnable, detail: versionDetail });
    }

    const files = profileFiles(this.codexHome);
    try {
      checkDirectory(this.swarmHome);
      const current = inspectProfile(files);
      const ok = Boolean(current.receipt);
      checks.push({
        name: "config_toml", ok,
        detail: ok ? `Managed [mcp_servers.swarm] in ${files.config}` : `Missing registration in ${files.config}`
      });
      const valid = /^---\r?\n[\s\S]*?name:\s*swarm\b[\s\S]*?\r?\n---/.test(current.markdown ?? "");
      checks.push({
        name: "skill_files", ok: valid,
        detail: valid ? `Synced ${files.markdown} and agents/openai.yaml` : `Missing or invalid ${files.markdown}`
      });
    } catch (err) {
      const detail = (err as Error).message;
      checks.push({ name: "config_toml", ok: false, detail }, { name: "skill_files", ok: false, detail });
    }

    return { ok: checks.every((c) => c.ok), checks };
  }
}
