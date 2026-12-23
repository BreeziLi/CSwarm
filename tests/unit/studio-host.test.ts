import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { launchStudio } from "../../src/studio/host.js";
import { inspectPlan } from "../../src/studio/inspect.js";
import type { BatchOptions, BatchRunner, Plan, StudioMember } from "../../src/studio/types.js";
import type { StudioRun } from "../../src/studio/run.js";

const members: StudioMember[] = [
  { name: "story", label: "编剧", brief: "编写脚本", review: false, dependsOn: [] },
  { name: "shots", label: "分镜师", brief: "拆分镜头", review: false, dependsOn: [] },
  { name: "reviewer", label: "导演", brief: "核对时长", review: true, dependsOn: ["story", "shots"] }
];
const plan: Plan = { members, goal: "短片策划", write: false, concurrency: 2 };
const additional = { name: "audio", label: "音效", brief: "安排音效", review: false, dependsOn: ["reviewer"] };
const fake: BatchRunner = async options => options.jobs.map(job => ({ name: job.name, text: job.name + " 完成" }));

interface State {
  runId: string;
  cwd: string;
  profileExists: boolean;
  mode: string | null;
  planning: boolean;
  run: ReturnType<StudioRun["snapshot"]> | null;
}

let root: string;
let cwd: string;
let profile: string;
let server: Awaited<ReturnType<typeof launchStudio>> | undefined;
let origin: string;
let headers: Record<string, string>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "studio-host-"));
  cwd = path.join(root, "项目");
  fs.mkdirSync(cwd);
  profile = path.join(root, "profile");
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

async function openStudio(runner: BatchRunner, tools: BatchRunner = fake) {
  server = await launchStudio({ cwd, profile, runner, inspect: { plan: inspectPlan, runner: tools }, html: "<h1>Studio</h1>" });
  const url = new URL(server.url);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.hash).toMatch(/^#[0-9a-f]{64}$/);
  origin = url.origin;
  headers = { origin, authorization: "Bearer " + url.hash.slice(1), "content-type": "application/json" };
  return state();
}

async function request<T = State>(body: Record<string, unknown>, expected = 200) {
  const response = await fetch(origin + "/api", { method: "POST", headers, body: JSON.stringify(body) });
  const data = await response.json() as T;
  expect(response.status, JSON.stringify(data).slice(0, 200)).toBe(expected);
  return data;
}

const state = () => request({ action: "state" });
const denied = (body: Record<string, unknown>) => request<{ error: string }>(body, 400);
async function untilStatus(status: string) {
  return vi.waitFor(async () => {
    const latest = await state();
    expect(latest.run?.status).toBe(status);
    return latest;
  }, { interval: 10, timeout: 3000 });
}

