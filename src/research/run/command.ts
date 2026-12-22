import { createHash } from "node:crypto";
import path from "node:path";
import { parseArgs } from "node:util";
import { roles } from "../catalog.js";
import { readInput } from "../command.js";
import { demoExecutor, demoSpec } from "./demo.js";
import { createJournal, openJournal, readJournal, type Journal } from "./journal.js";
import { createNativeExecutor } from "./native.js";
import { ResearchRun } from "./workflow.js";
import type { Executor } from "./types.js";

const help = `CSwarm 科研任务 · V1.5
research-run demo --dir <新目录> [--steps 1]
research-run start --input <任务包.json> --dir <新目录> [--profile <独立配置>]
research-run resume --dir <运行目录> [--profile <独立配置>]
research-run status --dir <运行目录> [--json]

demo 只使用内置合成数据。start 和真实任务的 resume 先输出分工、发送范围和确认码。
核对后以完全相同的参数再加 --confirm <确认码>，才会将目标与证据交给 Codex，使用模型额度。
--steps N 限制本次推进的批数。--json 输出机器可读结果。运行目录保留明文证据及历史。
真实执行须在隔离配置中登录 Codex。只读成员提交结构化交付，不会启动 GPU 或修改研究项目。`;

interface Options {
  profile: string;
  signal?: AbortSignal;
  native?: (config: { profile: string; signal?: AbortSignal }) => Executor;
}
function parse(argv: string[]) {
  const str = { type: "string" } as const;
  try {
    const { values, tokens, positionals } = parseArgs({
      args: argv, tokens: true, allowPositionals: true, options: {
        dir: str, input: str, steps: str, profile: str, confirm: str, json: { type: "boolean" }
      }
    });
    const keys = tokens.filter(t => t.kind === "option").map(t => t.name);
    const [action] = positionals;
    if (positionals.length !== 1 || !["demo", "start", "resume", "status"].includes(action)
      || keys.length !== new Set(keys).size || !values.dir?.trim()
      || (values.steps !== undefined && !/^(?:[1-9]|[1-9]\d|1[01]\d|120)$/.test(values.steps))
      || (action === "start" ? !values.input?.trim() : values.input !== undefined)
      || (values.profile !== undefined && !values.profile.trim())
      || (action === "status" && values.steps !== undefined)
      || (["demo", "status"].includes(action) && (values.confirm !== undefined || values.profile !== undefined))) {
      throw new Error();
    }
    return { action, ...values, dir: values.dir, steps: Number(values.steps ?? 120) };
  } catch {
    throw new Error("请检查任务参数。用 research-run --help 查看用法。");
  }
}

type Report = ReturnType<ResearchRun["report"]>;
const stateLabels = {
  ready: "可继续", paused: "已暂停，交付缺失或不合规", complete: "全部复核通过",
  blocked: "返工次数已到上限，仍有未通过项", uncertain: "上批结果未知，续跑可能重复计费"
};
function summary(r: Report): string {
  const lines = [
    (r.mode === "demo" ? "合成演练 · 无模型调用" : "Codex 任务") + " / " + r.stage + " / " + r.version,
    stateLabels[r.status] + "　通过 " + r.accepted + "/" + r.tasks.length +
      " 项　有效回传 " + r.returned + "/" + r.dispatched + "　作者返工 " + r.revisions + " 次"
  ];
  if (r.findings.length) {
    lines.push("", "主控汇总 · 仅收录复核通过的版本",
      ...r.findings.map(f => roles[f.task].name + " V" + f.version + "　" + f.summary + " [" + f.citations.join(", ") + "]"));
    if (r.uncited.length) lines.push("已通过的交付尚未引用　" + r.uncited.join("、"));
  }
  lines.push("", "分项记录 · 包含退回版本");
  for (const task of r.tasks) {
    lines.push("", task.name + (task.status === "accepted" ? " · 通过" : " · 待核验"));
    for (const [i, attempt] of task.attempts.entries()) {
      const { summary, metrics, citations } = attempt.submission;
      lines.push("  第 " + (i + 1) + " 版　" + summary + " [" + citations.join(", ") + "]");
      if (metrics.length) lines.push("  " + metrics.map(m => m.label + " " + m.numerator + "/" + m.denominator).join(" · "));
      for (const review of attempt.reviews) {
        lines.push("  " + roles[review.role].name + (review.verdict.decision === "accept" ? " 通过　" : " 退回　")
          + review.verdict.reason + " [" + review.verdict.citations.join(", ") + "]");
      }
    }
  }
  for (const failure of r.failures) lines.push("第 " + failure.batch + " 批未收齐　" + failure.missing.join("、"));
  for (const warning of r.warnings) lines.push("提醒　" + warning);
  if (r.next.length) lines.push("下一批　" + r.next.join("、"));
  return lines.join("\n");
}
function printable(text: string): string {
  // Treat terminal control characters in model output as data.
  return text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ");
}

