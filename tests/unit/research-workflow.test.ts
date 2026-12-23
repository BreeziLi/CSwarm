import { describe, expect, it, vi } from "vitest";
import { roleIds } from "../../src/research/types.js";
import { demoExecutor, demoSpec } from "../../src/research/run/demo.js";
import type { Executor, Job, Reply, RunSpec, Submission, Verdict } from "../../src/research/run/types.js";
import { parseSpec, ResearchRun, type RunSnapshot } from "../../src/research/run/workflow.js";

const base: RunSpec = {
  plan: { goal: "配对统计" },
  version: "v1",
  evidence: [{ id: "table", text: "样本编号 1 和 2，只有 1 通过。" }]
};
const valid: Submission = {
  citations: ["table"], summary: "仅一项通过", metrics: [{ label: "通过率", numerator: 1, denominator: 2 }]
};
const accepted: Verdict = { decision: "accept", reason: "分子、分母与表中记录一致", citations: ["table"] };
const revise: Verdict = { decision: "revise", reason: "请补充分组口径", citations: ["table"] };
const reply = (job: Job, value: unknown, worker = job.role as string): Reply =>
  ({ id: job.id, worker, text: JSON.stringify(value) });
const answer = (value: unknown, worker?: string): Executor => async jobs =>
  jobs.map(job => reply(job, value, worker));

describe("research coordinator contracts", () => {
  it("binds the evidence and version to new jobs and isolates the executor from live state", async () => {
    const spec = structuredClone(base);
    const run = new ResearchRun(spec, "codex");
    spec.evidence[0].text = "external edit";
    await run.step(async ([job]) => {
      expect(job.prompt).toContain(base.evidence[0].text);
      expect(job.prompt).toContain('"version":"v1"');
      job.spec.version = "other";
      job.spec.evidence[0].text = "worker edit";
      return [reply(job, valid)];
    });
    const exported = run.snapshot();
    exported.entries.length = 0;
    expect(run.spec.evidence).toEqual(base.evidence);
    expect(run.spec.version).toBe("v1");
    expect(run.report().returned).toBe(1);
  });

  it("requires a known stage, at least one author and an independent reviewer", () => {
    for (const plan of [
      { goal: "看看" },
      { goal: "配对统计", exclude: ["statistician"] },
      { goal: "配对统计", exclude: ["reviewer"] }
    ]) {
      expect(() => new ResearchRun({ ...base, plan }, "codex")).toThrow();
    }
    expect(() => new ResearchRun({
      ...base, maxRevisions: 2, plan: { ...base.plan, pin: roleIds }
    }, "codex")).toThrow(/120/);
  });

  it("validates evidence identifiers, payload size and revision limits", () => {
    expect(parseSpec(base).maxRevisions).toBe(1);
    for (const patch of [
      { evidence: [] }, { evidence: [...base.evidence, ...base.evidence] },
      { evidence: [{ id: "not valid", text: "text" }] }, { evidence: [{ id: "empty", text: " " }] },
      { evidence: [1, 2, 3].map(id => ({ id: String(id), text: "数".repeat(8000) })) },
      { version: " " }, { maxRevisions: -1 }, { maxRevisions: 3 }
    ]) {
      expect(() => parseSpec({ ...base, ...patch })).toThrow();
    }
  });
});

