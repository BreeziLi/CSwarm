import { z } from "zod";
import type { StudioMember } from "./types.js";
import type { EffortLevel } from "../shared/contracts.js";

export const tiers = ["critical", "standard", "routine"] as const;
export type Tier = typeof tiers[number];
export const tierLabel = { critical: "关键决策", standard: "常规执行", routine: "重复工作" };
export const modeLabel = { balanced: "均衡", economy: "精简", quality: "质量优先", inherit: "跟随会话" };
export const modelId = z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$/);
export const effortSchema = z.enum(["none", "minimal", "low", "medium", "high", "xhigh"]);
const tierSchema = z.enum(tiers);
const selection = z.object({model: modelId.optional(), effort: effortSchema.optional()}).strict();
export const memberChoice = selection.extend({tier: tierSchema.optional()});
const agentId = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/).refine(key=>key!=="constructor" && key!=="prototype");
export const routingSchema = z.object({
  mode: z.enum(["inherit", "balanced", "economy", "quality"]),
  critical: selection.optional(), standard: selection.optional(), routine: selection.optional(),
  overrides: z.record(agentId, memberChoice).refine(values=>Object.keys(values).length<=128).optional()
}).strict();
export type Routing = z.infer<typeof routingSchema>;
export const effortDefaults: Record<Routing["mode"], Partial<Record<Tier, EffortLevel>>> = {
  inherit: {},
  balanced: {critical:"high", standard:"medium", routine:"low"},
  economy: {critical:"high", standard:"low", routine:"low"},
  quality: {critical:"xhigh", standard:"high", routine:"medium"}
};
const decisions = new Set(("root coordinator planner host-lead delivery-owner lead reviewer auditor verifier skeptic " +
  "diagnosis integrate logic compat security statistician numbers evidence designer method data coverage patch").split(" "));
const repetitive = new Set("footage terms schedule sources inventory indexer transcription dedup formatter".split(" "));

type Job = Pick<StudioMember,"name"|"label"|"brief"|"review">;
export function classify(m: Job, writer?:string): {tier:Tier; reason:string} {
  if(m.name===writer || m.review || decisions.has(m.name)) return {tier:"critical",reason:"负责决策、写入或独立复核"};
  const task=m.label+" "+m.brief;
  if(/决策|架构|故障诊断|统计推断|安全审计|安全结论|授权判断|最终验收|发布审批|风险评估|关键判断|独立复核|资金审批|破坏性|\b(?:architect|decision|audit|critical|security review|release approval)\b/i.test(task))
    return {tier:"critical",reason:"需要关键判断或风险把关"};
  if(repetitive.has(m.name) || /批量(?:整理|提取|转换|校对|标记)|逐条抄录|固定格式|清单整理|文件盘点|去重|机械核对|格式转换|转写字幕|整理索引|重复(?:性)?(?:工作|任务)|\b(?:transcribe|inventory|deduplicate|reformat|batch extract)\b/i.test(task))
    return {tier:"routine",reason:"工作重复且可按规则检查"};
  return {tier:"standard",reason:"需要综合上下文完成分工"};
}

export function selectionFor(m: Job & z.infer<typeof memberChoice>, routing:Routing, writer?:string) {
  const auto=classify(m,writer);
  const override=routing.overrides?.[m.name];
  const tier=override?.tier ?? m.tier ?? auto.tier;
  const model=override?.model ?? m.model ?? routing[tier]?.model;
  const effort=override?.effort ?? m.effort ?? routing[tier]?.effort ?? effortDefaults[routing.mode][tier];
  return {tier, reason:override?.tier||m.tier?"指定任务等级":auto.reason,
    ...(model?{model}:{}), ...(effort?{effort}:{})};
}
export function routeMembers(members:StudioMember[],routing?:Routing,writer?:string):StudioMember[] {
  return members.map(m=>{
    if(!routing || routing.mode==="inherit") return {...m};
    const {reason:_,...choice}=selectionFor(m,routing,writer);
    return {...m,...choice};
  });
}

