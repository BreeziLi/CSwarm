import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { launchStudio } from "../../src/studio/host.js";
import { inspectPlan } from "../../src/studio/inspect.js";
import type { Conversation } from "../../src/studio/conversation.js";
import type { LoginStatus } from "../../src/studio/profile.js";
import type { Room, RoomOptions, RoomView } from "../../src/studio/room-types.js";
import type { BatchOptions, StudioMember } from "../../src/studio/types.js";

const team: StudioMember[] = [
  { name: "script", label: "编剧", brief: "完成脚本", review: false, dependsOn: [] },
  { name: "storyboard", label: "分镜", brief: "安排分镜", review: false, dependsOn: [] },
  { name: "director", label: "导演", brief: "独立核对", review: true, dependsOn: ["script", "storyboard"] }
];

function fakeRoom(opts: RoomOptions, deliver = false) {
  const view: RoomView = {
    members: opts.members.map(m => ({ ...m, state: "working", model: "fixture" })),
    messages: [], turns: opts.members.length, maxTurns: opts.maxTurns
  };
  function finish() {
    for (const member of view.members.filter(m => m.state === "working")) {
      member.state = "waiting";
      view.messages.push({ seq: view.messages.length + 1, name: member.name, kind: "done", text: "Deliver " + member.name, targets: [], at: Date.now() });
    }
  }
  if (deliver) finish();
  return {
    snapshot: () => structuredClone(view),
    close: vi.fn(async () => {}),
    post: vi.fn(async (text: string) => {
      view.messages.push({ seq: view.messages.length + 1, name: "user", kind: "decision", text, targets: [], at: Date.now() });
    }),
    add: vi.fn(async (members: StudioMember[]) => {
      view.members.push(...members.map(m => ({ ...m, state: "working" as const, model: "fixture" })));
      view.turns += members.length;
      if (deliver) finish();
    })
  } satisfies Room;
}

interface State {
  cwd: string;
  runId: string;
  login: LoginStatus;
  rooms: Array<ReturnType<Conversation["summary"]>>;
}
interface Reply { room: ReturnType<Conversation["snapshot"]>; rooms: State["rooms"] }

function doubles() {
  let status: LoginStatus = "ready";
  const rooms: ReturnType<typeof fakeRoom>[] = [];
  return {
    account: {
      status: () => status,
      check: vi.fn(() => { status = "checking"; }),
      login: vi.fn(() => { status = "pending"; }),
      close: vi.fn(),
      privateValue: "do-not-export-fixture"
    },
    setLogin: (next: LoginStatus) => { status = next; },
    openRoom: vi.fn(async (opts: RoomOptions) => {
      const active = fakeRoom(opts);
      rooms.push(active);
      return active;
    }),
    rooms,
    runner: vi.fn(async (opts: BatchOptions) => opts.jobs.map(job => ({ name: job.name, text: JSON.stringify(team) }))),
    inspect: {
      plan: inspectPlan,
      runner: vi.fn(async (opts: BatchOptions) => opts.jobs.map(job => ({ name: job.name, text: "test inventory" })))
    }
  };
}