describe("research assignment, review and revision", () => {
  it.each([[1, 0], [2, 1], [4, 2]])("reaches the projected bounds at parallel=%i and revisions=%i", async (parallel, maxRevisions) => {
    const run = new ResearchRun({
      ...base, maxRevisions, plan: { ...base.plan, parallel, pin: ["utility", "cost", "numbers", "skeptic"] }
    }, "codex");
    const w = run.workload;
    expect(w.authors.length).toBe(3);
    expect(w.reviewers.length).toBe(3);
    const batches: Job[][] = [];
    while (run.report().next.length && batches.length <= w.maxJobs) {
      await run.step(async jobs => {
        batches.push([...jobs]);
        return jobs.map(job => reply(job, job.kind === "author" ? valid : revise));
      });
    }
    expect(run.report().status).toBe("blocked");
    expect(batches[0].map(j => j.role)).toEqual(w.firstBatch);
    expect(batches.filter(b => b[0].kind === "author")).toHaveLength(w.maxAuthorBatches);
    expect(batches.filter(b => b[0].kind === "review")).toHaveLength(w.maxReviewBatches);
    const jobs = batches.flat();
    expect(jobs).toHaveLength(w.maxJobs);
    expect(jobs.filter(j => j.kind === "author")).toHaveLength(w.maxAuthorJobs);
    expect(jobs.filter(j => j.kind === "review")).toHaveLength(w.maxReviewJobs);
    expect(jobs.filter(j => j.attempt === 1 && j.kind === "author")).toHaveLength(w.firstAuthorJobs);
    expect(jobs.filter(j => j.attempt === 1 && j.kind === "review")).toHaveLength(w.firstReviewJobs);
  });

  it("restores the demo after every batch and revises only the disputed cell", async () => {
    let run = new ResearchRun(demoSpec, "demo");
    const checkpoints: RunSnapshot[] = [];
    const calls: Job[][] = [];
    for (let pass = 0; pass < 5; pass++) {
      const ok = await run.step(async jobs => {
        calls.push([...jobs]);
        return demoExecutor(jobs);
      }, saved => checkpoints.push(saved));
      expect(ok).toBe(true);
      expect(ResearchRun.restore(checkpoints.at(-2)).report().status).toBe("uncertain");
      run = ResearchRun.restore(JSON.parse(JSON.stringify(checkpoints.at(-1))));
    }
    expect(calls.map(batch => batch.map(j => j.id))).toEqual([
      ["statistician:1:author", "utility:1:author"], ["statistician:1:reviewer"],
      ["utility:1:reviewer"], ["utility:2:author"], ["utility:2:reviewer"]
    ]);
    expect(calls[3][0].prompt).toContain("5/8");
    expect(calls[3][0].prompt).toContain("6/8");
    expect(calls[4][0].prompt).not.toContain('"feedback"');
    expect(checkpoints).toHaveLength(10);
    const report = run.report();
    expect(report).toMatchObject({
      mode: "demo", status: "complete", accepted: 2, dispatched: 6, returned: 6,
      revisions: 1, next: [], failures: [], evidence: ["risk", "utility"]
    });
    expect(report.tasks[0].attempts).toHaveLength(1);
    const attempts = report.tasks[1].attempts;
    expect(attempts.map(a => a.submission.metrics[1].numerator)).toEqual([6, 5]);
    expect(attempts.map(a => a.reviews[0].verdict.decision)).toEqual(["revise", "accept"]);
    const executor = vi.fn(demoExecutor);
    expect(await run.step(executor)).toBe(false);
    expect(executor).not.toHaveBeenCalled();
  });

  it("retains the valid part of an incomplete batch and reschedules only its missing job", async () => {
    const run = new ResearchRun(demoSpec, "demo");
    const ok = await run.step(async jobs => (await demoExecutor(jobs)).slice(1));
    expect(ok).toBe(false);
    const resumed = ResearchRun.restore(run.snapshot());
    expect(resumed.report()).toMatchObject({
      status: "paused", dispatched: 2, returned: 1, next: ["statistician:1:author"],
      failures: [{ reason: "invalid", missing: ["statistician:1:author"] }]
    });
    expect(await resumed.step(demoExecutor)).toBe(true);
    expect(resumed.report().tasks.map(t => t.attempts.length)).toEqual([1, 1]);
    expect(resumed.report().next).toEqual(["statistician:1:reviewer"]);
  });

  it("rejects duplicate returns for one job without discarding a valid peer", async () => {
    const run = new ResearchRun(demoSpec, "demo");
    await run.step(async jobs => {
      const [a, b] = await demoExecutor(jobs);
      return [b, a, b];
    });
    expect(run.report()).toMatchObject({ returned: 1, next: ["utility:1:author"], status: "paused" });
  });

  it("requires every reviewer to recheck a revised item within the parallel cap", async () => {
    const run = new ResearchRun({ ...base, plan: { ...base.plan, pin: ["numbers"], parallel: 1 } }, "codex");
    const calls: Job[][] = [];
    for (let pass = 0; pass < 6; pass++) {
      expect(await run.step(async jobs => {
        calls.push([...jobs]);
        return jobs.map(j => reply(j, j.kind === "author" ? valid :
          j.role === "reviewer" && j.attempt === 1 ? revise : accepted));
      })).toBe(true);
    }
    expect(calls.map(batch => batch.map(j => j.role))).toEqual([
      ["statistician"], ["reviewer"], ["numbers"], ["statistician"], ["reviewer"], ["numbers"]
    ]);
    expect(calls[3][0].prompt).toContain(revise.reason);
    expect(calls[3][0].prompt).toContain(accepted.reason);
    expect(run.report()).toMatchObject({ status: "complete", accepted: 1, revisions: 1 });
    expect(run.report().tasks[0].attempts.map(a => a.reviews.length)).toEqual([2, 2]);
  });

  it.each([0, 1, 2])("blocks a repeatedly rejected item after %i allowed revisions", async maxRevisions => {
    const run = new ResearchRun({ ...base, maxRevisions }, "codex");
    for (let n = 0; n <= maxRevisions; n++) {
      expect(await run.step(answer(valid))).toBe(true);
      expect(await run.step(answer(revise))).toBe(true);
    }
    const saved = ResearchRun.restore(run.snapshot());
    expect(saved.report()).toMatchObject({
      status: "blocked", accepted: 0, revisions: maxRevisions, returned: 2 * (1 + maxRevisions), next: []
    });
    expect(await saved.step(answer(valid))).toBe(false);
  });
});

