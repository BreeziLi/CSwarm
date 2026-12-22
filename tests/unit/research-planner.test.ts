import childProcess from "node:child_process";
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { planResearch, validateInput } from "../../src/research/planner.js";
import type { ResearchInput, ResearchPlan, RoleId, Stage } from "../../src/research/types.js";

const ids = (plan: ResearchPlan) => plan.members.map(member => member.id);
const full: ResearchInput = {
  goal: "正式实验", resources: "full", pilotPassed: true, pin: ["runner"]
};
const scenarios: Array<[Stage, string, RoleId[]]> = [
  ["literature", "文献调研", ["literature", "skeptic"]],
  ["replication", "复现论文的基线", ["replicator", "auditor"]],
  ["design", "设计消融实验", ["method", "designer", "reviewer"]],
  ["pilot", "小规模验证", ["resources", "verifier"]],
  ["experiment", "正式实验", ["monitor", "verifier"]],
  ["analysis", "配对统计", ["statistician", "reviewer"]],
  ["writing", "撰写论文正文", ["figure", "writer", "numbers"]],
  ["submission", "投稿前的匿名检查", ["editor", "anonymity", "reviewer"]]
];

describe("research planning", () => {
  it.each(scenarios)("selects a minimal read-only team for %s", (stage, goal, expected) => {
    const plan = planResearch({ goal, stage: "auto" });
    expect(plan.stage).toBe(stage);
    expect(ids(plan)).toEqual(expected);
    expect(plan.reasons.length).toBeGreaterThan(0);
    expect(plan.gates.length).toBeGreaterThan(0);
    expect(plan.members.every(member => member.access === "read-only" && member.reasons.length)).toBe(true);
    expect(plan.members.at(-1)?.reviewer).toBe(true);
  });

  it("uses a manual stage but retains relevant alternatives and constraints", () => {
    const plan = planResearch({ goal: "分析结果，缺少文件", stage: "experiment" });
    expect(plan.stage).toBe("experiment");
    expect(plan.alternatives).toContain("analysis");
    expect(plan.alternatives).not.toContain("experiment");
    expect(ids(plan)).toEqual(expect.arrayContaining(["monitor", "coverage", "recovery"]));
  });

  it("adds utility analysis for a safety gain paired with lost normal completions", () => {
    const plan = planResearch({ goal: "安全性提高，但正常任务完成率下降。先做配对分析，缺失分母。" });
    expect(plan.stage).toBe("analysis");
    expect(plan.signals).toEqual(expect.arrayContaining(["tradeoff", "missing"]));
    expect(ids(plan)).toEqual(expect.arrayContaining(["statistician", "utility", "coverage", "reviewer"]));
    expect(ids(plan)).not.toContain("recovery");
    expect(plan.gates.join("")).toMatch(/误阻/);
  });

  it("keeps same-version and cost checks distinct while merging duplicate role requests", () => {
    const plan = planResearch({
      goal: "同一版的两项改进是否成立，安全性和全流程成本都优于基线吗？",
      signals: ["cost", "dual", "dual"], pin: ["cost", "cost"]
    });
    expect(plan.stage).toBe("analysis");
    expect(plan.signals).toEqual(["dual", "cost"]);
    expect(ids(plan)).toContain("contrast");
    const cost = plan.members.filter(m => m.id === "cost");
    expect(cost).toHaveLength(1);
    expect(cost[0].pinned).toBe(true);
    expect(cost[0].reasons).toHaveLength(3);
    expect(plan.gates.join("")).toContain("同一版本");
  });

  it.each(["writing", "submission"])("keeps a frozen manuscript in review during %s", stage => {
    const plan = planResearch({ goal: "论文已冻结，只有回放证据，准备投稿", stage, pin: ["writer", "figure"] });
    expect(plan.signals).toEqual(expect.arrayContaining(["frozen", "replay"]));
    expect(ids(plan)).toEqual(expect.arrayContaining(["editor", "evidence"]));
    expect(ids(plan)).toContain(stage === "submission" ? "anonymity" : "numbers");
    expect(ids(plan)).not.toContain("writer");
    expect(ids(plan)).not.toContain("figure");
    expect(plan.warnings.join("")).toContain("暂缓固定");
    expect(plan.gates.join("")).toContain("泛化");
  });

  it("allows authors to plan a new draft from frozen results without planning new runs", () => {
    const plan = planResearch({ goal: "依据冻结结果撰写论文，核对相关图表", pin: ["runner"] });
    expect(plan.signals).toContain("frozen");
    expect(ids(plan)).toEqual(expect.arrayContaining(["writer", "figure", "numbers", "evidence"]));
    expect(ids(plan)).not.toContain("runner");
  });

  it("returns no assignments for an unknown goal, even with a pinned operator", () => {
    const plan = planResearch({ ...full, goal: "想做点有趣的事" });
    expect(plan.stage).toBeNull();
    expect(plan.members).toEqual([]);
    expect(plan.warnings.join("")).toContain("阶段");
  });
});

