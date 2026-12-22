import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DynamicToolCallParams, DynamicToolCallResponse, ServerNotification } from "../../src/protocol/types.js";
import type { IAppServerClient } from "../../src/shared/contracts.js";
import { openRoom } from "../../src/studio/room.js";
import { routeMembers } from "../../src/studio/routing.js";
import type { Room, RoomOptions } from "../../src/studio/room-types.js";

type Turn = { threadId: string; turnId: string };
class Transport implements IAppServerClient {
  calls: { method: string; params: Record<string, unknown> }[] = [];
  turns: Turn[] = [];
  listeners = new Set<(n: ServerNotification) => void>();
  exits = new Set<() => void>();
  tool!: (call: DynamicToolCallParams) => Promise<DynamicToolCallResponse>;
  connected = false;
  closed = 0;
  onTurn?: (turn: Turn) => void;
  refuseConfig = false;
  private onStall?: () => void;
  // Synchronize cancellation with the actual RPC, independent of Windows startup time.
  stallTurns() {
    return new Promise<void>(resolve => { this.onStall = resolve; });
  }
  async start() { this.connected = true; }
  async close() { this.connected = false; this.closed++; }
  isConnected() { return this.connected; }
  onDynamicToolCall(handler: typeof this.tool) { this.tool = handler; }
  onNotification(handler: (n: ServerNotification) => void) {
    this.listeners.add(handler);
    return () => { this.listeners.delete(handler); };
  }
  onBlockedInteractiveRequest() { return () => {}; }
  onUnexpectedExit(handler: (code: number | null, signal: NodeJS.Signals | null) => void) {
    const exit = () => handler(1, null);
    this.exits.add(exit);
    return () => { this.exits.delete(exit); };
  }
  emit(n: ServerNotification) { for (const notify of this.listeners) notify(n); }
  params(method: string) { return this.calls.filter(c => c.method === method).map(c => c.params); }
  call(turn: Turn, tool: string, args: unknown, namespace: string | null = null) {
    return this.tool({ ...turn, tool, arguments: args, namespace, callId: "local-test" });
  }
  post(turn: Turn, text: string, kind = "done") {
    return this.call(turn, "post_message", { text, kind });
  }
  end({ threadId, turnId }: Turn, error?: string) {
    this.emit({ method: "turn/completed", params: { threadId, turn: {
      id: turnId, status: error ? "failed" : "completed", error: error ? { message: error } : null
    } } });
  }
  async request<T>(method: string, raw?: unknown): Promise<T> {
    const params = raw as Record<string, unknown>;
    this.calls.push({ method, params });
    if (method === "model/list") return { data: [{ id: "local-model", isDefault: true }] } as T;
    if (method === "thread/list") return { data: [] } as T;
    if (method === "config/read") {
      if (this.refuseConfig) throw new Error("untrusted-secret");
      return { config: { mcp_servers: { swarm: {}, other: {} }, plugins: { extra: {} } } } as T;
    }
    if (method === "thread/start" || method === "thread/fork") {
      return { thread: { id: "t" + this.calls.length, attachedToThreadId: params.threadId ?? null } } as T;
    }
    if (method === "turn/start") {
      const turn = { threadId: String(params.threadId), turnId: "r" + this.calls.length };
      this.turns.push(turn);
      if (this.onStall) {
        this.onStall();
        return new Promise<T>(() => {});
      }
      this.emit({ method: "turn/started", params: { threadId: turn.threadId, turn: { id: turn.turnId, status: "inProgress" } } });
      this.onTurn?.(turn);
      return { turn: { id: turn.turnId } } as T;
    }
    return {} as T;
  }
}

