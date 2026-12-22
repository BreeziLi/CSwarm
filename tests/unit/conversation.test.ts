import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Conversation, type ConversationOptions } from "../../src/studio/conversation.js";
import type { Room, RoomFactory, RoomView } from "../../src/studio/room-types.js";
import type { BatchRunner, StudioMember } from "../../src/studio/types.js";

const proposal: StudioMember[] = [
  { name: "cut", label: "剪辑", brief: "整理时间线", review: false, dependsOn: [] },
  { name: "music", label: "配乐", brief: "对齐节拍", review: false, dependsOn: [] },
  { name: "editor", label: "终审", brief: "检查音画同步", review: true, dependsOn: ["cut", "music"] }
];
const chats: Conversation[] = [];
const memberNames = (group: StudioMember[]) => group.map(m => m.name);
const tick = () => vi.advanceTimersByTimeAsync(500);

function fixture() {
  const view: RoomView = { members: [], messages: [], turns: 0, maxTurns: 8 };
  function publish(name: string, text: string, kind = "done") {
    view.messages.push({ name, kind, text, seq: view.messages.length + 1, at: Date.now(), targets: [] });
  }
  function park(name: string, text: string, kind = "done") {
    const member = view.members.find(m => m.name === name);
    if (!member) throw new Error("Not yet active: " + name);
    member.state = "waiting";
    publish(name, text, kind);
  }
  function spawn(group: StudioMember[]) {
    for (const m of group) view.members.push({ ...m, state: "working", model: "fixture" });
    view.turns += group.length;
  }
  const room = {
    snapshot: () => structuredClone(view),
    post: vi.fn(async (text: string) => publish("user", text, "decision")),
    add: vi.fn(async (group: StudioMember[]) => spawn(group)),
    close: vi.fn(async () => {})
  } satisfies Room;
  const open = vi.fn<RoomFactory>(async opts => {
    view.maxTurns = opts.maxTurns;
    spawn(opts.members);
    return room;
  });
  const runner = vi.fn<BatchRunner>(async () => [{ name: "planner", text: JSON.stringify(proposal) }]);
  const inspect = {
    plan: { goal: "本地体检", members: [proposal[0]], concurrency: 1, write: false },
    runner: vi.fn<BatchRunner>(async () => [{ name: "cut", text: "LOCAL_ONLY" }])
  };
  const create = (overrides: Partial<ConversationOptions> = {}) => {
    const chat = new Conversation({
      cwd: "fixture-project", profile: "fixture-profile", goal: "准备一条 15 秒短片",
      strategy: "fast", maxTurns: 8, open, runner, inspect, ...overrides
    });
    chats.push(chat);
    return chat;
  };
  return { view, room, open, runner, inspect, create, park };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(async () => {
  try {
    await Promise.all(chats.splice(0).map(chat => chat.close()));
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

describe("Studio conversation", () => {
  it("starts only independent roles, then hands the latest results to the editor and final reviewer once", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    expect(f.runner).not.toHaveBeenCalled();
    expect(memberNames(f.open.mock.calls[0][0].members)).toEqual(["script", "shots"]);
    expect(chat.snapshot().members.map(m => m.state)).toEqual(["working", "working", "pending", "pending"]);
    f.park("script", "SCRIPT_V1");
    await tick();
    expect(f.room.add).not.toHaveBeenCalled();
    f.park("script", "SCRIPT_V2");
    f.park("shots", "SHOT_LIST");
    await tick();
    const [cut] = f.room.add.mock.calls[0][0];
    expect(cut.name).toBe("cut");
    expect(cut.brief).toContain("SCRIPT_V2");
    expect(cut.brief).toContain("SHOT_LIST");
    expect(cut.brief).not.toContain("SCRIPT_V1");
    f.park("cut", "TIMELINE");
    await tick();
    expect(f.room.add.mock.calls[1][0]).toMatchObject([
      { name: "reviewer", review: true, brief: expect.stringContaining("TIMELINE") }
    ]);
    f.park("reviewer", "REVIEWED");
    await tick();
    expect(f.room.add).toHaveBeenCalledTimes(2);
    expect(chat.summary()).toMatchObject({ id: chat.id, status: "ready", strategy: "fast", head: 5 });
  });

  it("charges one read-only planning turn and reserves the remaining turns for the approved smart team", async () => {
    const f = fixture();
    const chat = f.create({ strategy: "smart" });
    await tick();
    expect(f.runner).toHaveBeenCalledTimes(1);
    expect(f.runner.mock.calls[0][0]).toMatchObject({ write: false, jobs: [{ name: "planner", review: true }] });
    expect(f.open.mock.calls[0][0].maxTurns).toBe(7);
    expect(memberNames(f.view.members)).toEqual(["cut", "music"]);
    expect(chat.snapshot()).toMatchObject({ turns: 3, maxTurns: 8 });
    const long = "A".repeat(20000) + "PRIVATE_TAIL";
    f.park("cut", long);
    f.park("music", "CUE");
    await tick();
    const [review] = f.room.add.mock.calls[0][0];
    expect(review.brief).toContain("CUE");
    expect(review.brief).toContain("截断");
    expect(review.brief).not.toContain("PRIVATE_TAIL");
    expect(chat.snapshot().messages[0].text).toBe(long);
  });

  it("forwards @mentions only to active names and never creates a host for an addressed request", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    await chat.send(" @script 修改开场 ");
    await chat.send("@all 核对时长");
    await expect(chat.send("@reviewer 开始终审")).rejects.toThrow();
    await expect(chat.send("@unknown 不存在")).rejects.toThrow();
    await expect(chat.send(" ")).rejects.toThrow();
    expect(f.room.post.mock.calls).toEqual([["@script 修改开场"], ["@all 核对时长"]]);
    expect(f.room.add).not.toHaveBeenCalled();
  });

  it("routes a member embedded in Chinese text to that member without an extra host turn", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    await chat.send("请@script修改开场，@shots更新分镜");
    await expect(chat.send("请@reviewer先看看")).rejects.toThrow();
    expect(f.room.post.mock.calls).toEqual([["请@script修改开场，@shots更新分镜"]]);
    expect(f.room.add).not.toHaveBeenCalled();
  });

  it.each(["请看 notes@script.example", "请检查 ` @script ` 这段代码", "核对 @openai/codex 的用法"])(
    "addresses the host for a non-mention in %s", async text => {
      const f = fixture();
      const chat = f.create();
      await tick();
      await chat.send(text);
      expect(f.room.post.mock.calls).toEqual([[text]]);
      expect(f.room.add.mock.calls[0][0]).toMatchObject([{ name: "host-lead" }]);
    }
  );

  it("creates the conversation host lazily, serializes concurrent creation and reuses it on follow-ups", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    const first = chat.send("进度如何？");
    await expect(chat.send("同时追问")).rejects.toThrow();
    await first;
    expect(f.room.add.mock.calls[0][0]).toMatchObject([
      { name: "host-lead", brief: expect.stringContaining("进度如何？") }
    ]);
    await chat.send("遇到哪些问题？");
    expect(f.room.post.mock.calls).toEqual([["进度如何？"], ["@host-lead 遇到哪些问题？"]]);
    expect(f.room.add).toHaveBeenCalledTimes(1);
    expect(chat.snapshot().members.filter(m => m.name === "host-lead")).toHaveLength(1);
  });

  it("lets a failed host creation be retried without retaining an unstarted participant", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    f.room.add.mockRejectedValueOnce(new Error("offline"));
    await expect(chat.send("请汇总")).rejects.toThrow("offline");
    expect(memberNames(chat.snapshot().members)).not.toContain("host-lead");
    await chat.send("请汇总");
    expect(memberNames(chat.snapshot().members)).toContain("host-lead");
    expect(f.room.add).toHaveBeenCalledTimes(2);
  });

  it("does not schedule a downstream worker on a stale done before a newer question or blocker", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    f.park("script", "DRAFT");
    f.park("script", "QUESTION", "question");
    f.park("shots", "SHOTS");
    chat.snapshot();
    await vi.advanceTimersByTimeAsync(13000);
    expect(chat.snapshot().status).toBe("attention");
    f.park("script", "MISSING", "blocker");
    await tick();
    expect(chat.snapshot().status).toBe("blocked");
    expect(f.room.add).not.toHaveBeenCalled();
    f.park("script", "REVISED");
    await tick();
    expect(f.room.add.mock.calls[0][0][0].brief).toContain("REVISED");
  });

  it("reports a failed handoff and avoids repeating the same add operation on the timer", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    f.room.add.mockRejectedValueOnce(new Error("handoff failed"));
    f.park("script", "SCRIPT");
    f.park("shots", "SHOTS");
    await vi.advanceTimersByTimeAsync(2500);
    expect(chat.snapshot()).toMatchObject({ status: "blocked", issue: "handoff failed" });
    expect(f.room.add).toHaveBeenCalledTimes(1);
  });

  it("blocks a smart plan assigning the reserved host identity before any room is created", async () => {
    const f = fixture();
    const team = [...proposal.slice(0, 2), { ...proposal[2], name: "host-lead" }];
    f.runner.mockResolvedValueOnce([{ name: "planner", text: JSON.stringify(team) }]);
    const chat = f.create({ strategy: "smart" });
    await tick();
    expect(chat.snapshot()).toMatchObject({ status: "blocked", turns: 1, canPost: false });
    expect(f.open).not.toHaveBeenCalled();
  });

  it("advertises a quiet turn without generating model work and refuses a new turn at the budget limit", async () => {
    const f = fixture();
    const chat = f.create();
    await vi.advanceTimersByTimeAsync(91000);
    expect(chat.snapshot()).toMatchObject({ quiet: true, status: "working" });
    f.park("script", "SCRIPT");
    f.park("shots", "SHOTS");
    f.view.turns = f.view.maxTurns;
    await tick();
    expect(chat.snapshot()).toMatchObject({ quiet: false, canPost: false, status: "limit" });
    await expect(chat.send("@script 再改一版")).rejects.toThrow();
    expect(f.room.add).not.toHaveBeenCalled();
    expect(f.room.post).not.toHaveBeenCalled();
  });

  it("freezes visible history when closing and cannot schedule, receive, or send after close", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    f.park("script", "KEPT");
    await Promise.all([chat.close(), chat.close()]);
    f.park("shots", "LATE");
    await tick();
    const snapshot = chat.snapshot();
    expect(snapshot).toMatchObject({ status: "closed", canPost: false, messages: [{ text: "KEPT" }] });
    expect(snapshot.members.every(m => m.state === "stopped")).toBe(true);
    expect(f.open.mock.calls[0][0].signal?.aborted).toBe(true);
    expect(f.room.close).toHaveBeenCalledTimes(1);
    expect(f.room.add).not.toHaveBeenCalled();
    await expect(chat.send("@script 继续")).rejects.toThrow();
  });

  it("closes a room still opening and never arms its scheduler", async () => {
    const f = fixture();
    const chat = f.create();
    await chat.close();
    await tick();
    expect(chat.summary().status).toBe("closed");
    expect(f.room.close).toHaveBeenCalledTimes(1);
    expect(f.room.add).not.toHaveBeenCalled();
  });

  it("stops during a first follow-up before a delayed user post can start another agent", async () => {
    const f = fixture();
    const chat = f.create();
    await tick();
    let release!: () => void;
    f.room.post.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const sending = chat.send("还差什么？");
    const stopping = chat.close();
    release();
    await Promise.all([sending, stopping]);
    expect(chat.snapshot().status).toBe("closed");
    expect(f.room.add).not.toHaveBeenCalled();
    expect(f.room.close).toHaveBeenCalledTimes(1);
  });

  it("keeps local inspection independent of both the model planner and live room", async () => {
    const f = fixture();
    const chat = f.create({ strategy: "inspect" });
    await tick();
    expect(chat.snapshot()).toMatchObject({ status: "ready", canPost: false, turns: 0, maxTurns: 0 });
    expect(chat.snapshot().messages.some(m => m.kind === "done" && m.text === "LOCAL_ONLY")).toBe(true);
    expect(f.inspect.runner).toHaveBeenCalledTimes(1);
    expect(f.runner).not.toHaveBeenCalled();
    expect(f.open).not.toHaveBeenCalled();
  });
});