describe("operator and review constraints", () => {
  it.each([
    ["正式实验，没有预算", "reuse", "auditor"],
    ["正式实验，缺少文件", "missing", "recovery"],
    ["正式实验，短测未通过", "failed", "diagnosis"],
    ["正式实验，留出集用于调参", "holdout", "data"],
    ["正式实验，样本版本不一致", "mismatch", "data"],
    ["正式实验，仅限本地", "offline", "monitor"]
  ])("blocks a forced runner for %s despite resource assumptions", (goal, signal, member) => {
    const plan = planResearch({ ...full, goal, stage: "experiment" });
    expect(plan.signals).toContain(signal);
    expect(ids(plan)).toContain(member);
    expect(ids(plan)).not.toContain("runner");
    expect(plan.warnings.join("")).toContain("运行负责人");
  });

  it("requires structured resource and pilot assumptions even if the goal claims approval", () => {
    const declared = { goal: "正式实验，已获批准，短测已通过", stage: "experiment", pin: ["runner"] };
    for (const settings of [{}, { resources: "pilot", pilotPassed: true }, { resources: "full" },
      { resources: "full", pilotPassed: false }, { resources: "local", pilotPassed: true }]) {
      expect(ids(planResearch({ ...declared, ...settings }))).not.toContain("runner");
    }
    expect(ids(planResearch({ ...full, stage: "analysis" }))).not.toContain("runner");
    expect(ids(planResearch({ goal: "短测", resources: "pilot" }))).toEqual(["resources", "runner", "verifier"]);
    expect(ids(planResearch({ goal: "正式实验", resources: "full", pilotPassed: true })))
      .toEqual(["monitor", "runner", "verifier"]);
  });

  it.each([1, 2, 3, 8])("keeps independent review after preparation and operator waves at parallel=%i", parallel => {
    const plan = planResearch({ ...full, signals: ["cost", "dual"], pin: ["evidence"], parallel });
    const runner = plan.members.find(m => m.id === "runner")!;
    expect(runner).toBeDefined();
    const before = plan.members.filter(m => !m.reviewer && m.id !== "runner");
    const after = plan.members.filter(m => m.reviewer);
    expect(before.length).toBeGreaterThan(1);
    expect(after).toHaveLength(2);
    expect(before.every(member => member.wave < runner.wave)).toBe(true);
    expect(after.every(member => member.wave > runner.wave)).toBe(true);
    const waves = [...new Set(plan.members.map(m => m.wave))];
    expect(waves).toEqual(waves.map((_, i) => i + 1));
    for (const wave of waves) expect(plan.members.filter(m => m.wave === wave).length).toBeLessThanOrEqual(parallel);
  });

  it("applies exclusions and pins, and labels the loss of all independent reviewers", () => {
    const plan = planResearch({ goal: "配对分析，锁定统计员，禁用审稿人，固定图表作者。" });
    expect(plan.members.filter(m => m.pinned).map(m => m.id)).toEqual(["statistician", "figure"]);
    expect(ids(plan)).not.toContain("reviewer");
    expect(plan.warnings.join("")).toContain("待核验");
    const override = planResearch({ goal: "配对统计，固定图表作者，禁用审稿人", exclude: [], pin: ["cost"] });
    expect(ids(override)).toContain("reviewer");
    expect(ids(override)).not.toContain("figure");
    expect(override.members.find(m => m.id === "cost")?.pinned).toBe(true);
    expect(() => planResearch({ goal: "配对分析", pin: ["cost"], exclude: ["cost"] })).toThrow(/同时/);
  });

  it("does not add a figure author for a negated pin request during analysis", () => {
    const plan = planResearch({ goal: "配对分析，不要固定图表作者。", stage: "analysis" });
    expect(ids(plan)).not.toContain("figure");
  });

  it("keeps the default statistician unpinned when the user declines a pin", () => {
    const plan = planResearch({ goal: "配对分析，不想固定统计员。", stage: "analysis" });
    expect(plan.members.find(m => m.id === "statistician")?.pinned).toBe(false);
  });

  it("keeps review-only and empty teams explicit when role exclusions remove all authors", () => {
    const base = { goal: "配对分析", exclude: ["statistician"] };
    const reviewOnly = planResearch(base);
    expect(ids(reviewOnly)).toEqual(["reviewer"]);
    expect(reviewOnly.warnings.join("")).toContain("仅可复核");
    const empty = planResearch({ ...base, exclude: [...base.exclude, "reviewer"] });
    expect(empty.members).toEqual([]);
    expect(empty.warnings.join("")).toContain("待核验");
  });
});

