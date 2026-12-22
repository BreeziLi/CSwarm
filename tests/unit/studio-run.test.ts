import { describe, expect, it } from "vitest";
import { checkPlan, StudioRun } from "../../src/studio/run.js";
import type { BatchOptions, BatchRunner, Plan, StudioMember } from "../../src/studio/types.js";

function member(name: string, dependsOn: string[] = [], review = false): StudioMember {
  return { name, label: name + " role", brief: "deliver " + name, review, dependsOn };
}

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    goal: "开发一个记账网页", concurrency: 2, write: false,
    members: [
      member("ui"), member("api"), member("build", ["ui", "api"]), member("audit", ["build"], true)
    ],
    ...overrides
  };
}

const context = { cwd: "project", profile: "profile" };
const names = (o: BatchOptions) => o.jobs.map(j => j.name);
const deliver = (o: BatchOptions) => names(o).map(name => ({ name, text: "done-" + name }));
const status = (run: StudioRun) => run.snapshot().tasks.map(t => t.status);
const attempts = (run: StudioRun) => run.snapshot().tasks.map(t => t.attempt);
const create = (runner: BatchRunner, overrides?: Partial<Plan>) => new StudioRun(plan(overrides), context, runner);

describe("StudioRun dispatch", () => {
  it("checks limits and the single non-review writer before calling a runner", () => {
    for (const bad of [
      { concurrency: 0 }, { concurrency: 9 }, { concurrency: 1.5 }, { write: true }, { writer: "ui" },
      { write: true, writer: "unknown" }, { write: true, writer: "audit" }
    ]) expect(() => checkPlan(plan(bad))).toThrow();
    expect(() => checkPlan(plan({ concurrency: 8, write: true, writer: "build" }))).not.toThrow();
  });

  it("enforces the batch size and prerequisite order independently of roster order and caller mutations", async () => {
    const original = plan({ write: true, writer: "build", members: [
      member("audit", ["build"], true), member("ui"), member("api"), member("copy"), member("build", ["ui", "api"])
    ] });
    const calls: BatchOptions[] = [];
    const run = new StudioRun(original, context, async o => {
      calls.push(o);
      return deliver(o).reverse();
    });
    original.members[0].dependsOn.length = 0;
    original.writer = "ui";
    run.snapshot().tasks[1].name = "invalid";
    await run.start();
    expect(calls.map(names)).toEqual([["ui", "api"], ["copy", "build"], ["audit"]]);
    expect(calls.every(o => o.writer === "build" && o.write && o.cwd === context.cwd)).toBe(true);
    expect(calls[1].jobs[1].inputs).toEqual([
      { name: "ui", result: "done-ui", truncated: false }, { name: "api", result: "done-api", truncated: false }
    ]);
    expect(calls[2].jobs[0].inputs?.map(j => j.name)).toEqual(["build"]);
    expect(run.snapshot().status).toBe("done");
    await expect(run.start()).rejects.toThrow();
  });

  it("marks truncated inputs, retains the full original result and keeps unrelated work private", async () => {
    const receipt = "文".repeat(12000) + "LONG_END";
    const assignments: BatchOptions[] = [];
    const run = create(async o => {
      assignments.push(o);
      return o.jobs.map(j => ({ name: j.name, text: j.name === "ui" ? receipt : "API_ONLY" }));
    }, { members: [member("ui"), member("api"), member("audit", ["ui"], true)] });
    await run.start();
    expect(run.snapshot().tasks[0].result).toEqual(receipt);
    const review = assignments[1].jobs[0];
    expect(review.inputs?.[0].truncated).toBe(true);
    expect(review.inputs?.[0].result).toHaveLength(12000);
    expect(review.prompt).not.toMatch(/API_ONLY|LONG_END/);
  });

  it("queues a pause, accepts live notes, rejects overlapping starts and ignores stale or foreign updates", async () => {
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const calls: BatchOptions[] = [];
    const run = create(async o => {
      calls.push(o);
      await hold;
      return deliver(o);
    });
    expect(() => run.pause()).toThrow();
    expect(() => run.note("too early")).toThrow();
    const active = run.start();
    expect(status(run)).toEqual(["active", "active", "waiting", "waiting"]);
    await expect(run.start()).rejects.toThrow();
    expect(() => run.redo("ui", "busy")).toThrow();
    run.note("  REVISED_SCOPE  ");
    calls[0].onMessage("ui", "on time");
    calls[0].onMessage("build", "wrong batch");
    run.pause();
    expect(run.snapshot().status).toEqual("pausing");
    expect(calls[0].notes()).toEqual(["REVISED_SCOPE"]);
    release();
    await active;
    expect(run.snapshot().status).toBe("paused");
    calls[0].onMessage("ui", "too late");
    expect(run.snapshot().events.filter(e => e.kind === "message").map(e => e.text)).toEqual(["on time"]);
    run.note("AFTER_PAUSE");
    await run.start();
    expect(calls[1].notes()).toEqual([]);
    expect(calls[1].jobs[0].prompt).toContain("REVISED_SCOPE");
    expect(calls[1].jobs[0].prompt).toContain("AFTER_PAUSE");
    expect(attempts(run)).toEqual([1, 1, 1, 1]);
  });

  it("adds a member during work or after completion and rejects invalid changes atomically", async () => {
    const calls: BatchOptions[] = [];
    const run = create(async o => { calls.push(o); return deliver(o); }, { members: [member("ui")] });
    const active = run.start();
    const addition = member("copy", ["ui"]);
    run.add(addition);
    addition.name = "edited";
    const before = run.snapshot();
    expect(() => run.add(member("ui"))).toThrow();
    expect(() => run.add(member("foo", ["bar"]))).toThrow();
    expect(run.snapshot()).toEqual(before);
    await active;
    expect(calls.map(names)).toEqual([["ui"], ["copy"]]);
    run.add(member("editor", ["ui", "copy"], true));
    expect(run.snapshot().status).toBe("paused");
    await run.start();
    expect(calls.map(names)).toEqual([["ui"], ["copy"], ["editor"]]);
    expect(calls.at(-1)?.jobs[0].prompt).toContain("done-copy");
  });

  it("limits user guidance and recent messages without losing sequence or result state", async () => {
    const run = create(async o => {
      for (let i = 0; i < 305; i++) o.onMessage("ui", String(i));
      return deliver(o);
    }, { members: [member("ui")] });
    const active = run.start();
    expect(() => run.note("   ")).toThrow();
    expect(() => run.note("x".repeat(2001))).toThrow();
    for (let i = 0; i < 20; i++) run.note("note" + i);
    expect(() => run.note("one too many")).toThrow();
    await active;
    const s = run.snapshot();
    expect(s.events).toHaveLength(300);
    expect(s.version).toBeGreaterThan(s.events.length);
    expect(s.tasks[0].result).toBe("done-ui");
  });
});