describe("Studio chat HTTP host", () => {
  let tmp: string;
  let first: string;
  let second: string;
  let server: Awaited<ReturnType<typeof launchStudio>> | undefined;
  let dependencies: ReturnType<typeof doubles>;
  let origin: string;
  let token: string;
  let state: State;

  async function request<T = Reply>(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}) {
    const result = await fetch(origin + "/api", {
      method: "POST", headers: { origin, authorization: "Bearer " + token, "content-type": "application/json", ...headers },
      body: JSON.stringify({ cwd: state?.cwd, runId: state?.runId, ...body })
    });
    const raw = await result.text();
    expect(result.status).toBe(status);
    expect(raw).not.toContain("do-not-export-fixture");
    expect(raw).not.toContain(token);
    return JSON.parse(raw) as T;
  }
  const start = (changes: object = {}, status = 200) => request({
    action: "room-start", strategy: "fast", text: "制作短片", maxTurns: 12, confirm: true, ...changes
  }, status);
  const latest = () => request<State>({ action: "state" });

  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "swarm-chat-test-"));
    first = path.join(tmp, "项目 A");
    second = path.join(tmp, "项目 B");
    fs.mkdirSync(first);
    fs.mkdirSync(second);
    dependencies = doubles();
    server = await launchStudio({
      cwd: first, profile: path.join(tmp, "profile"), html: "<body>Studio</body>",
      ...dependencies
    });
    const url = new URL(server.url);
    origin = url.origin;
    token = url.hash.slice(1);
    state = await latest();
  });
  afterEach(async () => {
    await server?.close();
    server = undefined;
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  });

  it("gates execution on the selected delivery and independently records a changed file in the original project", async () => {
    dependencies.openRoom.mockImplementationOnce(async opts => fakeRoom(opts, true));
    const critical = { model: "fixture-lead", effort: "xhigh" };
    const { room } = await start({ routing: { mode: "balanced", critical } });
    const read = () => request({ action: "room-view", id: room.id });
    await vi.waitFor(async () => { expect((await read()).room.status).toBe("ready"); }, { timeout: 4500 });
    const final = (await read()).room.messages.at(-1)!;
    expect((await read()).room.members.find(m => m.name === final.name)).toMatchObject({
      review: true, tier: "critical", effort: critical.effort
    });
    const spec = {
      id: room.id, action: "room-apply", cwd: first, seq: final.seq, text: "保存一份脚本",
      confirm: true, allowWriter: "delivery-owner"
    };
    for (const invalid of [{ confirm: false }, { cwd: second }, { text: "" }, { seq: 0 }, { allowWriter: "worker" }]) {
      await request({ ...spec, ...invalid }, 400);
    }
    expect(dependencies.runner).not.toHaveBeenCalled();
    dependencies.runner.mockImplementationOnce(async opts => {
      expect(opts).toMatchObject({ cwd: first, writer: "delivery-owner", write: true });
      expect(opts.jobs).toHaveLength(1);
      expect(opts.jobs[0]).toMatchObject({ name: "delivery-owner", tier: "critical", ...critical });
      expect(opts.jobs[0].prompt).toContain(final.text);
      fs.writeFileSync(path.join(opts.cwd, "script.txt"), "fixture");
      return [{ name: opts.writer!, text: "saved" }];
    });
    state = await request<State>({ action: "project", text: second });
    await request(spec);
    await vi.waitFor(async () => {
      const log = (await read()).room.actions;
      expect(log[0].state).toBe("returned");
      expect(log[0].observed.join(" ")).toContain("script.txt");
    });
    expect(fs.existsSync(path.join(second, "script.txt"))).toBe(false);
    await request(spec);
    await vi.waitFor(async () => expect((await read()).room.actions[1]).toMatchObject({ state: "returned", observed: [] }));
    await request({ id: room.id, action: "room-close" });
    await request(spec, 400);
  });

  it("requires the local origin, private token, current project and explicit confirmation for every model launch", async () => {
    expect(state.login).toBe("ready");
    const invalid: Record<string, string>[] = [{ origin: "null" }, { authorization: "" }, { "content-type": "text/plain" }];
    for (const headers of invalid) {
      await request({ action: "room-start" }, 403, headers);
    }
    for (const patch of [
      { confirm: false }, { confirm: "true" }, { runId: "stale" }, { cwd: second }, { strategy: "other" },
      { maxTurns: 7 }, { maxTurns: 65 }, { maxTurns: 8.5 }, { text: " " }, { text: "z".repeat(4001) },
      { strategy: "smart", routing: { mode: "balanced", critical: { effort: "unlimited" } } }
    ]) await start(patch, 400);
    expect(dependencies.openRoom).not.toHaveBeenCalled();
    expect(dependencies.runner).not.toHaveBeenCalled();
    expect((await latest()).rooms).toEqual([]);
  });

  it("reports account changes without returning CLI output or invoking a model before login", async () => {
    dependencies.setLogin("needed");
    expect((await latest()).login).toBe("needed");
    await request({ action: "login" }, 400);
    expect(dependencies.account.login).not.toHaveBeenCalled();
    await start({}, 400);
    expect((await request<State>({ action: "check-login" })).login).toBe("checking");
    await start({}, 400);
    expect((await request<State>({ action: "login", confirm: true })).login).toBe("pending");
    await start({ strategy: "smart" }, 400);
    expect(dependencies.account.check).toHaveBeenCalledOnce();
    expect(dependencies.account.login).toHaveBeenCalledOnce();
    expect(dependencies.runner).not.toHaveBeenCalled();
    expect(dependencies.openRoom).not.toHaveBeenCalled();
    dependencies.setLogin("ready");
    await start();
    expect(dependencies.openRoom).toHaveBeenCalledOnce();
  });

  it("keeps each conversation tied to its own project and routes messages by room ID across project switches", async () => {
    const old = state;
    const one = (await start()).room;
    state = await request<State>({ action: "project", text: second });
    expect(state.cwd).toBe(second);
    expect(state.runId).not.toBe(old.runId);
    expect(state.rooms[0]).toMatchObject({ id: one.id, cwd: first });
    const two = (await start({ text: "准备一次直播" })).room;
    expect(dependencies.openRoom.mock.calls.map(([o]) => o.cwd)).toEqual([first, second]);
    expect((await latest()).rooms.map(r => r.id)).toEqual([two.id, one.id]);
    const name = one.members[0].name;
    await request({ action: "room-post", id: one.id, text: "@" + name + " 补充方案", runId: old.runId }, 400);
    await request({ action: "room-post", id: one.id, text: "@unknown 查证" }, 400);
    await request({ action: "room-post", id: "missing", text: "@all 继续" }, 400);
    await request({ action: "room-post", id: one.id, text: "@" + name + " 补充方案" });
    await request({ action: "room-post", id: two.id, text: "@all 核对素材" });
    const [a, b] = dependencies.rooms;
    expect(a.post).toHaveBeenCalledExactlyOnceWith("@" + name + " 补充方案");
    expect(b.post).toHaveBeenCalledExactlyOnceWith("@all 核对素材");
    const view = (await request({ action: "room-view", id: one.id })).room;
    expect(view.cwd).toBe(first);
    expect(view.messages).toHaveLength(1);
    await request({ action: "room-drop", id: one.id, confirm: true }, 400);
    const closed = (await request({ action: "room-close", id: one.id })).room;
    expect(closed.status).toBe("closed");
    expect(closed.messages).toEqual(view.messages);
    await request({ action: "room-post", id: one.id, text: "@all 继续" }, 400);
    await request({ action: "room-drop", id: one.id }, 400);
    await request({ action: "room-drop", id: one.id, confirm: true });
    await request({ action: "room-view", id: one.id }, 400);
    expect((await latest()).rooms.map(r => r.id)).toEqual([two.id]);
    expect(a.close).toHaveBeenCalledOnce();
    expect(b.close).not.toHaveBeenCalled();
    await server!.close();
    server = undefined;
    expect(b.close).toHaveBeenCalledOnce();
    expect(dependencies.account.close).toHaveBeenCalledOnce();
  });

  it("reserves a turn for smart planning and remembers a lazily assigned coordinator for unaddressed questions", async () => {
    const critical = { model: "fixture-lead", effort: "high" };
    const routine = { model: "fixture-fast", effort: "low" };
    const routing = { mode: "balanced", critical, routine, overrides: { storyboard: { tier: "routine" } } };
    const room = (await start({ strategy: "smart", maxTurns: 8, routing })).room;
    await vi.waitFor(() => expect(dependencies.openRoom).toHaveBeenCalledOnce());
    expect(dependencies.runner).toHaveBeenCalledOnce();
    expect(dependencies.runner.mock.calls[0][0].jobs[0]).toMatchObject({ name: "planner", ...critical });
    expect(dependencies.openRoom.mock.calls[0][0]).toMatchObject({ cwd: first, maxTurns: 7 });
    expect(dependencies.openRoom.mock.calls[0][0].members[1]).toMatchObject({ name: "storyboard", ...routine });
    const view = (await request({ action: "room-view", id: room.id })).room;
    expect(view).toMatchObject({ turns: 3, maxTurns: 8 });
    expect(view.routing).toEqual(routing);
    expect(view.members[2]).toMatchObject({ name: "director", ...critical });
    expect(view.members.map(m => m.state)).toEqual(["working", "working", "pending"]);
    await request({ action: "room-post", id: room.id, text: "现在什么进度？" });
    await request({ action: "room-post", id: room.id, text: "请先交付脚本。" });
    const active = dependencies.rooms[0];
    expect(active.add).toHaveBeenCalledOnce();
    expect(active.add.mock.calls[0][0][0]).toMatchObject({ name: "host-lead", ...critical });
    expect(active.post.mock.calls.at(-1)?.[0]).toBe("@host-lead 请先交付脚本。");
  });

  it("limits open model teams to three while permitting offline inspection with no login", async () => {
    const firstRoom = (await start()).room;
    await start();
    await start({ maxTurns: 64 });
    await start({}, 400);
    dependencies.setLogin("needed");
    const local = (await start({ strategy: "inspect", confirm: false })).room;
    await vi.waitFor(async () => {
      const view = (await request({ action: "room-view", id: local.id })).room;
      expect(view.status).toBe("ready");
      expect(view.turns).toBe(0);
    });
    expect(dependencies.inspect.runner).toHaveBeenCalled();
    expect(dependencies.runner).not.toHaveBeenCalled();
    expect(dependencies.openRoom).toHaveBeenCalledTimes(3);
    await request({ action: "room-close", id: firstRoom.id });
    dependencies.setLogin("ready");
    await start();
    expect(dependencies.openRoom).toHaveBeenCalledTimes(4);
  });

  it("retains a bounded history and requires explicit removal before admitting a seventeenth record", async () => {
    const run = () => start({ strategy: "inspect", confirm: false });
    const id = (await run()).room.id;
    for (let i=1; i<16; i++) await run();
    await start({ strategy: "inspect", confirm: false }, 400);
    await request({ action: "room-close", id });
    await request({ action: "room-drop", id, confirm: true });
    expect((await run()).rooms).toHaveLength(16);
    expect(dependencies.openRoom).not.toHaveBeenCalled();
  });
});