const member = (name: string) => ({ name, label: name, brief: "工作说明", review: false, dependsOn: [] });
describe("live Studio room", () => {
  let tmp: string;
  let opts: RoomOptions;
  let transport: Transport;
  let room: Room | undefined;
  let abort: AbortController;
  beforeEach(() => {
    // Resolve macOS /var aliases and Windows short names before comparing worker paths.
    tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "cswarm-test-"));
    abort = new AbortController();
    transport = new Transport();
    opts = {
      cwd: path.join(tmp, "项目"), profile: path.join(tmp, "profile"), signal: abort.signal, goal: "音画剪辑",
      members: [member("cut")], maxTurns: 10, appServerClient: transport
    };
    fs.mkdirSync(opts.cwd);
    fs.mkdirSync(opts.profile);
    vi.stubEnv("CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "");
    vi.stubEnv("CODEX_SWARM_WORKER_MCP_ALLOWLIST", "");
  });
  afterEach(async () => {
    await room?.close();
    room = undefined;
    vi.unstubAllEnvs();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  });

  it("preserves read-only, no-external-tools policy across native worker launch and prevents spoofed or stale calls", async () => {
    room = await openRoom(opts);
    expect(transport.params("thread/start")[0].dynamicTools).toEqual([
      expect.objectContaining({ name: "post_message" }), expect.objectContaining({ name: "read_board" })
    ]);
    for (const p of [...transport.params("thread/start"), ...transport.params("thread/fork")]) {
      expect(p).toMatchObject({ cwd: opts.cwd, approvalPolicy: "never", sandbox: "read-only", config: {
        "features.plugins": false, "features.multi_agent": false, "features.multi_agent_v2": false,
        "mcp_servers.swarm.enabled": false, "mcp_servers.other.enabled": false,
        "sandbox_workspace_write.network_access": false, web_search: "disabled"
      } });
    }
    expect(transport.params("thread/settings/update")[0].sandboxPolicy).toEqual({ type: "readOnly", networkAccess: false });
    const [cut] = transport.turns;
    for (const p of [
      transport.call(cut, "swarm", { action: "add", name: "helper" }),
      transport.call(cut, "read_board", { status: true }, "swarm"),
      transport.call(cut, "post_message", { text: "no", kind: "question", delivery: "steer" }),
      transport.call(cut, "post_message", { text: "no", kind: "done", channel: "main" }),
      transport.post({ ...cut, threadId: "impostor" }, "no"), transport.post({ ...cut, turnId: "old" }, "no")
    ]) expect((await p).success).toBe(false);
    expect((await transport.post(cut, "可交付")).success).toBe(true);
    transport.end(cut);
    expect((await transport.post(cut, "no")).success).toBe(false);
    expect(room.snapshot().messages.map(m => m.kind)).toEqual(["brief", "done"]);
    const view = room.snapshot();
    view.members[0].label = "modified";
    expect(room.snapshot().members[0].label).toBe("cut");
  });

  it("delivers user messages with real recipients, supports broadcasts and keeps the same threads", async () => {
    room = await openRoom({ ...opts, members: [member("cut"), member("sound")] });
    const [cut, sound] = transport.turns;
    transport.end(cut); transport.end(sound);
    await vi.waitFor(() => expect(room!.snapshot().members.every(m => m.state === "waiting")).toBe(true));
    await room.post("补充要求，仅记录。test@example.com 和 `@cut` 不点名。");
    expect(room.snapshot().messages.at(-1)).toMatchObject({ name: "user", targets: [] });
    await room.post("@all 核对两份素材");
    await vi.waitFor(() => expect(transport.turns).toHaveLength(4));
    expect(new Set(transport.turns.map(t => t.threadId))).toEqual(new Set([cut.threadId, sound.threadId]));
    expect(room.snapshot().messages.at(-1)?.targets.sort()).toEqual(["cut", "sound"]);
    expect(transport.params("turn/start").slice(2).every(p => JSON.stringify(p.input).includes("核对两份素材"))).toBe(true);
    expect((await transport.post(cut, "过时回合")).success).toBe(false);
    const data = await transport.call(transport.turns[2], "read_board", {});
    expect(data.success).toBe(true);
    expect(data.contentItems[0].text).toContain("补充要求");
  });

  it("keeps each member's model and effort through native forks, deferred reviews and wakeups", async () => {
    const helper = { model: "fixture-fast", effort: "low", tier: "routine" } as const;
    const review = { model: "fixture-lead", effort: "xhigh", tier: "critical" } as const;
    room = await openRoom({ ...opts, members: [{ ...member("cut"), ...helper }] });
    const [cut] = transport.turns;
    await transport.post(cut, "时间表");
    transport.end(cut);
    await vi.waitFor(() => expect(room!.snapshot().members[0].state).toBe("waiting"));
    await room.add([{ ...member("director"), review: true, dependsOn: ["cut"], ...review }]);
    const director = transport.turns[1];
    await transport.post(director, "@cut 校对片长", "question");
    transport.end(director);
    await vi.waitFor(() => expect(transport.turns).toHaveLength(3));
    expect(room.snapshot().members).toMatchObject([helper, review]);
    expect(transport.params("thread/fork").map(p => p.model)).toEqual([helper.model, review.model]);
    expect(transport.params("turn/start")).toMatchObject([
      { threadId: cut.threadId, model: helper.model, effort: helper.effort },
      { threadId: director.threadId, model: review.model, effort: review.effort },
      { threadId: cut.threadId, model: helper.model, effort: helper.effort }
    ]);
  });

  it("passes low on every turn when the model is left to the app server default", async () => {
    const members = routeMembers([member("inventory")], { mode: "balanced" });
    expect(members[0].model).toBeUndefined();
    room = await openRoom({ ...opts, members });
    const [first] = transport.turns;
    transport.end(first);
    await vi.waitFor(() => expect(room!.snapshot().members[0].state).toBe("waiting"));
    await room.post("@inventory 再整理一次");
    await vi.waitFor(() => expect(transport.turns).toHaveLength(2));
    expect(transport.params("thread/fork")).toMatchObject([{ model: "local-model" }]);
    const request = { threadId: first.threadId, model: "local-model", effort: "low" };
    expect(transport.params("turn/start")).toMatchObject([request, request]);
    expect(room.snapshot().members[0]).toMatchObject({ model: "local-model", effort: "low", tier: "routine" });
  });

  it("counts native wakeups against the same hard limit and cannot be triggered again by peer messages", async () => {
    room = await openRoom({ ...opts, members: [member("cut"), member("sound")], maxTurns: 3 });
    const [cut, sound] = transport.turns;
    transport.end(sound);
    await vi.waitFor(() => expect(room!.snapshot().members[1].state).toBe("waiting"));
    await transport.post(cut, "@sound 核对时长", "question");
    transport.end(cut);
    await vi.waitFor(() => expect(transport.turns.length).toBe(3));
    expect(transport.turns[2].threadId).toBe(sound.threadId);
    expect(room.snapshot().messages.at(-1)).toMatchObject({ name: "cut", targets: ["sound"], kind: "question" });
    await transport.post(transport.turns[2], "@cut 请继续", "question");
    await vi.waitFor(() => expect(room!.snapshot().members[0].state).toBe("stopped"));
    await expect(room.post("@all 再次派工")).rejects.toThrow("上限");
    await expect(room.add([member("extra")])).rejects.toThrow("回合");
    expect(room.snapshot()).toMatchObject({ turns: 3, maxTurns: 3, issue: expect.any(String) });
    expect(transport.turns).toHaveLength(3);
  });

  it("handles callbacks that precede turn/start, validates new members and protects the original input", async () => {
    let result: Promise<DynamicToolCallResponse> | undefined;
    transport.onTurn = t => { result = transport.post(t, "实时回复"); };
    room = await openRoom(opts);
    expect((await result)?.success).toBe(true);
    await expect(room.add([member("cut")])).rejects.toThrow("重复");
    await expect(room.add([{ ...member("sound"), dependsOn: ["ghost"] }])).rejects.toThrow("不存在");
    await expect(room.add([{ ...member("sound"), brief: "x".repeat(65537) }])).rejects.toThrow("65536");
    const review = { ...member("reviewer"), dependsOn: ["cut"], review: true, brief: "x".repeat(3000) };
    await room.add([review]);
    review.brief = "tampered";
    expect(room.snapshot().members[1].brief.length).toBe(3000);
    expect(room.snapshot().messages.filter(m => m.kind === "brief").map(m => m.targets)).toEqual([["cut"], ["reviewer"]]);
    const assigned = JSON.stringify(transport.params("turn/start").at(-1)?.input);
    expect(assigned).toContain("x".repeat(3000));
    expect(assigned).toContain(opts.goal);
    expect(assigned).not.toContain("Mandatory Top-3 Defect Gate");
    expect(transport.params("thread/start")).toHaveLength(1);
    expect(transport.params("thread/fork")).toHaveLength(2);
  });

  it("interrupts on cancellation, closes exactly once and isolates late callbacks", async () => {
    room = await openRoom(opts);
    const [cut] = transport.turns;
    abort.abort();
    await Promise.all([room.close(), room.close()]);
    await expect(room.post("@cut 测试")).rejects.toThrow("结束");
    expect(transport.params("turn/interrupt")).toEqual([cut]);
    expect(transport.params("thread/delete").map(p => p.threadId)).toEqual([cut.threadId, transport.params("thread/fork")[0].threadId]);
    expect(transport.closed).toBe(1);
    expect(transport.listeners.size + transport.exits.size).toBe(0);
    expect((await transport.post(cut, "late")).success).toBe(false);
    expect(room.snapshot().members[0].state).toBe("stopped");
    expect(fs.readdirSync(opts.cwd)).toEqual([]);
  });

  it("fails closed on invalid local configuration and does not expose provider text or retry on usage errors", async () => {
    for (const patch of [{ maxTurns: 0 }, { maxTurns: 1.5 }, { maxTurns: 129 }, { cwd: opts.profile },
      { profile: opts.cwd }, { profile: os.homedir() }, { members: [member("user")] }]) {
      await expect(openRoom({ ...opts, ...patch })).rejects.toThrow();
    }
    vi.stubEnv("CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "cut");
    await expect(openRoom(opts)).rejects.toThrow();
    vi.stubEnv("CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "");
    expect(transport.calls).toHaveLength(0);
    room = await openRoom(opts);
    transport.end(transport.turns[0], "untrusted-secret @cut");
    await vi.waitFor(() => expect(room!.snapshot().messages.some(m => m.name === "monitor")).toBe(true));
    expect(JSON.stringify(room.snapshot())).not.toContain("untrusted-secret");
    expect(transport.turns).toHaveLength(1);
  });

  it("does not leave a failed creation connected or include provider text in the error", async () => {
    transport.refuseConfig = true;
    await expect(openRoom(opts)).rejects.toThrow("无法启动成员");
    expect(transport.closed).toBe(1);
    expect(transport.turns).toHaveLength(0);
  });

  it("marks delayed wakeups working before turn/started and closes even when the RPC stalls", async () => {
    room = await openRoom(opts);
    transport.end(transport.turns[0]);
    await vi.waitFor(() => expect(room!.snapshot().members[0].state).toBe("waiting"));
    const stalled = transport.stallTurns();
    await room.post("@cut 补充片头");
    await stalled;
    expect(transport.turns).toHaveLength(2);
    expect(room.snapshot().members[0].state).toBe("working");
    await room.close();
    expect(transport.closed).toBe(1);
  });

  it("can cancel initial creation while turn/start has not returned", async () => {
    const stalled = transport.stallTurns();
    const pending = openRoom(opts);
    await Promise.race([stalled, pending]);
    expect(transport.turns).toHaveLength(1);
    abort.abort();
    await expect(pending).rejects.toThrow();
    expect(transport.closed).toBe(1);
  });

  it("retains the last deliverable needed by a later reviewer when it leaves the recent history", async () => {
    room = await openRoom(opts);
    const [first] = transport.turns;
    await transport.post(first, "完整交付");
    transport.end(first);
    for (let n = 0; n < 202; n++) await room.post("资料 " + n);
    const { messages, turns } = room.snapshot();
    expect(turns).toBe(1);
    expect(messages).toHaveLength(201);
    expect(messages[0]).toMatchObject({ text: "完整交付", kind: "done", name: "cut" });
    expect(messages.at(-1)?.text).toBe("资料 201");
  });
});