describe("local Studio HTTP host", () => {
  it("serves the page without embedding the private fragment and requires authenticated same-origin JSON POSTs for state", async () => {
    const runner = vi.fn(fake);
    const initial = await openStudio(runner);
    expect(initial).toMatchObject({ cwd, mode: null, run: null, planning: false, profileExists: false });
    const page = await fetch(origin);
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    expect(page.headers.get("cache-control")).toContain("no-store");
    expect(page.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(await page.text()).toBe("<h1>Studio</h1>");
    expect((await fetch(origin + "/api", { headers })).status).toBe(403);
    const overrides: Record<string, string>[] = [{ origin: "" }, { origin: "null" }, { authorization: "" },
      { "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }];
    for (const change of overrides) {
      const response = await fetch(origin + "/api", {
        method: "POST", headers: { ...headers, ...change }, body: JSON.stringify({ action: "state" })
      });
      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain(cwd);
    }
    expect((await fetch(origin + "/api", { method: "POST", headers, body: "{" })).status).toBe(400);
    const invalid = await fetch(origin + "/api", { method: "POST", headers, body: "null" });
    expect(await invalid.json()).toEqual({ error: "请求格式不正确。" });
    await request({ action: "state", unused: "x".repeat(129 * 1024) }, 413);
    expect(runner).not.toHaveBeenCalled();
  });

  it("runs only the server's fixed read-only inspection with no model or profile", async () => {
    const runner = vi.fn(fake), tools = vi.fn(fake);
    const { runId } = await openStudio(runner, tools);
    const inspection = await request({ action: "inspect", cwd, runId, plan: { ...plan, write: true, writer: "story" } });
    expect(inspection.mode).toBe("inspect");
    const latest = await untilStatus("done");
    expect(latest.run?.plan).toEqual(inspectPlan);
    expect(tools.mock.calls.map(([opts]) => opts.jobs.map(j => j.name))).toEqual([["inventory", "assets"], ["summary"]]);
    expect(tools.mock.calls.every(([opts]) => !opts.write && !opts.writer)).toBe(true);
    await denied({ action: "add", member: additional, runId: latest.runId, confirm: true });
    await denied({ action: "redo", name: "inventory", text: "重试", runId: latest.runId, confirm: true });
    expect(runner).not.toHaveBeenCalled();
    expect(fs.existsSync(profile)).toBe(false);
  });

  it("previews a model team read-only, without starting its workers or enabling writes", async () => {
    const runner = vi.fn<BatchRunner>(async () => [{ name: "planner", text: JSON.stringify(members) }]);
    const { runId } = await openStudio(runner);
    const critical = { model: "fixture-lead", effort: "high" };
    const preview = { action: "plan", text: plan.goal, runId, cwd, routing: { mode: "balanced", critical } };
    await denied(preview);
    expect(runner).not.toHaveBeenCalled();
    const proposal = await request<{ members: StudioMember[] }>({ ...preview, confirm: true });
    expect(proposal.members).toEqual(members);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner.mock.calls[0][0]).toMatchObject({ cwd, profile, write: false, jobs: [{ name: "planner", review: true, ...critical }] });
    expect(await state()).toMatchObject({ planning: false, run: null, mode: null, runId });
    runner.mockResolvedValueOnce([{ name: "planner", text: JSON.stringify(members.slice(0, 2)) }]);
    await denied({ ...preview, confirm: true });
    for (const field of [{ model: "fixture-self-assigned" }, { effort: "xhigh" }, { tier: "critical" }]) {
      runner.mockResolvedValueOnce([{ name: "planner", text: JSON.stringify([{ ...members[0], ...field }, ...members.slice(1)]) }]);
      await denied({ ...preview, confirm: true });
    }
    expect((await state()).run).toBeNull();
  });

  it("can cancel a pending preview and rejects competing starts", async () => {
    const runner = vi.fn<BatchRunner>(async ({ signal }) => {
      await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      return [{ name: "planner", text: JSON.stringify(members) }];
    });
    const { runId } = await openStudio(runner);
    const preview = denied({ action: "plan", text: plan.goal, runId, cwd, confirm: true });
    await vi.waitFor(async () => expect((await state()).planning).toBe(true));
    await denied({ action: "start", runId, cwd, plan, confirm: true });
    await request({ action: "cancel-plan", runId });
    await preview;
    expect(runner.mock.calls[0][0].signal.aborted).toBe(true);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(await state()).toMatchObject({ planning: false, run: null });
  });

  it("requires explicit model and writer approval and rejects a reviewer as writer", async () => {
    const runner = vi.fn(fake);
    const { runId } = await openStudio(runner);
    const start = { action: "start", runId, cwd, plan: { ...plan, write: true, writer: "story" } };
    await denied({ ...start, allowWriter: "story" });
    await denied({ ...start, confirm: true });
    await denied({ ...start, confirm: true, allowWriter: "shots" });
    await denied({ ...start, confirm: true, allowWriter: "reviewer", plan: { ...start.plan, writer: "reviewer" } });
    expect(runner).not.toHaveBeenCalled();
    const accepted = await request({ ...start, confirm: true, allowWriter: "story" });
    expect(accepted.mode).toBe("codex");
    await untilStatus("done");
    expect(runner.mock.calls.map(([batch]) => batch.jobs.map(m => m.name))).toEqual([["story", "shots"], ["reviewer"]]);
    expect(runner.mock.calls[0][0]).toMatchObject({ cwd, profile, write: true, writer: "story" });
  });

  it("supports steering and pausing, adding a new dependent task, and redoing a branch with its downstream work", async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const calls: BatchOptions[] = [];
    const runner: BatchRunner = async opts => {
      calls.push(opts);
      if (calls.length === 1) await gate;
      return fake(opts);
    };
    const initial = await openStudio(runner);
    const { runId } = await request({ action: "start", runId: initial.runId, cwd, plan, confirm: true });
    expect(runId).not.toBe(initial.runId);
    try {
      await denied({ action: "reset", runId });
      await request({ action: "note", text: "保留雨声", runId });
      expect(calls[0].notes()).toEqual(["保留雨声"]);
      const pausing = await request({ action: "pause", runId });
      expect(pausing.run?.status).toBe("pausing");
    } finally { release(); }
    await untilStatus("paused");
    await denied({ action: "add", runId, member: additional });
    await request({ action: "add", runId, member: additional, confirm: true });
    await denied({ action: "resume", runId });
    expect(calls).toHaveLength(1);
    await request({ action: "resume", runId, confirm: true });
    await untilStatus("done");
    expect(calls[1].jobs[0].prompt).toContain("保留雨声");
    expect(calls[2].jobs[0].inputs).toEqual([{ name: "reviewer", result: "reviewer 完成", truncated: false }]);
    const redo = { action: "redo", runId, name: "story", text: "缩短开场" };
    await denied(redo);
    await request({ ...redo, confirm: true });
    const finished = await untilStatus("done");
    expect(finished.run?.tasks.map(m => m.attempt)).toEqual([2, 1, 2, 2]);
    expect(calls[3].jobs[0].prompt).toContain("缩短开场");
    const beforeMove = calls.length;
    fs.renameSync(cwd, path.join(root, "moved"));
    await denied({ ...redo, confirm: true });
    expect(calls).toHaveLength(beforeMove);
  });

  it("retains approved settings for writes, reviews, revisions and additions while preserving the editable plan", async () => {
    const runner = vi.fn(fake);
    const initial = await openStudio(runner);
    const critical = { model: "fixture-lead", effort: "xhigh" };
    const routine = { model: "fixture-fast", effort: "low" };
    const custom = { model: "fixture-override", effort: "medium" };
    const routed = {
      ...plan, write: true, writer: "story", routing: { mode: "balanced", critical, routine },
      members: [members[0], { ...members[1], ...custom }, members[2]]
    };
    const start = { action: "start", runId: initial.runId, cwd, confirm: true, allowWriter: "story", plan: routed };
    await denied({ ...start, plan: { ...routed, routing: { mode: "other" } } });
    await denied({ ...start, plan: { ...routed, members: [{ ...members[0], effort: "beyond" }] } });
    expect(runner).not.toHaveBeenCalled();
    const { runId } = await request(start);
    expect((await untilStatus("done")).run?.plan).toEqual(routed);
    const add = { action: "add", runId, confirm: true };
    await denied({ ...add, member: { ...additional, model: "invalid model" } });
    await request({ ...add, member: { ...additional, tier: "routine" } });
    await request({ action: "redo", name: "story", text: "更新脚本", runId, confirm: true });
    await untilStatus("done");
    expect(runner.mock.calls.flatMap(([opts]) => opts.jobs)).toMatchObject([
      { name: "story", ...critical }, { name: "shots", ...custom }, { name: "reviewer", ...critical },
      { name: "story", ...critical }, { name: "reviewer", ...critical }, { name: "audio", ...routine }
    ]);
  });

  it("rotates the run id on project change and reset and rejects stale requests", async () => {
    const runner = vi.fn(fake);
    const initial = await openStudio(runner);
    const project = path.join(root, "another");
    fs.mkdirSync(project);
    fs.mkdirSync(profile);
    for (const dir of [root, profile, os.homedir(), ".", path.parse(root).root]) {
      await denied({ action: "project", runId: initial.runId, text: dir });
    }
    const changed = await request({ action: "project", runId: initial.runId, text: project });
    expect(changed.runId).not.toBe(initial.runId);
    expect(changed.cwd).toBe(project);
    const start = { action: "start", plan, confirm: true, runId: changed.runId, cwd: project };
    await denied({ ...start, runId: initial.runId });
    await denied({ ...start, cwd });
    expect(runner).not.toHaveBeenCalled();
    const started = await request(start);
    await untilStatus("done");
    const reset = await request({ action: "reset", runId: started.runId });
    expect(reset.runId).not.toBe(started.runId);
    expect(reset).toMatchObject({ cwd: project, run: null, mode: null });
    await denied({ ...start, runId: started.runId });
    await denied(start);
    expect(runner).toHaveBeenCalledTimes(2);
  });
});