describe("StudioRun recovery and review", () => {
  it("blocks missing, ambiguous and empty responses while unrelated work proceeds, then retries only failures", async () => {
    const calls: BatchOptions[] = [];
    const run = create(async o => {
      calls.push(o);
      if (calls.length !== 1) return deliver(o);
      return [
        { name: "ui", text: "one" }, { name: "ui", text: "two" }, { name: "api", text: "  " },
        { name: "copy", text: "kept" }, { name: "unknown", text: "ignored" }
      ];
    }, { concurrency: 4, members: [
      member("ui"), member("api"), member("missing"), member("copy"),
      member("ui-check", ["ui"], true), member("proof", ["copy"], true)
    ] });
    await run.start();
    expect(run.snapshot().status).toBe("blocked");
    expect(status(run)).toEqual(["failed", "failed", "failed", "done", "waiting", "done"]);
    expect(() => run.redo("ui-check", "no delivery")).toThrow();
    await run.start();
    expect(calls.map(names)).toEqual([["ui", "api", "missing", "copy"], ["proof"], ["ui", "api", "missing"], ["ui-check"]]);
    expect(run.snapshot().status).toBe("done");
    expect(run.snapshot().tasks[3].result).toBe("kept");
  });

  it("records a thrown batch error, retains completed upstream work and recovers on explicit retry", async () => {
    let count = 0;
    const run = create(async o => {
      if (++count === 2) throw new Error("fixture unavailable");
      return deliver(o);
    });
    await run.start();
    expect(run.snapshot().tasks[2].error).toContain("fixture unavailable");
    expect(status(run)).toEqual(["done", "done", "failed", "waiting"]);
    await run.start();
    expect(attempts(run)).toEqual([1, 1, 2, 1]);
    expect(run.snapshot().tasks[2].error).toBeUndefined();
  });

  it("cancels an active batch, discards late replies and prevents new work", async () => {
    const calls: BatchOptions[] = [];
    let began!: () => void;
    const building = new Promise<void>(resolve => { began = resolve; });
    const run = create(async o => {
      calls.push(o);
      if (names(o).includes("build")) await new Promise<void>(resolve => {
        o.signal.addEventListener("abort", () => resolve(), { once: true });
        began();
      });
      return deliver(o);
    });
    const active = run.start();
    await building;
    expect(status(run)).toContain("active");
    run.stop();
    expect(run.snapshot().status).toBe("stopping");
    run.stop();
    await active;
    expect(run.snapshot().status).toBe("stopped");
    expect(status(run)).toEqual(["done", "done", "failed", "waiting"]);
    expect(run.snapshot().tasks[2].result).toBe("");
    expect(calls[1].signal.aborted).toBe(true);
    await expect(run.start()).rejects.toThrow();
    expect(() => run.redo("ui", "again")).toThrow();
    expect(() => run.add(member("new"))).toThrow();
  });

  it("does not retry an unrelated failure during a manual revision", async () => {
    const batches: string[][] = [];
    const run = create(async o => {
      batches.push(names(o));
      if (batches.length === 1) return [{ name: "ui", text: "layout" }, { name: "api", error: "no access" }];
      return deliver(o);
    });
    await run.start();
    await run.redo("ui", "adjust margins");
    expect(batches).toEqual([["ui", "api"], ["ui"]]);
    expect(run.snapshot().status).toBe("blocked");
    expect(run.snapshot().tasks[1].error).toBe("no access");
    await run.start();
    expect(attempts(run)).toEqual([2, 2, 1, 1]);
  });

  it("carries an unverified file warning into review and clears it when the writer resubmits", async () => {
    const reviews: BatchOptions[] = [];
    const run = create(async o => {
      if (names(o).includes("audit")) reviews.push(o);
      if (!reviews.length && names(o).includes("build")) return [{ name: "build", text: "saved", warning: "UNVERIFIED_FILE" }];
      return deliver(o);
    }, { write: true, writer: "build" });
    await run.start();
    expect(run.snapshot().tasks[2].warning).toBe("UNVERIFIED_FILE");
    expect(reviews[0].jobs[0].prompt).toContain("UNVERIFIED_FILE");
    await run.redo("build", "verify file");
    expect(run.snapshot().tasks[2].warning).toBeUndefined();
    expect(reviews[1].jobs[0].prompt).not.toContain("UNVERIFIED_FILE");
  });

  it("propagates manual revision through all descendants, reuses siblings and preserves earlier evidence", async () => {
    const calls: BatchOptions[] = [];
    const run = create(async o => {
      calls.push(o);
      return names(o).map(name => ({ name, text: name + "-v" + calls.length }));
    });
    await run.start();
    expect(() => run.redo("ui", "  ")).toThrow();
    await run.redo("ui", "CORRECT_AMOUNT");
    expect(calls.slice(3).map(names)).toEqual([["ui"], ["build"], ["audit"]]);
    expect(calls[3].jobs[0].prompt).toContain("CORRECT_AMOUNT");
    expect(calls[3].jobs[0].prompt).toContain("ui-v1");
    expect(calls[4].jobs[0].prompt).toContain("api-v1");
    expect(calls[4].jobs[0].prompt).toContain("ui-v4");
    expect(calls[4].jobs[0].prompt).not.toContain("ui-v1");
    expect(run.snapshot().events.filter(e => e.kind === "result" && e.name === "ui").map(e => e.text)).toEqual(["ui-v1", "ui-v4"]);
  });

  it("permits one automatic return to a direct dependency, then waits for a human decision", async () => {
    const run = create(async o => names(o).map(name => ({
      name, text: name === "audit" ? "[[RETURN:build]]\nMismatch" : "ok"
    })), { autoRevise: true });
    await run.start();
    expect(run.snapshot().status).toBe("blocked");
    expect(run.snapshot().autoUsed).toBe(true);
    expect(attempts(run)).toEqual([1, 1, 2, 2]);
    await run.start();
    expect(attempts(run)).toEqual([1, 1, 2, 2]);
  });

  it("will not initiate automatic work without consent or for an unrelated target", async () => {
    for (const [autoRevise, target] of [[false, "build"], [true, "ui"]] as const) {
      const run = create(async o => names(o).map(name => ({
        name, text: name === "audit" ? "[[RETURN:" + target + "]]\nRecheck" : "ok"
      })), { autoRevise });
      await run.start();
      expect(run.snapshot().status).toBe("blocked");
      expect(run.snapshot().autoUsed).toBe(false);
      expect(attempts(run)).toEqual([1, 1, 1, 1]);
    }
  });

  it("blocks incomplete or ambiguous return directives without spending an automatic retry", async () => {
    for (const directive of ["[[RETURN:]]", "[[RETURN:build", "[[RETURN:build]] trailing text"]) {
      const run = create(async o => names(o).map(name => ({
        name, text: name === "audit" ? directive : "ok"
      })), { autoRevise: true });
      await run.start();
      expect(run.snapshot().status).toBe("blocked");
      expect(run.snapshot().autoUsed).toBe(false);
      expect(attempts(run)).toEqual([1, 1, 1, 1]);
    }
  });
});
