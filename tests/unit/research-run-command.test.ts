import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../../src/cli.js";
import { runWorkflowCommand } from "../../src/research/run/command.js";
import { demoExecutor, demoSpec } from "../../src/research/run/demo.js";
import type { Executor } from "../../src/research/run/types.js";
import { openJournal, readJournal } from "../../src/research/run/journal.js";
import { ResearchRun } from "../../src/research/run/workflow.js";

let root: string, dir: string, file: string;
beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-task-cli-")));
  dir = path.join(root, "任务 1");
  file = path.join(root, "spec.json");
  fs.writeFileSync(file, JSON.stringify(demoSpec));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

async function cli(args: string[], native?: () => Executor) {
  const stdout = new PassThrough(), stderr = new PassThrough();
  const argv = [...args, "--dir", dir, "--json"];
  const code = native ? await runWorkflowCommand(argv, stdout, stderr, { native, profile: root }) :
    await runCli(["research-run", ...argv], { stdout, stderr, swarmHome: root });
  const output = String(stdout.read() ?? "");
  return { code, output, json: output ? JSON.parse(output) : null, err: String(stderr.read() ?? "") };
}

describe("research-run command", () => {
  it("distinguishes first-pass and whole-run work from step and billing limits", async () => {
    const stdout = new PassThrough(), native = vi.fn(() => demoExecutor);
    const code = await runWorkflowCommand(["start", "--input", file, "--dir", dir, "--steps", "1"],
      stdout, new PassThrough(), { native, profile: root });
    expect(code).toBe(0);
    const output = String(stdout.read());
    expect(output).toContain("作者提交 2 项，每项由 1 人复核，共 2 次复核");
    expect(output).toContain("全程最多提交 4 次（2 批），复核 4 次（4 批）");
    expect(output).toContain("至多 8 个成员任务，不含失败或中断重试");
    expect(output).toContain("不是请求或计费上限");
    expect(output).toContain("本次最多推进 1 批");
    expect(native).not.toHaveBeenCalled();
  });

  it("reopens the demo after the sole rejection and only reruns the affected item", async () => {
    const first = await cli(["demo", "--steps", "3"]);
    expect(first.json).toMatchObject({ mode: "demo", accepted: 1, next: ["utility:2:author"] });
    expect(first.json.findings.map((item: { task: string }) => item.task)).toEqual(["statistician"]);
    expect(first.json.uncited).toEqual(["utility"]);
    expect((await cli(["demo"])).code).toBe(1);
    expect((await cli(["status"])).json).toEqual(first.json);
    const end = await cli(["resume"]);
    expect(end.json).toMatchObject({ status: "complete", revisions: 1, accepted: 2, dispatched: 6 });
    expect(end.json.tasks.map((t: { attempts: unknown[] }) => t.attempts.length)).toEqual([1, 2]);
    expect(end.output).toContain("6/8");
    expect(end.output).toContain("5/8");
    expect(end.json.uncited).toEqual([]);
    expect(JSON.stringify(end.json.findings)).not.toContain("6/8");
    expect(end.json.findings[1]).toMatchObject({ task: "utility", version: 2 });
    expect((await cli(["resume"])).json).toEqual(end.json);
  });

  it("binds the confirmation to the exact input, destination, profile, steps and saved progress", async () => {
    const native = vi.fn(() => demoExecutor);
    const args = ["start", "--input", file, "--steps", "1"];
    const preview = await cli(args, native);
    const code = preview.json.confirm;
    expect(preview.json.mode).toBe("preview");
    expect(preview.output).not.toContain(demoSpec.plan.goal);
    expect(preview.output).not.toContain("U01");
    expect((await cli([...args, "--profile", dir, "--confirm", code], native)).code).toEqual(1);
    expect((await cli([...args.slice(0, -2), "--confirm", code], native)).code).toEqual(1);
    fs.writeFileSync(file, JSON.stringify({ ...demoSpec, version: "different" }));
    expect((await cli([...args, "--confirm", code], native)).code).toBe(1);
    fs.writeFileSync(file, JSON.stringify(demoSpec));
    expect(fs.existsSync(dir)).toBe(false);
    expect(native).not.toHaveBeenCalled();
    const first = await cli([...args, "--confirm", code], native);
    expect(first.json.returned).toBe(2);
    expect((await cli(["resume", "--confirm", code], native)).code).toBe(1);
    const repeat = await cli(["resume"], native);
    expect(native).toHaveBeenCalledTimes(1);
    const end = await cli(["resume", "--confirm", repeat.json.confirm], native);
    expect(end.json.status).toBe("complete");
    expect(native).toHaveBeenCalledTimes(2);
  });

  it("records backend failure without logging the raw error and requires fresh confirmation", async () => {
    const native = vi.fn(() => async () => { throw new Error("private-response"); });
    const args = ["start", "--input", file];
    const { json } = await cli(args, native);
    const paused = await cli([...args, "--confirm", json.confirm], native);
    expect(paused.code).toBe(2);
    expect(paused.output + paused.err).not.toContain("private-response");
    expect(paused.json.status).toBe("paused");
    expect((await cli(["resume"], native)).json.confirm).not.toBe(json.confirm);
    expect(native).toHaveBeenCalledTimes(1);
  });

  it("reports an uncommitted return as uncertain before resume and retains its dispatch in history", async () => {
    await cli(["demo", "--steps", "1"]);
    const journal = openJournal(dir);
    try {
      const run = ResearchRun.restore(journal.current);
      let saved = false;
      await run.step(demoExecutor, snapshot => {
        if (!saved) journal.append(snapshot);
        saved = true;
      });
      expect((await cli(["resume"])).code).toBe(1);
    } finally { journal.close(); }
    expect((await cli(["status"])).json.status).toBe("uncertain");
    expect((await cli(["resume"])).json.status).toBe("complete");
    expect(ResearchRun.restore(readJournal(dir)).report().failures[0].reason).toBe("interrupted");
  });

  it("rejects unknown inputs and keeps demo and real options separate", async () => {
    for (const args of [["demo", "--confirm", "123"], ["demo", "--input", file], ["start"],
      ["demo", "--steps", "0"], ["demo", "--unknown"], ["start", "--input", file, "--input", file]]) {
      expect((await cli(args)).code).toBe(1);
    }
    expect(fs.existsSync(dir)).toBe(false);
  });
});