// Native agent launches have their own, per-session catalog and reasoning levels.
// Never substitute a different named model for a user's unavailable selection.
export const catalogSchema=z.array(z.object({
  id:modelId, efforts:z.array(z.string().regex(/^[a-z]{2,16}$/)).max(20),
  best:z.boolean().optional(), fast:z.boolean().optional()
}).strict()).max(160);
export type Catalog=z.infer<typeof catalogSchema>;
const workerSchema=z.object({
  id:agentId, role:z.string().max(100), task:z.string().max(4000),
  review:z.boolean().optional(), ...memberChoice.shape
}).strict();
export const assignmentSchema=z.object({
  members:z.array(workerSchema).min(1).max(128),
  models:catalogSchema.default([]), routing:routingSchema.optional(),
  writer:agentId.optional()
}).strict().refine(p=>new Set(p.members.map(m=>m.id)).size===p.members.length,{message:"成员代号重复"});
export function nativeAssignments(input: z.input<typeof assignmentSchema>, fallback:Routing={mode:"balanced"}) {
  const {members,models,routing=fallback,writer}=assignmentSchema.parse(input);
  const best=models.find(m=>m.best);
  const fast=models.find(m=>m.fast);
  return members.map(m=>{
    if(m.id==="root") return {id:m.id,tier:"critical",reason:"由当前对话主控，无法在运行中换模型",spawn:null};
    const job={...m,name:m.id,label:m.role,brief:m.task,review:!!m.review};
    const choice=selectionFor(job,routing,writer);
    if(routing.mode==="inherit") return {id:m.id,tier:choice.tier,reason:"沿用会话设置",spawn:{fork_turns:"none"}};
    const {tier,reason,model,effort}=choice;
    const selected=model?models.find(v=>v.id===model):tier==="critical"?best:
      tier==="routine" && routing.mode==="economy"?fast:routing.mode==="quality"?best:undefined;
    if(model&&!selected)return {id:m.id,tier,reason,spawn:null,issue:"本轮目录中没有指定模型 "+model};
    const explicit=routing.overrides?.[m.id]?.effort ?? m.effort ?? routing[tier]?.effort;
    const supported=selected?.efforts ?? (models.length ? [...new Set(models.flatMap(m=>m.efforts))] : undefined);
    const compatible=!supported||!effort||supported.includes(effort);
    if(explicit&&!compatible)return {id:m.id,tier,reason,spawn:null,issue:(selected?"所选模型":"本轮目录")+"不支持 "+explicit};
    const fallbackEffort=(tier==="critical"?["xhigh","high","medium"]:["low","medium","minimal"]).find(e=>supported?.includes(e));
    const applied=compatible?effort:fallbackEffort;
    const note=(!compatible?"已按实际支持范围调整思考强度":
      !selected && tier==="critical"?"未标记最高能力模型，沿用当前模型":
      !selected && tier==="routine" && routing.mode==="economy"?"没有轻量候选，改用同模型低强度":undefined);
    return {id:m.id,tier,reason,...(note?{note}:{}),spawn:{fork_turns:"none",...(selected?{model:selected.id}:{}),
      ...(applied?{reasoning_effort:applied}:{})}};
  });
}

/** Validate effective selections, including inherited tiers and automatically chosen models. */
export function routingProblem(routing:Routing, models:Catalog, group:Job[], writer?:string) {
  if (routing.mode==="inherit" || !models.length) return;
  const tierJobs=tiers.map(tier=>({id:"level-"+tier,role:tierLabel[tier],task:"",tier}));
  const probes=nativeAssignments({models,members:tierJobs,routing:{...routing,overrides:undefined}});
  const tierError=probes.findIndex(r=>r.issue);
  if(tierError>=0)return tierJobs[tierError].role+" · "+probes[tierError].issue;
  const members=group.filter(m=>m.name!=="root").map(m=>({
    id:m.name,role:m.label,task:m.brief,review:m.review
  }));
  if(!members.length)return;
  const invalid=nativeAssignments({models,members,routing,writer}).find(r=>r.issue);
  if(invalid)return "@"+invalid.id+" · "+invalid.issue;
}
