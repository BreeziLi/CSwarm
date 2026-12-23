import { planGoal } from "./planner.js";
import { planResearch } from "../research/planner.js";
import { loadRouting, readStudioFile } from "./preferences.js";
import { catalogSchema, nativeAssignments, routeMembers } from "./routing.js";
import { z } from "zod";
import { nativePost, receipts } from "./receipts.js";

const rosterSchema=z.object({
  members:z.array(z.object({
    id:z.string(),role:z.string(),task:z.string(),status:z.string(),
    review:z.boolean().optional(),dependsOn:z.array(z.string()).default([])
  })).max(129),
  models:catalogSchema.optional(), writer:z.string().optional(),completed:z.boolean().optional()
}).refine(s=>new Set(s.members.map(m=>m.id)).size===s.members.length,"成员代号重复");

// Optional, single-input helper packaged with the user-level Codex skill.
async function main() {
  const [mode, status] = process.argv.slice(2);
  if (mode && !["--route","--settings","--pending","--report"].includes(mode)) throw Error("可使用 --route、--pending、--report 或 --settings。");
  if (status && !status.endsWith(".json")) throw Error("需要本队状态文件路径。");
  if (mode==="--report") {
    if (!status) throw Error("请提供本队状态文件。");
    const input = JSON.parse(readStudioFile(status,256000).data.toString("utf8"));
    const {members} = rosterSchema.parse(input);
    const events = z.array(z.object({
      by:z.string(),to:z.array(z.string()).optional(),kind:z.string().optional(),
      at:z.number().optional(),text:z.string()
    }).passthrough()).parse(input.events);
    const roster = members.map(m=>({name:m.id,review:m.review}));
    process.stdout.write(JSON.stringify(receipts(events.map(nativePost),roster).summary)+"\n");
    return;
  }
  const routing = loadRouting(status);
  if (mode==="--settings") {
    process.stdout.write(JSON.stringify(routing)+"\n");
    return;
  }
  // Reuse the private roster and catalog without copying them into each prompt.
  if (mode==="--pending") {
    if(!status) throw Error("请提供本队状态文件。");
    const snapshot=rosterSchema.parse(JSON.parse(readStudioFile(status,256000).data.toString("utf8")));
    const ready=new Set(snapshot.members.filter(m=>m.status==="done").map(m=>m.id));
    const pending=snapshot.members.filter(m=>!snapshot.completed&&m.id!=="root"&&m.status==="pending"&&
      m.dependsOn.every(d=>ready.has(d)))
      // Snapshot tier/model/effort describe a previous choice, never a new override.
      .map(({id,role,task,review})=>({id,role,task,review}));
    const routes=pending.length?nativeAssignments({models:snapshot.models,members:pending,writer:snapshot.writer},routing):[];
    process.stdout.write(JSON.stringify(routes)+"\n");
    return;
  }
  process.stdin.setEncoding("utf8");
  let input = "";
  for await (const part of process.stdin) {
    input += part;
    if (input.length > (mode==="--route"?256000:4096)) throw new Error("分工输入过长。");
  }
  if (mode==="--route") {
    const packet = JSON.parse(input.replace(/^\uFEFF/,""));
    process.stdout.write(JSON.stringify(nativeAssignments(packet,routing))+"\n");
    return;
  }
  const goal = input.trim().replace(/^[$/]cswarm\s+/i, "").trim();
  const team = planGoal(goal);
  const stage = team.template === "research" ? planResearch({ goal }).stage : undefined;
  const open = new Set<string>();
  const batches: string[][] = [];
  while (open.size < team.members.length) {
    const ready = team.members.filter(m => !open.has(m.name) && m.dependsOn.every(n => open.has(n))).map(m => m.name);
    if (!ready.length) throw new Error("分工无法继续，请检查依赖。");
    batches.push(ready);
    for (const name of ready) open.add(name);
  }
  process.stdout.write(JSON.stringify({ template: team.template, stage, batches, members: routeMembers(team.members,routing), mode:routing.mode }) + "\n");
}
main().catch(e => {
  process.stderr.write((e instanceof Error ? e.message : "无法组队。") + "\n");
  process.exitCode = 1;
});
