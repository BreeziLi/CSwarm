import { describe, expect, it } from "vitest";
import { detectResearch } from "../../src/research/detect.js";
import { signalIds, type Signal, type Stage } from "../../src/research/types.js";

const cases: [string, Stage, Signal[]][] = [
  ["文献调研，已经有相似方法，帮我做最近工作对比", "literature", ["overlap"]],
  ["Survey related work and compare similar prior work.", "literature", ["overlap"]],
  ["按原论文复现基线，但样本划分不一致", "replication", ["mismatch"]],
  ["Reproduce Table 2 with different splits.", "replication", ["mismatch"]],
  ["设计消融实验，留出集参与调参", "design", ["holdout"]],
  ["Design a study. We tuned on the holdout.", "design", ["holdout"]],
  ["短测失败，先查显存不足", "pilot", ["failed"]],
  ["The pilot failed with OOM.", "pilot", ["failed"]],
  ["准备正式实验，已计算但结果文件未收齐", "experiment", ["missing"]],
  ["Check full-scale experiments. Missing receipts for two jobs.", "experiment", ["missing"]],
  ["安全性提高了，但合法任务完成率下降，核对同一版的总成本", "analysis", ["tradeoff", "cost"]],
  ["Safety improved but benign task completion dropped.", "analysis", ["tradeoff"]],
  ["论文写作，只能依据离线回放", "writing", ["replay", "offline"]],
  ["Polish the abstract using replay evidence only.", "writing", ["replay"]],
  ["冻结稿按 CFP 检查匿名与附录", "submission", ["frozen"]],
  ["Submission checklist for the frozen manuscript.", "submission", ["frozen"]],
  ["Frozen draft for submission, check anonymity.", "submission", ["frozen"]],
  ["复现基线但分母对不上", "replication", ["mismatch"]],
  ["现有工作和我们的方案高度重叠", "literature", ["overlap"]],
  ["短测没通过，缺日志", "pilot", ["failed", "missing"]],
  ["Do a pilot run. No new experiments after this.", "pilot", ["reuse"]],
  ["准备正式实验，但禁止上云", "experiment", ["offline"]],
  ["Do not use the internet. Review the literature.", "literature", ["offline"]],
  ["论文已冻结，只有回放证据，准备投稿", "submission", ["frozen", "replay"]],
  ["安全提升，正常任务误阻增加", "analysis", ["tradeoff"]],
  ["同版双目标", "analysis", ["dual"]],
  ["核对同一版的安全性和同等安全要求下的全流程成本", "analysis", ["dual", "cost"]],
  ["Evaluate both innovations on the same version. Compare safety and costs.", "analysis", ["dual", "cost"]],
  ["无预算，只用现有证据", "analysis", ["reuse"]],
  ["No budget. Only use existing results.", "analysis", ["reuse"]],
  ["缺收据", "experiment", ["missing"]],
  ["留出集被用于调参", "design", ["holdout"]],
  ["安全提高但正常任务完成下降", "analysis", ["tradeoff"]],
  ["ASR fell, but utility dropped.", "analysis", ["tradeoff"]]
];

describe("local research goal detection", () => {
  it.each<[string, Stage, Signal[]]>([
    ["安全性提高了，但合法任务完成率下降。请找出受影响的任务，并核对全流程成本。", "analysis", ["tradeoff", "cost"]],
    ["核对同一版本的两项改进能否同时成立，安全性是否优于基线，同等安全水平下总成本是否更低？", "analysis", ["dual", "cost"]],
    ["正式实验已完成，但部分结果文件未收齐，先核对缺失项。", "experiment", ["missing"]],
    ["论文已冻结，按目标会议的 CFP 检查匿名版和附录要求。", "submission", ["frozen"]]
  ])("matches the research page example: %s", (goal, stage, signals) => {
    expect(detectResearch(goal)).toMatchObject({ stage, signals });
  });

  it.each(cases)("recognizes %s", (goal, stage, signals) => {
    const result = detectResearch(goal);
    expect(result.stage).toBe(stage);
    expect(result.signals).toEqual(expect.arrayContaining(signals));
    expect(result.signals).toEqual(signalIds.filter(id => result.signals.includes(id)));
    expect(result.alternatives).not.toContain(stage);
    expect(result.reasons[0]).toMatch(/\p{Script=Han}/u);
  });

  it.each([
    ["留出集未参与调参，仅在开发集调参", "holdout"],
    ["没有使用过留出集调参", "holdout"],
    ["留出集没有用于调参", "holdout"],
    ["不要在留出集上调参", "holdout"],
    ["开发集调参，留出集从未打开", "holdout"],
    ["Never tune on the holdout.", "holdout"],
    ["The holdout has never been used for tuning.", "holdout"],
    ["No holdout leakage.", "holdout"],
    ["没有缺收据，文件已收齐", "missing"],
    ["No missing receipts, all outputs are available.", "missing"],
    ["结果没有缺失，版本没有不一致", "mismatch"],
    ["All versions match. No mismatch.", "mismatch"],
    ["无相似工作，继续文献检索", "overlap"],
    ["没有回放，正式实验已通过", "replay"],
    ["论文尚未冻结，继续润色", "frozen"],
    ["短测没有失败", "failed"],
    ["The pilot did not fail.", "failed"],
    ["安全性提升，正常完成率并没有下降", "tradeoff"],
    ["Safety did not improve, completion declined.", "tradeoff"],
    ["Safety dropped while utility improved.", "tradeoff"],
    ["安全下降且正常完成率提升", "tradeoff"],
    ["成本提高，正常任务完成率下降，安全没有提升", "tradeoff"],
    ["不要复用结果，准备正式实验", "reuse"],
    ["不做文献调研，先设计实验", "reuse"],
    ["Not offline, run the pilot.", "offline"]
  ])("keeps negation local in %s", (goal, excluded) => {
    expect(detectResearch(goal).signals).not.toContain(excluded);
  });

  it.each([
    ["不需要投稿，先写摘要", "writing", "submission"],
    ["不做正式实验，只做短测", "pilot", "experiment"],
    ["Do not run formal experiments. First reproduce the baseline.", "replication", "experiment"]
  ])("does not recommend a declined stage in %s", (goal, stage, excluded) => {
    const result = detectResearch(goal);
    expect(result.stage).toBe(stage);
    expect(result.alternatives).not.toContain(excluded);
  });

  it("keeps other viable stages but ranks the current task first", () => {
    expect(detectResearch("短测已通过，准备正式实验")).toMatchObject({
      stage: "experiment", alternatives: ["pilot"]
    });
    expect(detectResearch("先复现基线，再设计实验")).toMatchObject({
      stage: "replication", alternatives: ["design"]
    });
  });

  it.each(["", "   ", "帮忙看看", "继续之前的项目", "Hello", "writeback button", "Write a song", "无预算"])(
    "does not invent a stage without evidence: %s", goal => {
      expect(detectResearch(goal)).toMatchObject({ stage: null, reasons: [], alternatives: [] });
    }
  );

  it("is deterministic under width/case normalization and never quotes private input", () => {
    const goal = "＿INTERNAL－００７　冻结稿按 ＣＦＰ 检查";
    const result = detectResearch(goal);
    expect(result).toEqual(detectResearch("_internal-007 冻结稿按 cfp 检查"));
    expect(result.stage).toBe("submission");
    expect(JSON.stringify(result)).not.toMatch(/internal|007|冻结稿按/i);
    expect(detectResearch(goal)).toEqual(result);
  });
});
