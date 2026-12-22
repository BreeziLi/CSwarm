import fs from "node:fs";
import { parseArgs, TextDecoder } from "node:util";
import { roles, signals, stages } from "./catalog.js";
import { planResearch } from "./planner.js";
import type { ResearchPlan } from "./types.js";

const HELP = `科研组队建议 / Research team planner
只读、离线。仅建议分工，不启动成员、模型或实验，不检查资源，不写入文件。
Read-only and offline. No agents, model calls, experiments, resource checks or file writes.

codex-swarm research "研究目标" [options]
codex-swarm research --input plan.json [options]
codex-swarm research --catalog [--json]

  --stage ID            研究阶段，默认自动判断 / Stage (default auto)
  --signals ID,ID       补充需要关注的情况 / Additional signals
  --pin ID,ID           保留指定角色 / Include roles
  --exclude ID,ID       排除指定角色 / Exclude roles
  --parallel N          每批 1–8 人，默认 3 / Roles per wave (default 3)
  --resources LEVEL     资源假设 / Planning assumption (local, pilot, full)
  --pilot-passed        声明已通过短测 / Assume pilot passed
  --input FILE          本地 UTF-8 JSON 对象，最多 64 KiB / Local UTF-8 JSON object, up to 64 KiB
  --catalog             列出阶段、情况和角色编号 / List stages, signals and role IDs
  --json                输出 JSON / Print JSON
  -h, --help            显示本帮助 / Show this help

文件示例 / Example input
  {"goal":"核对配对结果","stage":"analysis","signals":["missing"],"pin":["cost"],"pilotPassed":false}
命令行可覆盖文件中的同名设置。资源选项不授予运行权限。
CLI arguments override file fields. Resource options grant no execution rights.`;

const STRING = { type: "string" } as const;
const FLAG = { type: "boolean" } as const;
const OPTIONS = {
  stage: STRING, signals: STRING, pin: STRING, exclude: STRING, parallel: STRING,
  resources: STRING, "pilot-passed": FLAG, input: STRING, catalog: FLAG, json: FLAG,
  help: { type: "boolean", short: "h" }
} as const;

function parseCommand(args: string[]) {
  try {
    const parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true, tokens: true });
    const names = parsed.tokens.filter(t => t.kind === "option").map(t => t.name);
    if (new Set(names).size === names.length && parsed.positionals.length <= 1) return parsed;
  } catch {
    // Node's diagnostics may include private argument values.
  }
  throw new Error("参数未知、重复或格式不正确。请用 research --help 查看用法。");
}

export function readInput(file: string): Record<string, unknown> {
  try {
    if (/^[\\/]{2}/.test(file)) throw new Error();
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Neither a filesystem error nor a JSON parse error should echo the input.
  }
  throw new Error("--input 仅接受不超过 64 KiB 的本地普通文件，内容须为 UTF-8 JSON 对象。");
}

function catalogText(): string {
  return [
    "科研组队目录 · 只读",
    "阶段  --stage",
    ...Object.entries(stages).map(([id, stage]) => `  ${id}  ${stage.name}`),
    "补充情况  --signals",
    ...Object.entries(signals).map(([id, signal]) => `  ${id}  ${signal.name}`),
    "角色  --pin / --exclude",
    ...Object.entries(roles).map(([id, role]) => `  ${id}  ${role.name} · ${role.task}`)
  ].join("\n");
}

function planText(plan: ResearchPlan): string {
  const lines = [
    "科研组队建议 · 只读预览，未启动成员或实验",
    `阶段  ${plan.stageName}${plan.stage ? ` (--stage ${plan.stage})` : ""}`,
    ...plan.reasons.map(reason => `  ${reason}`)
  ];
  if (plan.alternatives.length) {
    lines.push("可用 --stage 指定 " + plan.alternatives.map(id => `${stages[id].name} (${id})`).join("、"));
  }
  if (plan.signals.length) lines.push("关注  " + plan.signals.map(id => signals[id].name).join("、"));
  for (const warning of plan.warnings) lines.push(`提醒  ${warning}`);
  for (const gate of plan.gates) lines.push(`推进条件  ${gate}`);
  if (plan.members.length) lines.push(`\n建议 ${plan.members.length} 人，每批最多 ${plan.parallel} 人`);
  let wave: number | undefined;
  for (const member of plan.members.toSorted((a, b) => a.wave - b.wave)) {
    if (member.wave !== wave) {
      wave = member.wave;
      lines.push(`\n第 ${wave} 批`);
    }
    lines.push(
      `${member.name} (${member.id})${member.pinned ? " · 已指定" : ""}  ${member.task}`,
      `  理由  ${member.reasons.join("、")}`,
      `  交付  ${member.output}`,
      `  验收  ${member.check}`
    );
  }
  return lines.join("\n");
}

export function runResearchCommand(
  argv: string[], stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream
): number {
  try {
    const { positionals, values } = parseCommand(argv);
    const [goal] = positionals;
    if (values.help || values.catalog) {
      const allowed = values.help ? ["help"] : ["catalog", "json"];
      if (positionals.length || Object.keys(values).some(key => !allowed.includes(key))) {
        throw new Error("请单独使用 research --help 或 research --catalog [--json]。");
      }
      stdout.write((values.help ? HELP : values.json ? JSON.stringify({ stages, signals, roles }) : catalogText()) + "\n");
      return 0;
    }
    const raw: Record<string, unknown> = values.input === undefined ? {} : readInput(values.input);
    if (goal !== undefined) raw.goal = goal;
    if (typeof raw.goal !== "string" || !raw.goal.trim()) {
      throw new Error("请提供研究目标，或用 --input 指定包含 goal 的 JSON 文件。");
    }
    for (const key of ["stage", "resources"] as const) {
      if (values[key] !== undefined) raw[key] = values[key];
    }
    for (const key of ["signals", "pin", "exclude"] as const) {
      if (values[key] !== undefined) raw[key] = values[key].split(",").map(value => value.trim());
    }
    if (values.parallel !== undefined) {
      if (!/^[1-8]$/.test(values.parallel)) throw new Error("--parallel 须为 1 至 8 的整数。");
      raw.parallel = Number(values.parallel);
    }
    if (values["pilot-passed"]) raw.pilotPassed = true;
    const plan = planResearch(raw);
    stdout.write((values.json ? JSON.stringify(plan) : planText(plan)) + "\n");
    return 0;
  } catch (error) {
    stderr.write((error instanceof Error ? error.message : "无法生成科研组队建议。") + "\n");
    return 1;
  }
}