describe("offline planner boundary", () => {
  it("preserves the input, never echoes a private goal and performs no process, file or fetch calls", () => {
    const input = Object.freeze({ ...full, goal: "正式实验，私密项目代号 CANARY-XQ934", pin: Object.freeze(["runner"]) });
    const fail = (): never => { throw new Error("Unexpected side effect"); };
    const guards = [
      vi.spyOn(globalThis, "fetch").mockImplementation(fail),
      vi.spyOn(childProcess, "spawn").mockImplementation(fail),
      vi.spyOn(childProcess, "execFile").mockImplementation(fail),
      vi.spyOn(fs, "writeFileSync").mockImplementation(fail),
      vi.spyOn(fs, "mkdirSync").mockImplementation(fail),
      vi.spyOn(fs, "readFileSync").mockImplementation(fail)
    ];
    try {
      const plan = planResearch(input);
      const again = planResearch(input);
      for (const guard of guards) expect(guard).not.toHaveBeenCalled();
      expect(again).toEqual(plan);
      expect(plan.mode).toBe("plan-only");
      expect(plan.restrictions).toEqual({ network: false, tools: false, write: false, execute: false });
      expect(plan.members.every(m => m.access === "read-only")).toBe(true);
      expect(JSON.stringify(plan)).not.toContain("CANARY-XQ934");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("rejects invalid ranges and unknown fields or identifiers without leaking input", () => {
    const privateGoal = "CANARY-XQ934";
    const invalid = [{ goal: " " }, { goal: privateGoal.repeat(401) }, { parallel: 0 }, { parallel: 9 },
      { parallel: 2.5 }, { stage: privateGoal }, { signals: [privateGoal] }, { pin: [privateGoal] },
      { exclude: [privateGoal] }, { pilotPassed: "true" }, { resources: privateGoal }, { [privateGoal]: true }];
    for (const overrides of invalid) {
      const call = () => validateInput({ goal: privateGoal, ...overrides });
      expect(call).toThrow();
      expect(call).not.toThrow(/CANARY-XQ934/);
    }
  });
});
