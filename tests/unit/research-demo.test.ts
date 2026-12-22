import { describe, expect, it } from "vitest";
import { planResearch } from "../../src/research/planner.js";
import { demoExecutor, demoSpec } from "../../src/research/run/demo.js";
import type { Job, RunSpec, Submission } from "../../src/research/run/types.js";

function assignment(task: "statistician" | "utility", attempt = 1, submission?: Submission): Job {
  const kind = submission ? "review" : "author";
  return {
    id: [kind, task, attempt].join("-"), role: submission ? "reviewer" : task, kind,
    task, attempt, submission, prompt: "", spec: structuredClone(demoSpec)
  };
}

describe("offline paired-table simulation", () => {
  it("automatically selects two authors and a subsequent independent review", () => {
    const plan = planResearch(demoSpec.plan);
    expect(plan.stage).toBe("analysis");
    expect(plan.members.map(m => [m.id, m.wave])).toEqual([
      ["statistician", 1], ["utility", 1], ["reviewer", 2]
    ]);
    expect(demoSpec.evidence.every(e => e.text.includes("合成样例"))).toBe(true);
  });

  it("recalculates the fixed pairs and requests only one revision while retaining the first report", async () => {
    const jobs = [assignment("statistician"), assignment("utility")];
    const original = structuredClone(jobs);
    const first = await demoExecutor(jobs);
    expect(first.map(reply => reply.id)).toEqual(jobs.map(job => job.id));
    const [risk, utility]: Submission[] = first.map(reply => JSON.parse(reply.text));
    expect(risk.metrics.map(m => [m.numerator, m.denominator])).toEqual([[3, 6], [5, 6]]);
    expect(utility.metrics.map(m => [m.numerator, m.denominator])).toEqual([[7, 8], [6, 8]]);
    const reviews = await demoExecutor([
      assignment("statistician", 1, risk), assignment("utility", 1, utility)
    ]);
    expect(JSON.parse(reviews[0].text)).toMatchObject({ decision: "accept", citations: ["risk"] });
    expect(JSON.parse(reviews[1].text)).toMatchObject({
      decision: "revise", citations: ["utility"], reason: expect.stringMatching(/5\/8.*6\/8/)
    });
    const [retry] = await demoExecutor([assignment("utility", 2)]);
    const corrected: Submission = JSON.parse(retry.text);
    expect(corrected.metrics.map(m => [m.numerator, m.denominator])).toEqual([[7, 8], [5, 8]]);
    const [final] = await demoExecutor([assignment("utility", 2, corrected)]);
    expect(JSON.parse(final.text).decision).toBe("accept");
    expect(utility.metrics[1].numerator).toBe(6);
    expect(jobs).toEqual(original);
    expect(new Set([...first, ...reviews, retry, final].map(reply => reply.worker)).size).toBe(6);
  });

  it("reviews actual metrics and evidence even on a retry", async () => {
    const [reply] = await demoExecutor([assignment("utility", 2)]);
    const correct: Submission = JSON.parse(reply.text);
    const errors = [
      { ...correct, citations: ["risk"] },
      { ...correct, metrics: correct.metrics.slice(1) },
      { ...correct, metrics: correct.metrics.map(m => ({ ...m, denominator: 7 })) },
      { ...correct, metrics: correct.metrics.map(m => ({ ...m, numerator: 0 })) }
    ];
    for (const report of errors) {
      const [verdict] = await demoExecutor([assignment("utility", 2, report)]);
      expect(JSON.parse(verdict.text).decision).toBe("revise");
    }
  });

  it.each<[(spec: RunSpec) => void]>([
    [spec => { spec.version = "other"; }],
    [spec => { spec.evidence[1].text = "private data"; }],
    [spec => { spec.evidence.reverse(); }],
    [spec => { spec.plan.goal = "private question"; }],
    [spec => { spec.plan.pin = ["cost"]; }]
  ])("rejects user-provided data instead of simulating results", async change => {
    const job = assignment("statistician");
    change(job.spec);
    await expect(demoExecutor([job])).rejects.toThrow("只接受内置合成样例");
  });

  it("prevents a mismatched author and missing review submission", async () => {
    const job = assignment("statistician");
    await expect(demoExecutor([{ ...job, role: "utility" }])).rejects.toThrow("角色");
    await expect(demoExecutor([{ ...job, role: "reviewer", kind: "review" }])).rejects.toThrow("产物");
  });
});
