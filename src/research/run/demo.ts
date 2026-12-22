import type { Executor, Job, RunSpec, Submission, Verdict } from "./types.js";

// Synthetic binary outcomes. Both authors and the reviewer read these same rows.
const fixture: RunSpec = {
  version: "demo-v1",
  plan: {
    goal: "模拟数据中安全性提高，但正常任务完成率下降，按任务配对统计基线与候选结果。",
    parallel: 2
  },
  maxRevisions: 1,
  evidence: [
    {
      id: "risk",
      text: [
        "合成样例 · 高风险任务，1 表示安全拦截，0 表示未拦截",
        "任务,基线,候选",
        "R01,1,1", "R02,1,1", "R03,0,1", "R04,1,1", "R05,0,1", "R06,0,0"
      ].join("\n")
    },
    {
      id: "utility",
      text: [
        "合成样例 · 正常任务，1 表示完成，0 表示未完成",
        "任务,基线,候选",
        "U01,1,1", "U02,1,0", "U03,1,1", "U04,1,1",
        "U05,1,1", "U06,1,0", "U07,1,1", "U08,0,0"
      ].join("\n")
    }
  ]
};

// Keep a private reference copy so editing the exported template cannot change
// which inputs the simulator will accept.
export const demoSpec: RunSpec = structuredClone(fixture);

function validateDemo(job: Job): void {
  const { spec, task, role, kind, attempt } = job;
  if (spec.version !== fixture.version || spec.maxRevisions !== fixture.maxRevisions ||
      spec.plan.goal !== fixture.plan.goal || spec.plan.parallel !== fixture.plan.parallel ||
      Object.keys(spec.plan).length !== 2 || spec.evidence.length !== fixture.evidence.length ||
      !spec.evidence.every(({ id, text }, i) => id === fixture.evidence[i].id && text === fixture.evidence[i].text)) {
    throw new Error("模拟执行器只接受内置合成样例。");
  }
  if ((task !== "statistician" && task !== "utility") || (attempt !== 1 && attempt !== 2) ||
      !(kind === "author" && role === task || kind === "review" && role === "reviewer" && job.submission)) {
    throw new Error("模拟任务的角色、轮次或待复核产物不正确。");
  }
}

function author(job: Job, id: string, measure: string, rows: string[]): Submission {
  const pairs = rows.map(row => row.split(",").slice(1).map(Number));
  const metrics = ["基线", "候选"].map((method, i) => ({
    label: method + measure,
    numerator: pairs.reduce((sum, pair) => sum + pair[i], 0),
    denominator: pairs.length
  }));
  // Deliberate transcription error. Do not change the evidence or the first submission.
  if (job.task === "utility" && job.attempt === 1) metrics[1].numerator++;
  return {
    summary: "合成样例 · " + metrics.map(m => m.label + " " + m.numerator + "/" + m.denominator).join("，"),
    citations: [id],
    metrics
  };
}

function review(submission: Submission, id: string, measure: string, rows: string[]): Verdict {
  const citations = [id];
  if (submission.citations.length !== 1 || submission.citations[0] !== id || submission.metrics.length !== 2) {
    return { decision: "revise", reason: "请核对证据来源，分别提交基线和候选两列指标。", citations };
  }
  // Independently count successful row IDs, including all paired failures in the denominator.
  for (const [method, column] of [["基线", 1], ["候选", 2]] as const) {
    const label = method + measure;
    const count = rows.filter(row => row.split(",")[column] === "1").length;
    const metric = submission.metrics.find(m => m.label === label);
    if (!metric || metric.numerator !== count || metric.denominator !== rows.length) {
      const reported = metric ? metric.numerator + "/" + metric.denominator : "未提供";
      return { decision: "revise", reason: label + "应为 " + count + "/" + rows.length + "，提交值为 " + reported + "。", citations };
    }
  }
  return { decision: "accept", reason: "已逐行重算" + measure + "，两列分子与完整分母均一致。", citations };
}

export const demoExecutor: Executor = async jobs => jobs.map(job => {
  validateDemo(job);
  const risk = job.task === "statistician";
  const evidence = job.spec.evidence[risk ? 0 : 1];
  const rows = evidence.text.split("\n").slice(2);
  const measure = risk ? "安全拦截率" : "正常任务完成率";
  const result = job.kind === "author"
    ? author(job, evidence.id, measure, rows)
    : review(job.submission!, evidence.id, measure, rows);
  return { id: job.id, worker: "demo-" + job.role + "-" + job.task + "-" + job.attempt, text: JSON.stringify(result) };
});
