import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DynamicToolCallParams, DynamicToolCallResponse, ServerNotification } from "../../src/protocol/types.js";
import type { IAppServerClient } from "../../src/shared/contracts.js";
import { createNativeExecutor } from "../../src/research/run/native.js";
import type { Job } from "../../src/research/run/types.js";

type Turn = { threadId: string; turnId: string };
type Handler = (turn: Turn) => void;

// Replace only the app-server RPC endpoint. The roster, transport, lifecycle,
// worker identity check and private board all use production code.
class LocalClient implements IAppServerClient {
  connected = false;
  closed = 0;
  calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  listeners = new Set<(event: ServerNotification) => void>();
  exits = new Set<() => void>();
  launched: Turn[] = [];
  tool!: (call: DynamicToolCallParams) => Promise<DynamicToolCallResponse>;
  onTurn: Handler = () => {};
  failNext = false;
  async start() { this.connected = true; }
  async close() { this.closed++; this.connected = false; }
  isConnected() { return this.connected; }
  onNotification(fn: (event: ServerNotification) => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  onBlockedInteractiveRequest() { return () => {}; }
  onUnexpectedExit(fn: (code: number | null, signal: NodeJS.Signals | null) => void) {
    const notify = () => fn(1, null);
    this.exits.add(notify);
    return () => { this.exits.delete(notify); };
  }
  onDynamicToolCall(handler: typeof this.tool) { this.tool = handler; }
  emit({ threadId, turnId }: Turn, status: "inProgress" | "completed" | "interrupted") {
    for (const fn of this.listeners) fn({
      method: status === "inProgress" ? "turn/started" : "turn/completed",
      params: { threadId, turn: { id: turnId, status } }
    });
  }
  post(turn: Turn, overrides: Partial<DynamicToolCallParams> = {}) {
    return this.tool({ ...turn, namespace: null, tool: "post_message", callId: "call",
      arguments: { kind: "done", text: JSON.stringify({ summary: turn.turnId }) }, ...overrides });
  }
  async request<T>(method: string, raw?: unknown): Promise<T> {
    const params = raw as Record<string, unknown>;
    this.calls.push({ method, params });
    if (method === "model/list") return { data: [{ id: "local-fixture", isDefault: true }] } as T;
    if (method === "thread/list") return { data: [] } as T;
    if (method === "config/read") return {
      config: { mcp_servers: { swarm: {}, probe: {} }, plugins: { "test@local": {} } }
    } as T;
    if (method === "thread/start" || method === "thread/fork") return {
      thread: { id: "thread-" + this.calls.length, attachedToThreadId: params.threadId ?? null }
    } as T;
    if (method === "turn/start") {
      if (this.failNext) { this.failNext = false; throw new Error("private-error"); }
      const turn = { threadId: String(params.threadId), turnId: "turn-" + this.calls.length };
      this.launched.push(turn);
      this.emit(turn, "inProgress");
      this.onTurn(turn);
      return { turn: { id: turn.turnId } } as T;
    }
    return {} as T;
  }
}

function job(id: string): Job {
  return { id, kind: "author", role: "cost", task: "cost", attempt: 1,
    prompt: "do not share " + id,
    spec: { version: "sample", plan: { goal: "核对成本" }, evidence: [{ id: "a", text: "1" }] } };
}

describe("isolated native research executor", () => {
  let profile: string;
  let app: LocalClient;
  beforeEach(() => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-test-profile-"));
    app = new LocalClient();
    vi.stubEnv("CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "");
    vi.stubEnv("CODEX_SWARM_WORKER_MCP_ALLOWLIST", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(profile, { recursive: true, force: true });
  });
  const make = (extra = {}) => createNativeExecutor({ profile, appServerClient: app, timeoutMs: 5000, ...extra });

  it("starts concurrent attached, isolated read-only workers and binds results to their own instances", async () => {
    const replies: Array<Promise<DynamicToolCallResponse>> = [];
    app.onTurn = () => {
      if (app.launched.length !== 2) return;
      const [first, second] = app.launched;
      for (const call of [
        { tool: "swarm", arguments: { action: "add", name: "helper", brief: "never" } },
        { tool: "read_board" }, { namespace: "unexpected" }, { threadId: "missing" }, { turnId: "wrong" },
        { arguments: { kind: "review", text: "{}" } }, { arguments: { kind: "done", text: "not JSON" } },
        { arguments: { kind: "done", text: "{}", delivery: "interrupt" } }
      ]) replies.push(app.post(first, call));
      replies.push(app.post(second), app.post(first), app.post(first));
      app.emit(second, "completed");
      app.emit(first, "completed");
    };
    const jobs = [job("author:cost:1"), job("author:other:1")];
    const batch = await make()(jobs);
    expect((await Promise.all(replies)).map(r => r.success))
      .toEqual([false, false, false, false, false, false, false, false, true, true, false]);
    expect(new Set(batch.map(r => r.worker)).size).toBe(2);
    for (const [i, turn] of app.launched.entries()) {
      const reply = batch.find(r => r.id === jobs[i].id)!;
      expect(JSON.parse(reply.text).summary).toBe(turn.turnId);
      expect(reply.worker).toMatch(/^rs-[0-9a-f]{20}#1$/);
    }
    const calls = (method: string) => app.calls.filter(c => c.method === method).map(c => c.params);
    const template = calls("thread/start");
    expect(template).toHaveLength(1);
    expect(template[0].dynamicTools).toEqual([expect.objectContaining({ name: "post_message" })]);
    expect(calls("thread/fork")).toHaveLength(2);
    for (const params of [...template, ...calls("thread/fork")]) {
      expect(params.sandbox).toBe("read-only");
      expect(params.approvalPolicy).toBe("never");
      expect(params.developerInstructions).not.toContain("@coordinator");
      expect(params.config).toMatchObject({
        "features.shell_tool": false, "features.multi_agent": false, "features.plugins": false,
        "mcp_servers.probe.enabled": false, "mcp_servers.swarm.enabled": false, web_search: "disabled"
      });
    }
    expect(calls("thread/settings/update").map(c => c.sandboxPolicy)).toEqual([
      { type: "readOnly", networkAccess: false }, { type: "readOnly", networkAccess: false }
    ]);
    expect(calls("turn/start")).toHaveLength(2);
    expect(calls("thread/delete")).toHaveLength(3);
    expect(fs.existsSync(String(template[0].cwd))).toBe(false);
    expect(app.closed).toBe(1);
    expect(app.listeners.size + app.exits.size).toBe(0);
  });

  it("keeps completed results on partial startup failure and changes identity across batches", async () => {
    app.failNext = true;
    app.onTurn = turn => { void app.post(turn); app.emit(turn, "completed"); };
    const execute = make();
    const partial = await execute([job("failed"), job("ok")]);
    const second = await execute([{ ...job("review"), kind: "review", role: "reviewer" }]);
    expect(partial.map(r => r.id)).toEqual(["ok"]);
    expect(second[0].worker).not.toBe(partial[0].worker);
    expect(app.closed).toBe(2);
  });

  it("does not count a cancelled turn or a completion with no result", async () => {
    app.onTurn = turn => { void app.post(turn); app.emit(turn, "interrupted"); };
    await expect(make()([job("interrupted")])).rejects.toThrow("有效回传");
    app.onTurn = turn => app.emit(turn, "completed");
    await expect(make()([job("missing")])).rejects.toThrow("有效回传");
    expect(app.closed).toBe(2);
  });

  it("closes on cancellation and rejects a timed-out batch without retrying", async () => {
    const abort = new AbortController();
    app.onTurn = () => { setImmediate(() => abort.abort()); };
    await expect(make({ signal: abort.signal })([job("cancel")])).rejects.toThrow("取消");
    expect(app.calls.some(c => c.method === "turn/interrupt")).toBe(true);
    app.onTurn = () => {};
    await expect(make({ timeoutMs: 300 })([job("timeout")])).rejects.toThrow("超时");
    expect(app.closed).toBe(2);
    expect(app.launched.length).toBeLessThanOrEqual(2);
  });

  it("preserves the batch failure if Windows also blocks temporary directory cleanup", async () => {
    const remove = fs.promises.rm;
    const denied = Object.assign(new Error("denied"), { code: "EPERM" });
    const spy = vi.spyOn(fs.promises, "rm").mockImplementation(async (target, options) => {
      await remove(target, options);
      if (path.basename(String(target)).startsWith("cswarm-native-")) throw denied;
    });
    try {
      app.onTurn = turn => app.emit(turn, "completed");
      await expect(make()([job("missing")])).rejects.toMatchObject({
        message: expect.stringMatching(/有效回传.*清理失败/),
        errors: [expect.any(Error), denied]
      });
      expect(app.closed).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("stops on app-server exit and keeps provider errors private", async () => {
    app.onTurn = () => { setImmediate(() => { for (const fn of app.exits) fn(); }); };
    await expect(make()([job("exit")])).rejects.toThrow("意外退出");
    app.failNext = true;
    await expect(make()([job("no-start")])).rejects.toThrow("无法启动科研成员");
    expect(app.closed).toBe(2);
  });

  it("rejects duplicate task IDs, missing profiles and host grants before spawning", async () => {
    await expect(make()([job("duplicate"), job("duplicate")])).rejects.toThrow("编号");
    await expect(make({ profile: path.join(profile, "missing") })([job("test")])).rejects.toThrow("独立");
    for (const name of ["CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "CODEX_SWARM_WORKER_MCP_ALLOWLIST"]) {
      vi.stubEnv(name, "allowed");
      await expect(make()([job("test")])).rejects.toThrow("授权");
      vi.stubEnv(name, "");
    }
    expect(app.calls).toEqual([]);
  });
});
