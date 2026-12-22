import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inspectBatch, inspectPlan } from "../../src/studio/inspect.js";
import { StudioRun } from "../../src/studio/run.js";
import type { BatchOptions } from "../../src/studio/types.js";

let root: string;
let cwd: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "studio-inspect-"));
  cwd = path.join(root, "project");
  fs.mkdirSync(cwd);
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function options(): BatchOptions {
  return {
    cwd, profile: "", write: false, signal: new AbortController().signal, onMessage() {}, notes: () => [],
    jobs: inspectPlan.members.slice(0, 2).map(job => ({ ...job, prompt: "ignored" }))
  };
}

describe("fixed local project inspection", () => {
  it("runs two independent worker threads and gives the summary their real results", async () => {
    const write = (name: string, contents = "not-inspected") => fs.writeFileSync(path.join(cwd, name), contents);
    write("README.md");
    write("package.json", "this is not valid JSON");
    write("image.png");
    write("draft.tmp", "");
    write("large.mp4");
    fs.truncateSync(path.join(cwd, "large.mp4"), 20 * 1024 * 1024);
    write("main.js", "require('fs').writeFileSync('unexpected', 'x')");
    write(".env");
    write("private-key.pem");
    write("credentials.json");
    fs.mkdirSync(path.join(cwd, "node_modules"));
    write("node_modules/not-visible.ts");
    fs.mkdirSync(path.join(root, "other"));
    fs.writeFileSync(path.join(root, "other", "outside.png"), "");
    fs.symlinkSync(path.join(root, "other"), path.join(cwd, "shortcut"), process.platform === "win32" ? "junction" : "dir");
    const before = fs.readdirSync(cwd);
    const batches: string[][] = [];
    const run = new StudioRun(inspectPlan, { cwd, profile: "" }, async batch => {
      batches.push(batch.jobs.map(job => job.name));
      return inspectBatch(batch);
    });
    await run.start();
    const { status, tasks, events } = run.snapshot();
    expect(batches).toEqual([["inventory", "assets"], ["summary"]]);
    expect(status).toBe("done");
    expect(events.filter(evt => evt.kind === "message")).toHaveLength(3);
    expect(tasks[2].result).toContain("已见 6 个文件");
    expect(tasks[2].result).toContain("≥20 MiB 文件 1 个，空文件 1 个，临时或备份文件 1 个");
    expect(tasks[2].result).toContain("代码 1");
    expect(tasks[2].result).toContain("README");
    expect(tasks[1].result).toContain("large.mp4");
    expect(JSON.stringify(tasks)).not.toMatch(/not-inspected|not valid JSON|require\(|\.env|private-key|credentials|outside|not-visible/);
    expect(fs.readdirSync(cwd)).toEqual(before);
  });

  it("allows authoring projects in the real system temp directory while excluding authentication and private files", async () => {
    const project = path.join(cwd, "authoring");
    fs.mkdirSync(path.join(project, "private"), { recursive: true });
    for (const name of ["author.txt", "AUTHORS.md", "auth.json", "OAuth2.json", "authorization.json", "private/text.txt"]) {
      fs.writeFileSync(path.join(project, name), "x");
    }
    const [inventory] = await inspectBatch({ ...options(), cwd: project });
    expect(inventory.text).toContain("已见 2 个文件");
    expect(inventory.text).toContain("author.txt");
    expect(inventory.text).toContain("AUTHORS.md");
    expect(inventory.text).not.toMatch(/\.json|private/);
    const [denied] = await inspectBatch({ ...options(), cwd: path.join(project, "private") });
    expect(denied.error).toContain("敏感目录");
  });

  it("reports limited depth and no visible README", async () => {
    fs.mkdirSync(path.join(cwd, ...Array(13).fill("child")), { recursive: true });
    const [inventory, assets] = await inspectBatch(options());
    expect(inventory.text).toContain("未见 README");
    expect(assets.text).toContain("范围受限");
    expect(assets.text).toContain("超出 12 层的目录 1 个");
  });

  it("denies non-local roots, linked ancestors, sensitive directories and the home directory", async () => {
    const shortcut = path.join(root, "shortcut");
    fs.symlinkSync(cwd, shortcut, process.platform === "win32" ? "junction" : "dir");
    fs.mkdirSync(path.join(cwd, "inner"));
    fs.mkdirSync(path.join(cwd, ".ssh"));
    for (const dir of [path.join(shortcut, "inner"), shortcut, path.join(cwd, ".ssh"), os.homedir(), "//test.invalid/foo", "."]) {
      const [reply] = await inspectBatch({ ...options(), cwd: dir });
      expect(reply.error).toBeTruthy();
      expect(reply.text).toBeUndefined();
    }
  });

  it("flags inconsistent snapshots and rejects missing results", async () => {
    const opts = options();
    const job = { ...inspectPlan.members[2], prompt: "ignored", inputs: [
      { name: "inventory", result: "已见 1 个文件", truncated: false },
      { name: "assets", result: "已见 2 个文件", truncated: false }
    ] };
    const [summary] = await inspectBatch({ ...opts, jobs: [job] });
    expect(summary.text).toContain("不一致");
    job.inputs[0].truncated = true;
    const [missing] = await inspectBatch({ ...opts, jobs: [job] });
    expect(missing.error).toContain("缺少完整");
  });

  it("rejects other jobs or write access", async () => {
    const opts = options();
    await expect(inspectBatch({ ...opts, write: true })).rejects.toThrow(/只读/);
    await expect(inspectBatch({ ...opts, jobs: [{ ...opts.jobs[0], name: "execute" }] })).rejects.toThrow(/只读/);
    await expect(inspectBatch({ ...opts, jobs: [opts.jobs[0], opts.jobs[0]] })).rejects.toThrow(/只读/);
  });

  it("cancels active workers and enforces timeouts", async () => {
    const controller = new AbortController();
    const started = inspectBatch({ ...options(), signal: controller.signal });
    controller.abort();
    for (const reply of await started) expect(reply.error).toContain("取消");
    for (const reply of await inspectBatch({ ...options(), timeoutMs: 1 })) expect(reply.error).toContain("超时");
  });
});
