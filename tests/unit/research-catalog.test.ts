import { describe, expect, it } from "vitest";
import { roles, signals, stages } from "../../src/research/catalog.js";
import { roleIds, signalIds, stageIds } from "../../src/research/types.js";

describe("research role catalog", () => {
  it("covers all declared ids with distinct, complete Chinese role descriptions", () => {
    expect(Object.keys(roles).sort()).toEqual([...roleIds].sort());
    expect(Object.keys(stages).sort()).toEqual([...stageIds].sort());
    expect(Object.keys(signals).sort()).toEqual([...signalIds].sort());
    expect(new Set(roleIds.map(id => roles[id].name)).size).toBe(roleIds.length);
    for (const id of roleIds) {
      const { name, task, output, check } = roles[id];
      expect(new Set([task, output, check]).size).toBe(3);
      for (const field of [name, task, output, check]) expect(field).toMatch(/\p{Script=Han}/u);
    }
  });

  it.each(stageIds)("keeps %s small with one independent reviewer and no implicit runner", id => {
    const { name, members, gate } = stages[id];
    expect(name).toMatch(/\p{Script=Han}/u);
    expect(gate).toMatch(/\p{Script=Han}/u);
    expect([2, 3]).toContain(members.length);
    expect(new Set(members).size).toBe(members.length);
    expect(members.filter(member => roles[member].reviewer)).toHaveLength(1);
    expect(members).not.toContain("runner");
  });

  it("keeps supplemental roles relevant and leaves resource decisions to the planner", () => {
    for (const id of signalIds) {
      const { members, name, advice } = signals[id];
      expect(name).toMatch(/\p{Script=Han}/u);
      expect(advice).toMatch(/\p{Script=Han}/u);
      expect(members).not.toContain("runner");
      expect(new Set(members).size).toBe(members.length);
      for (const member of members) expect(roleIds).toContain(member);
    }
    expect(signals.offline.members).toEqual([]);
    expect(signals.overlap.members).toEqual(["contrast"]);
    expect(signals.missing.members).toEqual(["coverage", "recovery"]);
    expect(signals.cost.members).toEqual(["cost"]);
    expect(signalIds.filter(id => !signals[id].blocksRun)).toEqual(["dual", "cost", "overlap"]);
  });

  it("preserves same-version, utility and frozen-manuscript evidence requirements", () => {
    expect(signals.dual.members).toContain("cost");
    expect(signals.dual.advice).toContain("同一版本");
    expect(roles.cost.check).toContain("安全");
    expect(signals.tradeoff.members).toEqual(["utility"]);
    expect(roles.utility.task).toContain("误阻");
    expect(signals.frozen.members).toContain("evidence");
    expect(signals.replay.advice).toContain("泛化");
    expect(signals.holdout.advice).toContain("留出");
    expect(roles.coverage.check).toContain("分母");
    expect(roles.monitor.check).toContain("计费");
  });
});
