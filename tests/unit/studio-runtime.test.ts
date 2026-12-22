import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DynamicToolCallParams, DynamicToolCallResponse, ServerNotification } from "../../src/protocol/types.js";
import type { IAppServerClient } from "../../src/shared/contracts.js";
import { executeBatch } from "../../src/studio/runtime.js";
import type { Assignment, BatchOptions } from "../../src/studio/types.js";

type Turn = { threadId: string; turnId: string };

// The only test double is the model transport. Workers still pass through
// the production board, roster manager, config checks and RPC tool handlers.
class LocalApp implements IAppServerClient {
  calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  turns: Turn[] = [];
  notices = new Set<(event: ServerNotification) => void>();
  exits = new Set<() => void>();
  connected = false;
  closed = 0;
  onTurn: (turn: Turn) => void = () => {};
  tool!: (call: DynamicToolCallParams) => Promise<DynamicToolCallResponse>;
  failFirst = false;
  async start() { this.connected = true; }
  async close() { this.connected = false; this.closed++; }
  isConnected() { return this.connected; }
  onDynamicToolCall(handler: typeof this.tool) { this.tool = handler; }
  onNotification(handler: (event: ServerNotification) => void) {
    this.notices.add(handler);
    return () => { this.notices.delete(handler); };
  }
  onUnexpectedExit(handler: (code: number | null, signal: NodeJS.Signals | null) => void) {
    const notify = () => handler(1, null);
    this.exits.add(notify);
    return () => { this.exits.delete(notify); };
  }
  onBlockedInteractiveRequest() { return () => {}; }
  emit(event: ServerNotification) { for (const notify of this.notices) notify(event); }
  end({ threadId, turnId }: Turn, status: "interrupted" | "completed" | "failed" = "completed") {
    this.emit({ method: "turn/completed", params: { threadId, turn: { id: turnId, status } } });
  }
  send(turn: Turn, kind: string, text: string, extra: Partial<DynamicToolCallParams> = {}) {
    return this.tool({ ...turn, namespace: null, tool: "post_message", callId: "id",
      arguments: { kind, text }, ...extra });
  }
  params(method: string) { return this.calls.filter(c => c.method === method).map(c => c.params); }
  async request<T>(method: string, raw?: unknown): Promise<T> {
    const params = raw as Record<string, unknown>;
    this.calls.push({ method, params });
    if (method === "model/list") return { data: [{ id: "local-studio", isDefault: true }] } as T;
    if (method === "thread/list") return { data: [] } as T;
    if (method === "config/read") return {
      config: { mcp_servers: { swarm: {}, extra: {} }, plugins: { external: {} } }
    } as T;
    if (method === "thread/start" || method === "thread/fork") return {
      thread: { id: "thread-" + this.calls.length, attachedToThreadId: params.threadId ?? null }
    } as T;
    if (method === "turn/start") {
      if (this.failFirst) { this.failFirst = false; throw new Error("provider-sensitive"); }
      const turn = { threadId: String(params.threadId), turnId: "turn-" + this.calls.length };
      this.turns.push(turn);
      this.emit({ method: "turn/started", params: { threadId: turn.threadId, turn: { id: turn.turnId, status: "inProgress" } } });
      this.onTurn(turn);
      return { turn: { id: turn.turnId } } as T;
    }
    return {} as T;
  }
}

const job = (name: string, review = false): Assignment => ({
  name, review, label: name, brief: "协作测试", dependsOn: [], prompt: "Work on " + name
});