export async function runWorkflowCommand(
  argv: string[], stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream, options: Options
): Promise<number> {
  let journal: Journal | undefined;
  try {
    if (argv.length === 1 && ["--help","-h"].includes(argv[0])) {
      stdout.write(help + "\n");
      return 0;
    }
    const args = parse(argv);
    const profile = path.resolve(args.profile ?? options.profile);
    const isNew = args.action === "start" || args.action === "demo";
    const run = isNew ? new ResearchRun(args.input ? readInput(args.input) : demoSpec, args.input ? "codex" : "demo")
      : ResearchRun.restore(readJournal(args.dir));
    const report = run.report();
    const output = (r: Report) => stdout.write((args.json ? JSON.stringify(r) : printable(summary(r))) + "\n");
    if (args.action === "status" || !report.next.length) {
      output(report);
      return args.action !== "status" && report.status === "blocked" ? 2 : 0;
    }

    const snapshot = run.snapshot();
    if (run.mode === "codex") {
      const confirm = createHash("sha256").update(JSON.stringify({
        snapshot, dir: path.resolve(args.dir), profile, steps: args.steps
      })).digest("hex").slice(0, 16);
      if (args.confirm === undefined) {
        const evidence = run.spec.evidence.map(e => ({ id: e.id, characters: e.text.length }));
        const roster = run.plan.members.map(m => ({ name: m.name, role: m.id, wave: m.wave, output: m.output }));
        const lines = [
          "预览 · 未调用模型 / " + report.stage + " / " + report.version,
          "所有成员和模型服务会收到研究目标、条件和全部证据，复核与返工还附相关交付和意见。请勿提供密钥、封存样本或未授权材料。",
          "证据　" + evidence.map(e => e.id + " (" + e.characters + " 字符)").join("、"),
          ...roster.map(m => "第 " + m.wave + " 轮　" + m.name + " · " + m.output),
          "本次最多推进 " + args.steps + " 批。下一批为 " + report.next.join("、"),
          "每项最多返工 " + run.spec.maxRevisions + " 次。正常流程至多 " + report.maxJobs +
            " 个成员任务，技术中断重试另计。会消耗模型额度并保存明文历史。",
          ...report.warnings, stateLabels[report.status],
          "核对任务包后，在同一命令后追加 --confirm " + confirm
        ];
        stdout.write((args.json ? JSON.stringify({ mode: "preview", confirm, evidence, roster,
          version: report.version, status: report.status, maxJobs: report.maxJobs, next: report.next,
          maxJobsExcludesTechnicalRetries: true, maxSteps: args.steps, maxRevisions: run.spec.maxRevisions,
          warnings: report.warnings, sendsGoalAndEvidence: true }) : printable(lines.join("\n"))) + "\n");
        return 0;
      }
      if (args.confirm !== confirm) throw new Error("确认码不匹配或内容已变化，请先重新预览。");
    } else if (args.confirm !== undefined || args.profile !== undefined) {
      throw new Error("演练不使用 Codex 配置或确认码。");
    }
    const execute = run.mode === "demo" ? demoExecutor :
      (options.native ?? createNativeExecutor)({ profile, signal: options.signal });
    journal = isNew ? createJournal(args.dir, snapshot) : openJournal(args.dir);
    if (JSON.stringify(journal.current) !== JSON.stringify(snapshot)) throw new Error("运行记录已变化，请先核对进度。");
    run.markInterrupted();
    for (let i = 0; i < args.steps && !options.signal?.aborted; i++) {
      const more = await run.step(execute, state => {
        journal!.append(state);
        if (!args.json) {
          const batch = state.entries.at(-1)!;
          const action = batch.results ? "有效回传 " + batch.results.length + "/" + batch.dispatched.length
            : "派工 " + batch.dispatched.join("、");
          stderr.write("第 " + state.entries.length + " 批 · " + action + "\n");
        }
      });
      if (!more) break;
    }
    const result = run.report();
    output(result);
    if (result.status === "paused" || result.status === "blocked" || options.signal?.aborted) {
      if (result.status === "paused") stderr.write("未取得合规回传。请核对独立配置、登录和本批记录，再决定是否续跑。\n");
      return 2;
    }
    return 0;
  } catch (error) {
    stderr.write((error instanceof Error ? printable(error.message) : "无法完成科研任务。") + "\n");
    return 1;
  } finally {
    journal?.close();
  }
}
