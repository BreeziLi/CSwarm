import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { runCli } from "../../src/cli.js";
import { runResearchCommand } from "../../src/research/command.js";
import { planResearch } from "../../src/research/planner.js";
import { roleIds, signalIds, stageIds } from "../../src/research/types.js";

function run(...args: string[]) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const code = runResearchCommand(args, stdout, stderr);
  return { code, out: String(stdout.read() ?? ""), err: String(stderr.read() ?? "") };
}

describe("offline research command", () => {
  it("routes help through the main CLI and lists all IDs in both catalog formats", async () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    expect(await runCli(["research", "--help"], { stdout, stderr, env: {} })).toBe(0);
    expect(stdout.read().toString()).toMatch(/只读[\s\S]*Read-only[\s\S]*--catalog/);
    expect(stderr.read()).toBeNull();
    const catalog = JSON.parse(run("--catalog", "--json").out);
    const text = run("--catalog").out;
    for (const [entries, ids] of [
      [catalog.stages, stageIds], [catalog.signals, signalIds], [catalog.roles, roleIds]
    ] as const) {
      expect(Object.keys(entries).sort()).toEqual([...ids].sort());
      for (const id of ids) expect(text).toContain(entries[id].name);
    }
  });

  it("prints the same read-only plan in text and JSON without copying the goal", () => {
    const goal = "核对结果，保密代称 delta-89";
    const args = [goal, "--stage", "analysis", "--signals", "missing,dual", "--pin", "cost",
      "--exclude", "figure", "--parallel", "2", "--resources", "full", "--pilot-passed"];
    const expected = planResearch({
      goal, stage: "analysis", signals: ["missing", "dual"], pin: ["cost"], exclude: ["figure"],
      parallel: 2, resources: "full", pilotPassed: true
    });
    const text = run(...args);
    expect(text.code).toBe(0);
    expect(text.err).toBe("");
    expect(text.out).toContain("只读");
    expect(text.out).toContain(expected.stageName);
    for (const member of expected.members) {
      for (const value of [member.name, member.task, member.output, member.check]) expect(text.out).toContain(value);
    }
    const json = run(...args, "--json");
    expect(JSON.parse(json.out)).toEqual(expected);
    expect(text.out + json.out).not.toContain("delta-89");
  });

  it("uses declared resources and pilot results only as planning assumptions", () => {
    const args = ["规划正式实验", "--stage", "experiment", "--resources", "full", "--json"];
    const pending = JSON.parse(run(...args).out);
    const ready = JSON.parse(run(...args, "--pilot-passed").out);
    expect(pending.members).not.toContainEqual(expect.objectContaining({ id: "runner" }));
    expect(ready.members).toContainEqual(expect.objectContaining({ id: "runner", access: "read-only" }));
    expect(ready.restrictions).toEqual({ network: false, tools: false, write: false, execute: false });
  });

  it("accepts only the named small UTF-8 object and lets command-line fields take precedence", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-research-"));
    const file = path.join(dir, "private-context.json");
    try {
      const input = { goal: "内部代称 delta-89", stage: "design", parallel: 1, pin: ["cost"] };
      const original = "\ufeff" + JSON.stringify(input);
      fs.writeFileSync(file, original);
      const result = run("--input", file, "--stage=analysis", "--parallel=3", "--json");
      expect(result.code).toBe(0);
      expect(JSON.parse(result.out)).toEqual(planResearch({ ...input, stage: "analysis", parallel: 3 }));
      expect(result.out + result.err).not.toContain("delta-89");
      expect(fs.readFileSync(file, "utf8")).toBe(original);
      expect(fs.readdirSync(dir)).toEqual(["private-context.json"]);

      for (const invalid of [
        "[\"delta-89\"]", "{delta-89", "null", "{}", JSON.stringify({ ...input, extra: "delta-89" }),
        JSON.stringify(input) + " ".repeat(65536), Buffer.from([0xff, 0x7b, 0x7d])
      ]) {
        fs.writeFileSync(file, invalid);
        const rejected = run("--input", file, "--json");
        expect(rejected.code).toBe(1);
        expect(rejected.out).toBe("");
        expect(rejected.err).not.toMatch(/delta-89|private-context/);
      }
      for (const invalid of [dir, path.join(dir, "private-context-absent")]) {
        const rejected = run("--input", invalid);
        expect(rejected.code).toBe(1);
        expect(rejected.err).not.toContain(invalid);
      }
    } finally {
      fs.rmSync(file, { force: true });
      fs.rmdirSync(dir);
    }
  });

  it("rejects missing, unexpected and ambiguous arguments without echoing values", () => {
    for (const args of [
      [], ["   "], ["--json"], ["--input"], ["--catalog", "--input", "delta-89"],
      ["--unknown-delta-89"], ["delta-89", "--stage"], ["delta-89", "second"],
      ["delta-89", "--pin", "delta-89"], ["delta-89", "--stage", "delta-89"],
      ["delta-89", "--parallel", "2.0"], ["delta-89", "--stage", "analysis", "--stage", "pilot"]
    ]) {
      const rejected = run(...args);
      expect(rejected.code).toBe(1);
      expect(rejected.out).toBe("");
      expect(rejected.err.trim()).not.toBe("");
      expect(rejected.err).not.toContain("delta-89");
    }
  });
});
