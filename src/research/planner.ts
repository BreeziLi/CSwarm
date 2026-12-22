import { z } from "zod";
import { roles, signals, stages } from "./catalog.js";
import { detectResearch, manuscriptFrozen } from "./detect.js";
import { roleIds, signalIds, stageIds, type PlannedRole, type ResearchInput,
  type ResearchPlan, type RoleId, type Signal } from "./types.js";

const inputSchema = z.object({
  goal: z.string().trim().min(1).max(4000),
  stage: z.enum(["auto", ...stageIds]).optional(),
  signals: z.array(z.enum(signalIds)).max(signalIds.length).optional(),
  pin: z.array(z.enum(roleIds)).max(roleIds.length).optional(),
  exclude: z.array(z.enum(roleIds)).max(roleIds.length).optional(),
  parallel: z.number().int().min(1).max(8).optional(),
  resources: z.enum(["local", "pilot", "full"]).optional(),
  pilotPassed: z.boolean().optional()
}).strict();

export function validateInput(raw: unknown): ResearchInput {
  const result = inputSchema.safeParse(raw);
  if (!result.success) {
    const messages: Record<string, string> = {
      goal: "研究目标须为 1 至 4000 个字符。",
      parallel: "并发人数须为 1 至 8 的整数。",
      resources: "资源条件请选择 local、pilot 或 full。",
      pilotPassed: "短测结果须为布尔值。",
      stage: "请选择有效的研究阶段。",
      signals: "请检查研究情况列表。",
      pin: "请检查固定角色列表。",
      exclude: "请检查排除角色列表。"
    };
    const field = result.error.issues[0]?.path[0];
    throw new Error(typeof field === "string" && Object.hasOwn(messages, field)
      ? messages[field] : "组队输入格式不正确或包含未知字段。");
  }
  if (result.data.pin?.some(id => result.data.exclude?.includes(id))) {
    throw new Error("同一角色不能同时固定和排除。");
  }
  return result.data;
}

// Recognize only explicit preference phrases. Never infer approval or budget from the goal.
export function rolePreferences(goal: string, include: boolean): RoleId[] {
  const aliases: Partial<Record<RoleId, string[]>> = {
    statistician: ["统计专家", "统计员"], cost: ["全流程成本核算员", "成本核算员"],
    reviewer: ["独立审稿人", "审稿人"], figure: ["图表作者"]
  };
  const action = include ? "(?:固定|锁定|保留)" : "(?:排除|移除|不要|禁用)";
  const phrase = new RegExp("(?<!不|不要|不想|不必|不要再|无需|不再|取消|不用|别)" + action + "\\s*(?:一名|一个)?\\s*([^，,。；;、\\n]{1,48}(?:、[^，,。；;\\n]{1,32})?)", "gu");
  const names = [...goal.matchAll(phrase)].flatMap(match =>
    match[1].split(/(?:和|与|、)\s*(?:一名|一个)?/u).map(name => name.trim()));
  return roleIds.filter(id => [roles[id].name, ...(aliases[id] ?? [])].some(name => names.includes(name)));
}

