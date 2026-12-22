import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../../src/cli.js";
import { startSwarmMcpServer } from "../../src/mcp-server.js";
import { appendSwarmErrorLog } from "../../src/mcp/tool-dispatch.js";
import { parseSwarmToolInput } from "../../src/mcp/tool-schemas.js";
import { SwarmStore } from "../../src/store/swarm-store.js";

const roots: string[] = [];
function fixture() {
  const swarmHome = fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-privacy-"));
  roots.push(swarmHome);
  const db = path.join(swarmHome, "state-v3.sqlite");
  const log = path.join(swarmHome, "logs", "errors.log");
  const cli = async (...args: string[]) => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const code = await runCli(args, { swarmHome, stdout, stderr, env: {} });
    return { code, out: String(stdout.read() ?? ""), err: String(stderr.read() ?? "") };
  };
  return { swarmHome, db, log, cli };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("local privacy controls", () => {
  it("keeps private boards in memory without creating a database on disk", async () => {
    const { swarmHome, db, log } = fixture();
    const server = await startSwarmMcpServer({
      env: { CODEX_SWARM_PRIVATE_BOARD: "1" }, swarmHome, cwd: swarmHome,
      stdin: new PassThrough(), stdout: new PassThrough(), enableWebUi: false
    });
    try {
      const store = server.store;
      expect(store.inMemory).toBe(true);
      store.createSwarm({ swarmId: "draft", coordinatorModel: "sample", cwd: swarmHome, repoRoot: null });
      store.appendMessage({ swarmId: "draft", senderName: "coordinator", senderInstanceId: "coordinator#1",
        kind: "contract", text: "unpublished" });
      expect(store.listBoardMessages("draft")).toHaveLength(1);
      expect(fs.existsSync(db)).toBe(false);
    } finally {
      await server.close();
    }
    expect(fs.existsSync(log)).toBe(false);
    expect(fs.readdirSync(swarmHome).filter(n => n.startsWith("state-"))).toEqual([]);
  });

  it("retains diagnostic codes only and requires an explicit log cleanup", async () => {
    const { log, cli } = fixture();
    appendSwarmErrorLog(log, {
      tool: "swarm", error_code: "APP_SERVER_RPC_ERROR", message: "unpublished prompt",
      caller_id: "unpublished-id", action: "add", details: { token: "unpublished",
        failures: [{ error_code: "QUOTA_EXHAUSTED", message: "unpublished" }] }
    });
    const body = fs.readFileSync(log, "utf8");
    expect(JSON.parse(body).source).toBe("codex-swarm");
    expect(body).not.toContain("unpublished");
    expect(JSON.parse(body).details.failures).toEqual([{ error_code: "QUOTA_EXHAUSTED" }]);
    expect((await cli("privacy-clear", "logs")).out).toContain("Would delete");
    expect(fs.existsSync(log)).toBe(true);
    expect((await cli("privacy-clear", "logs", "--confirm")).code).toBe(0);
    expect(fs.existsSync(log)).toBe(false);
  });

  it("omits sensitive fields from list and clears only the requested named export files", async () => {
    const { swarmHome, db, cli } = fixture();
    const store = new SwarmStore(db);
    try {
      store.createSwarm({ swarmId: "swarm-1", cwd: swarmHome, repoRoot: null, title: "unpublished",
        uiToken: "unpublished-token", boardUrl: "unpublished-url", coordinatorModel: "sample" });
    } finally { store.close(); }
    const plain = (await cli("list")).out;
    expect(plain).toContain("swarm-1");
    expect(plain).not.toContain("unpublished");
    expect(plain).not.toContain(swarmHome);
    expect((await cli("list", "--verbose")).out).toContain("unpublished");
    const { out } = await cli("list", "--json", "--verbose");
    expect(JSON.parse(out).swarms[0].swarmId).toBe("swarm-1");
    expect(out).not.toContain("unpublished");
    expect(out).not.toContain("uiToken");
    expect((await cli("export", "swarm-1")).code).toBe(0);
    const dir = path.join(swarmHome, "swarms", "swarm-1");
    const members = JSON.parse(fs.readFileSync(path.join(dir, "members.json"), "utf8"));
    expect(Object.keys(members[0]).sort()).toEqual(["instanceId", "logicalName", "phase", "role", "runState"]);
    fs.writeFileSync(path.join(dir, "keep.txt"), "work");
    expect((await cli("privacy-clear", "exports", "..", "--confirm")).code).toBe(1);
    expect((await cli("privacy-clear", "exports", "swarm-1")).out).toContain("Would delete");
    expect(fs.readdirSync(dir)).toHaveLength(4);
    expect((await cli("privacy-clear", "exports", "swarm-1", "--confirm")).code).toBe(0);
    expect(fs.readdirSync(dir)).toEqual(["keep.txt"]);
    expect(fs.existsSync(db)).toBe(true);
  });

  it("preserves unrelated or mixed files and rejects ambiguous delete flags", async () => {
    const { swarmHome, cli, log } = fixture();
    fs.mkdirSync(path.dirname(log));
    const mixed = '{"source":"codex-swarm"}\n{"source":"other"}\n';
    fs.writeFileSync(log, mixed);
    expect((await cli("privacy-clear", "logs", "--confirm")).code).toBe(1);
    expect(fs.readFileSync(log, "utf8")).toBe(mixed);
    fs.writeFileSync(log, '{"source":"codex-swarm"}\n');
    expect((await cli("privacy-clear", "logs", "--confirm", "--dry-run")).code).toBe(1);
    expect(fs.existsSync(log)).toBe(true);
    const dir = path.join(swarmHome, "swarms", "user");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "board.jsonl"), "personal");
    fs.writeFileSync(path.join(dir, "members.json"), "personal");
    expect((await cli("privacy-clear", "exports", "user", "--confirm")).code).toBe(1);
    expect(fs.readdirSync(dir)).toHaveLength(2);
    const linked = path.join(swarmHome, "linked");
    fs.symlinkSync(swarmHome, linked, process.platform === "win32" ? "junction" : "dir");
    expect((await cli("privacy-clear", "logs", "--swarm-home", linked, "--confirm")).code).toBe(1);
    expect(fs.existsSync(log)).toBe(true);
  });

  it("rolls back a failed second export write, then preserves later user edits", async () => {
    const { swarmHome, db, cli } = fixture();
    const store = new SwarmStore(db);
    try {
      store.createSwarm({ swarmId: "draft", cwd: swarmHome, repoRoot: null, coordinatorModel: "sample" });
      store.appendMessage({ swarmId: "draft", senderName: "coordinator", senderInstanceId: "coordinator#1",
        kind: "contract", text: "private draft" });
    } finally { store.close(); }
    const dir = path.join(swarmHome, "swarms", "draft");
    const output = path.join(dir, "board.jsonl");
    const link = fs.linkSync;
    vi.spyOn(fs, "linkSync").mockImplementation((from, to) => {
      if (to === path.join(dir, "members.json")) throw new Error("disk busy");
      link(from, to);
    });
    expect((await cli("export", "draft")).code).toBe(1);
    expect(fs.existsSync(output)).toBe(false);
    vi.restoreAllMocks();
    expect((await cli("export", "draft")).code).toBe(0);
    expect(fs.readFileSync(output, "utf8")).toContain("private draft");
    fs.writeFileSync(output, "user edit");
    expect((await cli("export", "draft")).code).toBe(1);
    expect((await cli("privacy-clear", "exports", "draft", "--confirm")).code).toBe(1);
    expect(fs.readFileSync(output, "utf8")).toBe("user edit");
    expect(fs.existsSync(path.join(dir, "members.json"))).toBe(true);
  });

  it("preserves a waiting worker's isolated workspace and board on unforced clean", async () => {
    const { swarmHome, db, cli } = fixture();
    const workspacePath = path.join(swarmHome, "drafts");
    const result = path.join(workspacePath, "result.txt");
    fs.mkdirSync(workspacePath);
    fs.writeFileSync(result, "unmerged");
    const store = new SwarmStore(db);
    try {
      store.createSwarm({ swarmId: "draft", cwd: swarmHome, repoRoot: null, coordinatorModel: "sample" });
      store.addMember({ swarmId: "draft", logicalName: "author", parentInstanceId: "coordinator#1",
        workspaceMode: "branch", workspacePath, model: "sample", sandboxMode: "workspace-write", runState: "waiting" });
    } finally { store.close(); }
    const clean = await cli("clean", "draft");
    expect(clean.code).toBe(1);
    expect(clean.err).toContain("Isolated workspaces still exist");
    expect(fs.readFileSync(result, "utf8")).toBe("unmerged");
    expect((await cli("list")).out).toContain("draft");
  });

  it("rejects incomplete approval flags and unrestricted worker permissions", async () => {
    const { cli, swarmHome } = fixture();
    expect((await cli("serve", "--approve-acceptance-cwd", swarmHome)).code).toBe(1);
    expect((await cli("serve", "--approve-acceptance-command", "node --version")).code).toBe(1);
    expect(() => parseSwarmToolInput({ action: "add", name: "a", brief: "read", sandbox: "danger-full-access" })).toThrow();
    expect(() => parseSwarmToolInput({ action: "add", members: [{ name: "a", brief: "read", sandbox: "danger-full-access" }] })).toThrow();
  });
});
