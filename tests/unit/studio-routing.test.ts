import { describe, expect, it } from "vitest";
import { assignmentSchema, classify, nativeAssignments, routeMembers, routingProblem, routingSchema, selectionFor } from "../../src/studio/routing.js";
import { validatePlan } from "../../src/studio/planner.js";

const member = (name = "worker", brief = "编写初稿") => ({ name, label: "成员", brief, review: false, dependsOn: [] });
const worker = (id: string, task = "编写初稿") => ({ id, role: "成员", task });
const models = [
  { id: "strong", efforts: ["high", "xhigh"], best: true },
  { id: "small", efforts: ["low", "medium"], fast: true }
];

describe("studio routing", () => {
  it("classifies repetitive, ordinary and consequential work, including writers and reviewers", () => {
    expect(classify(member("worker", "批量整理文件")).tier).toBe("routine");
    expect(classify(member()).tier).toBe("standard");
    expect(classify(member("worker", "批量整理并进行安全审计")).tier).toBe("critical");
    expect(classify(member("writer"), "writer").tier).toBe("critical");
    expect(classify({ ...member("footage"), review: true }).tier).toBe("critical");
  });

  it("resolves member override, member selection and tier settings in order", () => {
    const job = { ...member(), model: "member-model", effort: "medium" as const, tier: "routine" as const };
    const routing = { mode: "balanced" as const, routine: { model: "tier-model", effort: "low" as const },
      overrides: { worker: { tier: "critical" as const, model: "override-model", effort: "high" as const } } };
    expect(selectionFor(job, routing)).toMatchObject({ tier: "critical", model: "override-model", effort: "high" });
    expect(selectionFor(job, { ...routing, overrides: {} })).toMatchObject({ tier: "routine", model: "member-model", effort: "medium" });
    expect(selectionFor(member("footage"), routing)).toMatchObject({ tier: "routine", model: "tier-model", effort: "low" });
  });

  it("preserves legacy members and inheritance, while routing copies for active modes", () => {
    const original = [member("footage")];
    expect(routeMembers(original)).toEqual(original);
    expect(routeMembers(original, { mode: "inherit" })).toEqual(original);
    expect(routeMembers(original, { mode: "economy" })[0]).toMatchObject({ tier: "routine", effort: "low" });
    expect(original[0]).not.toHaveProperty("tier");
    expect(() => validatePlan("目标", original)).not.toThrow();
    expect(() => validatePlan("目标", [{ ...original[0], tier: "routine", effort: "low", model: "small" }])).not.toThrow();
  });

  it("uses native catalog choices without changing the coordinator", () => {
    const result = nativeAssignments({ members: [worker("root"), worker("reviewer"), worker("footage")], models, routing: { mode: "economy" } });
    expect(result[0]).toMatchObject({ id: "root", spawn: null });
    expect(result[1]).toMatchObject({ spawn: { model: "strong", reasoning_effort: "high" } });
    expect(result[2]).toMatchObject({ spawn: { model: "small", reasoning_effort: "low" } });
    expect(nativeAssignments({ members: [worker("worker")], models, routing: { mode: "inherit" } })[0].spawn).toEqual({ fork_turns: "none" });
  });

  it("handles absent catalog entries and unsupported effort explicitly", () => {
    const input = { members: [worker("footage")], routing: { mode: "economy" as const } };
    expect(nativeAssignments(input)[0].spawn).toMatchObject({ reasoning_effort: "low" });
    expect(nativeAssignments({ ...input, models, routing: { mode: "economy", overrides: { footage: { model: "missing" } } } })[0]).toMatchObject({ spawn: null, issue: expect.any(String) });
    expect(nativeAssignments({ ...input, models, routing: { mode: "economy", overrides: { footage: { model: "small", effort: "xhigh" } } } })[0]).toMatchObject({ spawn: null, issue: expect.any(String) });
    expect(nativeAssignments({ members: [worker("reviewer")], models: [{ id: "limited", efforts: ["medium"], best: true }], routing: { mode: "balanced" } })[0].spawn).toMatchObject({ model: "limited", reasoning_effort: "medium" });
  });

  it("validates the merged per-member policy before the UI can save it", () => {
    const group=[member("footage")];
    expect(routingProblem({mode:"economy", routine:{effort:"high"}},models,group)).toContain("重复工作");
    expect(routingProblem({mode:"balanced",routine:{model:"small"},
      overrides:{footage:{effort:"high"}}},models,group)).toContain("@footage");
    expect(routingProblem({mode:"balanced",routine:{effort:"none"}},models,group)).toContain("none");
    expect(routingProblem({mode:"economy"},models,group)).toBeUndefined();
  });

  it("rejects invalid boundaries and duplicate members", () => {
    expect(routingSchema.safeParse({ mode: "unknown" }).success).toBe(false);
    expect(routingSchema.safeParse({ mode: "balanced", routine: { model: "bad model" } }).success).toBe(false);
    expect(routingSchema.safeParse({ mode: "balanced", routine: { effort: "extreme" } }).success).toBe(false);
    expect(assignmentSchema.safeParse({ members: [] }).success).toBe(false);
    expect(assignmentSchema.safeParse({ members: [worker("same"), worker("same")] }).success).toBe(false);
    expect(assignmentSchema.safeParse({ members: [worker("Bad ID")] }).success).toBe(false);
    expect(() => validatePlan("目标", [member(), member()])).toThrow();
  });
});