/** Pure, deterministic planning shared by the offline page and the CLI. */
export function planResearch(raw: unknown): ResearchPlan {
  const input = validateInput(raw);
  const detected = detectResearch(input.goal);
  const manual = input.stage && input.stage !== "auto" ? input.stage : null;
  const stage = manual ?? detected.stage;
  const selected = new Set<Signal>([...detected.signals, ...input.signals ?? []]);
  const conditions = signalIds.filter(id => selected.has(id));
  const parallel = input.parallel ?? 3;
  const plan: ResearchPlan = {
    mode: "plan-only", stage, stageName: stage ? stages[stage].name : "阶段待确认",
    reasons: manual ? ["按手动选择的阶段分工"] : detected.reasons,
    alternatives: stageIds.filter(id => id !== stage && (id === detected.stage || detected.alternatives.includes(id))),
    signals: conditions, parallel, members: [], warnings: [], gates: conditions.map(id => signals[id].advice),
    restrictions: { network: false, tools: false, write: false, execute: false }
  };
  const { warnings, gates, members } = plan;
  if (!stage) {
    warnings.push("暂时无法判断研究阶段。请补充目标或手动选择阶段，再安排分工。");
    return plan;
  }
  const spec = stages[stage];
  gates.push(spec.gate);
  const candidates = new Map<RoleId, string[]>();
  const add = (id: RoleId, reason: string) => {
    const reasons = candidates.get(id) ?? [];
    if (!reasons.includes(reason)) reasons.push(reason);
    candidates.set(id, reasons);
  };
  const frozen = manuscriptFrozen(input.goal) || !!input.signals?.includes("frozen");
  // A frozen draft gets a read-only evidence audit even when the user chooses writing.
  const frozenWriter = (id: RoleId) => frozen && (id === "writer" || id === "figure");
  for (const id of spec.members) {
    if (!frozenWriter(id)) add(id, spec.name);
  }
  if (stage === "writing" && frozen) add("editor", "核对冻结稿");
  for (const flag of conditions) {
    for (const id of signals[flag].members) {
      if (id === "recovery" && stage !== "experiment" && stage !== "pilot") continue;
      add(id, signals[flag].name);
    }
  }

  const excluded = new Set(input.exclude ?? rolePreferences(input.goal, false));
  const pinned = new Set(input.pin ?? rolePreferences(input.goal, true));
  const isExperiment = stage === "pilot" || stage === "experiment";
  const blocking = conditions.filter(flag => signals[flag].blocksRun);
  const budgetReady = input.resources === "full" || (stage === "pilot" && input.resources === "pilot");
  const needsPilot = stage === "experiment" && !input.pilotPassed;
  const canPlanRun = isExperiment && budgetReady && !needsPilot && !blocking.length;
  if (isExperiment) {
    if (!budgetReady) warnings.push(stage === "pilot" ? "未声明短测资源，只做准备。" : "未声明正式实验资源，不安排运行负责人。");
    if (needsPilot) warnings.push("缺少通过短测的记录，暂缓正式实验。");
    if (blocking.length) warnings.push("先处理" + blocking.map(flag => signals[flag].name).join("、") + "，暂缓新增实验。");
    if (canPlanRun) add("runner", stage === "pilot" ? "仅规划首批短测" : "按短测结果规划正式批次");
    gates.push("资源条件只用于拟定分工。实际开跑前另行确认任务归属、预算、时限与 GPU 状态。");
  }
  for (const id of pinned) {
    if ((id === "runner" && !canPlanRun) || frozenWriter(id)) {
      warnings.push("当前条件不允许安排" + roles[id].name + "，已暂缓固定请求。");
    } else {
      add(id, "手动固定");
    }
  }
  const authors: PlannedRole[] = [], operators: PlannedRole[] = [], reviewers: PlannedRole[] = [];
  for (const [id, reasons] of candidates) {
    const role = roles[id];
    if (excluded.has(id)) {
      warnings.push("已排除" + role.name + "，请另行覆盖“" + role.output + "”。");
      continue;
    }
    const group = role.reviewer ? reviewers : id === "runner" ? operators : authors;
    group.push({ ...role, id, reasons, pinned: pinned.has(id), wave: 0, access: "read-only" });
  }
  if (!authors.length && !operators.length) warnings.push("当前没有负责准备产物的成员，仅可复核已有材料。");
  if (!reviewers.length) warnings.push("缺少独立复核者，结论须标记为待核验。");

  // Never collapse independent review into the production wave, even at parallel=1.
  let wave = 0;
  for (const group of [authors, operators, reviewers]) {
    for (let i = 0; i < group.length; i++) {
      if (i % parallel === 0) wave++;
      members.push({ ...group[i], wave });
    }
  }
  return plan;
}
