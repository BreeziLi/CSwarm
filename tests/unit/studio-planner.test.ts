import { describe, expect, it } from "vitest";
import { planGoal, templates, validatePlan } from "../../src/studio/planner.js";
import type { StudioMember } from "../../src/studio/types.js";
import { validateLogicalMemberName } from "../../src/shared/constants.js";

const roster = (goal: string) => planGoal(goal).members.map(m => m.name);

describe("studio project planning", () => {
  it.each(templates)("gives $id parallel work and a final reviewer", ({ id, example }) => {
    const plan = planGoal(example);
    expect(plan.template).toBe(id);
    expect(plan.members.length).toBeGreaterThanOrEqual(3);
    expect(plan.members.length).toBeLessThanOrEqual(5);
    expect(plan.members.filter(m => !m.dependsOn.length).length).toBeGreaterThanOrEqual(2);
    expect(plan.members.at(-1)).toMatchObject({ review: true, dependsOn: plan.members.slice(0, -1).map(m => m.name) });
    for (const m of plan.members) {
      expect(m.brief.length).toBeLessThanOrEqual(220);
      validateLogicalMemberName(m.name);
    }
    expect(planGoal(example, "auto")).toEqual(plan);
    plan.members[0].dependsOn.push("cycle");
    expect(planGoal(example, id).members[0].dependsOn).toEqual([]);
  });

  it.each([
    ["给科研项目做一支视频", "video", "shots"],
    ["开发一个视频剪辑软件", "code", "core"],
    ["设计一张论文海报", "design", "prepress"],
    ["根据论文写一篇科普文章", "writing", "draft"],
    ["Review the code", "code", "logic"],
    ["Fix the crash", "code", "patch"],
    ["Optimize performance of the CLI", "code", "benchmark"],
    ["Make an animation with music", "video", "motion"],
    ["从现有素材剪辑并配音", "video", "footage"],
    ["Prepare for a Python exam", "study", "schedule"],
    ["Help me with my programming homework", "study", "cases"],
    ["Create a UI prototype", "design", "ux"],
    ["Translate the release notes", "writing", "terms"],
    ["Prepare a slide presentation", "writing", "slides"],
    ["Plan an event", "general", "agenda"],
    ["设想一台可以在沙滩行走的机械装置", "general", "solution"]
  ])("matches %s", (goal, template, role) => {
    expect(planGoal(goal).template).toBe(template);
    expect(roster(goal)).toContain(role);
  });

  it.each([
    ["文献调研", "literature"], ["复现论文基线", "replicator"], ["设计消融实验", "designer"],
    ["小规模实验", "resources"], ["正式实验", "monitor"], ["配对分析", "statistician"],
    ["写论文正文", "writer"], ["投稿前检查匿名版", "anonymity"]
  ])("preserves research specialization for %s", (goal, role) => {
    const { members } = planGoal(goal);
    expect(members.map(m => m.name)).toContain(role);
    expect(members.filter(m => !m.dependsOn.length).length).toBeGreaterThanOrEqual(2);
    expect(members.map(m => m.name)).not.toContain("runner");
  });

  it("preserves blockers, frozen drafts and study-specific signals", () => {
    expect(roster("配对分析安全性提高但正常任务完成率下降，缺失分母")).toEqual(expect.arrayContaining(["utility", "coverage"]));
    expect(roster("论文已冻结，核对图表，固定论文作者")).not.toContain("writer");
    expect(roster("短测失败，先查显存不足")).toContain("diagnosis");
  });
  it("allows manual choices and rejects unknown templates", () => {
    expect(planGoal("写一篇文章", "video").template).toBe("video");
    expect(() => planGoal("任务", "constructor")).toThrow(/项目类型/);
    expect(() => planGoal("  ")).toThrow(/目标/);
    expect(() => planGoal("x".repeat(4001))).toThrow(/4000/);
  });
});

describe("custom studio plans", () => {
  const m: StudioMember = { name: "alice", label: "主笔", brief: "写作", review: false, dependsOn: [] };
  const n = { ...m, name: "bob", dependsOn: ["alice"] };
  it("accepts 1–10 members, including forward references", () => {
    validatePlan("goal", [m]);
    validatePlan("goal", [n, m]);
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...m, name: "role-" + i }));
    validatePlan("goal", ten);
    expect(() => validatePlan("goal", [...ten, m])).toThrow();
    expect(() => validatePlan("goal", [])).toThrow();
  });
  it("rejects invalid graphs", () => {
    expect(() => validatePlan("goal", [n])).toThrow(/不存在/);
    expect(() => validatePlan("goal", [m, m])).toThrow(/重复/);
    expect(() => validatePlan("goal", [m, { ...n, dependsOn: ["alice", "alice"] }])).toThrow(/重复/);
    expect(() => validatePlan("goal", [{ ...m, dependsOn: ["bob"] }, n])).toThrow(/循环/);
    expect(() => validatePlan("goal", [{ ...m, dependsOn: ["alice"] }])).toThrow(/循环/);
  });
  it("protects reserved identities, device names and input shape", () => {
    for (const name of ["main", "user", "system", "here", "all", "coordinator", "coordinator-1", "constructor", "__proto__", "prototype", "a/b", "com1", "nul", "a".repeat(25)]) {
      expect(() => validatePlan("goal", [{ ...m, name }])).toThrow(/代号/);
    }
    for (const invalid of [{ label: " " }, { brief: "" }, { review: "false" }, { dependsOn: {} }, { shell: true }, { brief: "x".repeat(2001) }]) {
      expect(() => validatePlan("goal", [{ ...m, ...invalid } as StudioMember])).toThrow();
    }
  });
});