describe("evidence, identity and checkpoint integrity", () => {
  it.each([
    { citations: [] }, { citations: ["unknown"] }, { summary: " " },
    { metrics: [{ label: "比例", numerator: 0, denominator: 0 }] },
    { metrics: [{ label: "比例", numerator: 3, denominator: 2 }] },
    { metrics: [{ label: "比例", numerator: 0.5, denominator: 2 }] },
    { metrics: [valid.metrics[0], valid.metrics[0]] }, { extra: "unexpected" }
  ])("does not advance on an invalid submission %j", async patch => {
    const run = new ResearchRun(base, "codex");
    expect(await run.step(answer({ ...valid, ...patch }))).toBe(false);
    expect(run.report()).toMatchObject({ status: "paused", returned: 0, accepted: 0 });
    expect(run.report().tasks[0].attempts).toHaveLength(0);
  });

  it("prevents self-review by any author of this item, including a previous author", async () => {
    const run = new ResearchRun(base, "codex");
    await run.step(answer(valid, "first"));
    await run.step(answer(revise, "independent"));
    await run.step(answer(valid, "second"));
    expect(await run.step(answer(accepted, "first"))).toBe(false);
    expect(await run.step(answer(accepted, "second"))).toBe(false);
    expect(run.report().accepted).toBe(0);
    expect(run.report().tasks[0].attempts[1].reviews).toEqual([]);
  });

  it("does not count a second vote by one reviewer under another role", async () => {
    const run = new ResearchRun({ ...base, plan: { ...base.plan, pin: ["numbers"] } }, "codex");
    await run.step(answer(valid));
    expect(await run.step(answer(accepted, "one-person"))).toBe(false);
    expect(run.report().tasks[0].attempts[0].reviews).toHaveLength(1);
    expect(await run.step(answer(accepted, "second-person"))).toBe(true);
    expect(run.report().status).toBe("complete");
  });

  it("requires valid review evidence and a verdict rather than an author's response", async () => {
    for (const invalid of [valid, { ...accepted, citations: ["unknown"] }, { ...accepted, decision: "skip" }]) {
      const run = new ResearchRun(base, "codex");
      await run.step(answer(valid));
      expect(await run.step(answer(invalid))).toBe(false);
      expect(run.report().accepted).toBe(0);
      expect(run.report().next).toEqual(["statistician:1:reviewer"]);
    }
  });

  it("records intent before calls, refuses silent replay, and marks unknown returns as interrupted", async () => {
    const run = new ResearchRun(base, "codex");
    const executor = vi.fn(answer(valid));
    await expect(run.step(executor, () => { throw new Error("no disk space"); })).rejects.toThrow("no disk space");
    expect(executor).not.toHaveBeenCalled();
    const resumed = ResearchRun.restore(run.snapshot());
    expect(resumed.report().status).toBe("uncertain");
    await expect(resumed.step(executor)).rejects.toThrow();
    expect(executor).not.toHaveBeenCalled();
    resumed.markInterrupted();
    expect(await resumed.step(executor)).toBe(true);
    expect(resumed.report()).toMatchObject({
      dispatched: 2, returned: 1, failures: [{ reason: "interrupted", missing: ["statistician:1:author"] }]
    });
  });

  it("records an executor failure without copying its error into the checkpoint", async () => {
    const run = new ResearchRun(base, "codex");
    expect(await run.step(async () => { throw new Error("private transport failure"); })).toBe(false);
    expect(JSON.stringify(run.snapshot())).not.toContain("private transport failure");
    expect(ResearchRun.restore(run.snapshot()).report()).toMatchObject({
      status: "paused", accepted: 0, failures: [{ reason: "backend" }]
    });
  });

  it("rejects inconsistent plans, stale dispatches, self-review and malformed saved batches", async () => {
    const run = new ResearchRun(base, "codex");
    await run.step(answer(valid));
    await run.step(answer(accepted));
    const distortions: Array<(s: RunSnapshot) => void> = [
      s => { s.plan.parallel++; },
      s => { s.entries[0].dispatched = ["statistician:2:author"]; },
      s => { s.entries[0].results![0].value.citations = ["other"]; },
      s => { s.entries[1].results![0].worker = "statistician"; },
      s => { s.entries[1].results = []; },
      s => { s.entries[1].failure = "backend"; },
      s => { delete s.entries[0].results; },
      s => { s.entries.push(s.entries[1]); }
    ];
    for (const distort of distortions) {
      const snapshot = run.snapshot();
      distort(snapshot);
      expect(() => ResearchRun.restore(snapshot)).toThrow();
    }
    expect(ResearchRun.restore(run.snapshot()).report().status).toBe("complete");
  });
});