describe("studio native Swarm batch", () => {
  let app: LocalApp;
  let root: string, profile: string, cwd: string;
  let options: BatchOptions;
  let abort: AbortController;
  beforeEach(() => {
    // Resolve macOS /var aliases and Windows short names before comparing worker paths.
    root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "studio-unit-"));
    cwd = path.join(root, "本地项目");
    profile = path.join(root, "independent-profile");
    fs.mkdirSync(cwd);
    fs.mkdirSync(profile);
    app = new LocalApp();
    abort = new AbortController();
    options = {
      cwd, profile, signal: abort.signal, write: false, jobs: [job("cut")],
      appServerClient: app, onMessage: vi.fn(), notes: () => [], timeoutMs: 5000
    };
    vi.stubEnv("CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "");
    vi.stubEnv("CODEX_SWARM_WORKER_MCP_ALLOWLIST", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });

  it("keeps live peer posts and user guidance visible while blocking wakeups, duplicate results and spoofed calls", async () => {
    const replies: Promise<DynamicToolCallResponse>[] = [];
    const notes: string[] = [];
    options.notes = () => notes;
    options.jobs.push(job("sound"));
    app.onTurn = () => {
      if (app.turns.length !== 2) return;
      const [cut, sound] = app.turns;
      for (const extra of [
        { tool: "swarm", arguments: { action: "add", name: "other" } },
        { tool: "read_board", arguments: { token: "unknown" } },
        { threadId: "unknown" }, { turnId: sound.turnId }, { namespace: "extra" },
        { arguments: { kind: "update", text: "poke", delivery: "steer" } }
      ]) replies.push(app.send(cut, "done", "never", extra));
      replies.push(app.send(cut, "update", "Keep @sound in sync."));
      notes.push("Limit to 30s");
      replies.push(app.send(sound, "", "", { tool: "read_board", arguments: {} }));
      replies.push(app.send(sound, "done", "track"), app.send(sound, "done", "duplicate"));
      app.end(sound);
      replies.push(app.send(cut, "done", "clip"));
      app.end(cut);
    };
    expect(await executeBatch(options)).toEqual([{ name: "cut", text: "clip" }, { name: "sound", text: "track" }]);
    const calls = await Promise.all(replies);
    expect(calls.map(t => t.success)).toEqual([false, false, false, false, false, false, true, true, true, false, true]);
    expect(JSON.parse(calls[7].contentItems[0].text)).toEqual({
      members: ["cut", "sound"], notes, messages: [{ name: "cut", kind: "update", text: "Keep @sound in sync." }]
    });
    expect(options.onMessage).toHaveBeenCalledWith("cut", "Keep @sound in sync.");
    expect(app.params("thread/start")[0].dynamicTools).toEqual([
      expect.objectContaining({ name: "read_board" }), expect.objectContaining({ name: "post_message" })
    ]);
    for (const params of [...app.params("thread/start"), ...app.params("thread/fork")]) {
      expect(params).toMatchObject({
        cwd, approvalPolicy: "never", sandbox: "read-only",
        config: {
          "features.plugins": false, "features.multi_agent": false, "features.multi_agent_v2": false,
          "mcp_servers.swarm.enabled": false, "mcp_servers.extra.enabled": false,
          "sandbox_workspace_write.network_access": false, web_search: "disabled"
        }
      });
    }
    expect(app.params("turn/start")).toHaveLength(2);
    expect(app.params("thread/delete")).toHaveLength(3);
    expect(app.closed).toBe(1);
    expect(app.notices.size + app.exits.size).toBe(0);
  });

  it("sends mixed per-worker choices to the model RPC without leaking a sibling's choice to an unspecified worker", async () => {
    app.onTurn = turn => { void app.send(turn, "done", "ready"); app.end(turn); };
    const jobs: Assignment[] = [
      { ...job("cut"), model: "fixture-fast", effort: "low" },
      { ...job("director", true), model: "fixture-lead", effort: "high" },
      { ...job("sound"), effort: "low" }
    ];
    expect(await executeBatch({ ...options, jobs })).toEqual(jobs.map(({ name }) => ({ name, text: "ready" })));
    expect(app.params("thread/fork").map(p => p.model).sort()).toEqual(["fixture-fast", "fixture-lead", "local-studio"]);
    for (const job of jobs) {
      const call = app.params("turn/start").find(p => JSON.stringify(p.input).includes("@" + job.name + "]"));
      expect(call?.model).toBe(job.model ?? "local-studio");
      if (job.effort) expect(call?.effort).toBe(job.effort);
    }
  });

  it("grants a sole project writer, shows file-change activity and never grants reviewer writes", async () => {
    app.onTurn = turn => {
      if (app.turns.length === 1) app.emit({ method: "item/completed", params: {
        threadId: turn.threadId, item: { type: "fileChange", changes: [{ path: "scene.json" }] }
      } });
      void app.send(turn, "done", "complete");
      app.end(turn);
    };
    const [writer, peer] = await executeBatch({ ...options, write: true, writer: "cut", jobs: [job("cut"), job("sound")] });
    expect(writer.warning).toContain("文件是否已写入");
    expect(peer.warning).toBeUndefined();
    await executeBatch({ ...options, write: true, writer: "reviewer", jobs: [job("reviewer", true)] });
    expect(app.params("thread/fork").map(c => c.sandbox)).toEqual(["workspace-write", "read-only", "read-only"]);
    expect(app.params("thread/settings/update").map(c => c.sandboxPolicy)).toEqual([
      { type: "workspaceWrite", writableRoots: [cwd], networkAccess: false, excludeTmpdirEnvVar: true, excludeSlashTmp: true },
      { type: "readOnly", networkAccess: false }, { type: "readOnly", networkAccess: false }
    ]);
    expect(options.onMessage).toHaveBeenCalledWith("cut", expect.stringContaining("scene.json"));
    expect(fs.readdirSync(cwd)).toEqual([]);
  });

  it("keeps valid siblings on partial startup failure and does not expose provider errors", async () => {
    app.failFirst = true;
    app.onTurn = turn => { void app.send(turn, "done", "ready"); app.end(turn); };
    const result = await executeBatch({ ...options, jobs: [job("cut"), job("sound")] });
    expect(result).toEqual([{ name: "cut", error: expect.stringContaining("启动") }, { name: "sound", text: "ready" }]);
    expect(JSON.stringify(result)).not.toContain("provider-sensitive");
    expect(app.params("turn/start")).toHaveLength(2);
  });

  it("surfaces denied execution without exposing command output or claiming a blocked path was changed", async () => {
    app.onTurn = turn => {
      for (const item of [
        { type: "commandExecution", status: "failed", aggregatedOutput: "private tool output: blocked by policy" },
        { type: "fileChange", status: "declined", changes: [{ path: "not-written.txt" }] }
      ]) app.emit({ method: "item/completed", params: { threadId: turn.threadId, item } } as ServerNotification);
      void app.send(turn, "done", "received text");
      app.end(turn);
    };
    const [reply] = await executeBatch({ ...options, write: true, writer: "cut" });
    expect(reply.name).toBe("cut");
    expect(reply.warning).toContain("被拒绝");
    expect(reply.text).toBe("received text");
    expect(options.onMessage).toHaveBeenCalledWith("cut", expect.stringContaining("被拒绝"));
    const activity = JSON.stringify(vi.mocked(options.onMessage).mock.calls);
    expect(activity).not.toContain("private tool output");
    expect(activity).not.toContain("not-written.txt");
  });

  it("rejects interrupted and absent final posts, preserves blockers and does not initiate retries", async () => {
    app.onTurn = turn => { void app.send(turn, "done", "stale"); app.end(turn, "interrupted"); };
    expect((await executeBatch(options))[0].error).toContain("执行失败");
    app.onTurn = turn => app.end(turn);
    expect((await executeBatch(options))[0].error).toContain("没有回传");
    app.onTurn = turn => { void app.send(turn, "blocker", "missing footage"); app.end(turn); };
    expect(await executeBatch(options)).toEqual([{ name: "cut", error: "missing footage" }]);
    expect(app.params("turn/start")).toHaveLength(3);
  });

  it("interrupts active workers on cancellation, timeout or process exit and closes their sessions", async () => {
    app.onTurn = () => { setImmediate(() => abort.abort()); };
    expect((await executeBatch(options))[0].error).toContain("停止");
    expect(app.params("turn/interrupt")).toHaveLength(1);
    options.signal = new AbortController().signal;
    app.onTurn = () => { setImmediate(() => { for (const exit of app.exits) exit(); }); };
    expect((await executeBatch(options))[0].error).toContain("意外退出");
    app.onTurn = () => {};
    expect((await executeBatch({ ...options, timeoutMs: 250 }))[0].error).toContain("超时");
    expect(app.closed).toBe(3);
    expect(app.notices.size + app.exits.size).toBe(0);
  });

  it("refuses shared, missing or broad directories and host grants before launch", async () => {
    for (const invalid of [
      { profile: cwd }, { cwd: root }, { cwd: os.homedir() }, { cwd: path.parse(cwd).root },
      { profile: path.join(root, "missing") }, { jobs: [job("same"), job("same")] }
    ]) await expect(executeBatch({ ...options, ...invalid })).rejects.toThrow();
    for (const key of ["CODEX_SWARM_WORKER_MCP_ALLOWLIST", "CODEX_SWARM_WORKER_NETWORK_ALLOWLIST"]) {
      vi.stubEnv(key, "cut");
      await expect(executeBatch(options)).rejects.toThrow("授权");
      vi.stubEnv(key, "");
    }
    abort.abort();
    await expect(executeBatch(options)).rejects.toThrow("停止");
    expect(app.calls).toHaveLength(0);
  });
});
