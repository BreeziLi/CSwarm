import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { measureChanges } from "../../src/studio/changes.js";

let root: string;
let cwd: string;
const file = (...parts: string[]) => path.join(cwd, ...parts);
const write = (name: string, content = "sample") => {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), content);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "studio-changes-"));
  cwd = path.join(root, "课程作业");
  fs.mkdirSync(cwd);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 }));

describe("measureChanges", () => {
  it("reports new, changed and removed relative names, retaining the exact work result", async () => {
    write("old.txt");
    write("size.txt");
    write("fixed.txt");
    write("timestamp.txt");
    for (const name of ["size.txt", "fixed.txt", "timestamp.txt"]) fs.utimesSync(file(name), 100000, 100000);
    const output = { text: "ok" };
    const work = vi.fn(async () => {
      fs.unlinkSync(file("old.txt"));
      write("chapter/字幕.srt", "content should stay local");
      write("size.txt", "different size");
      fs.utimesSync(file("size.txt"), 100000, 100000);
      fs.utimesSync(file("timestamp.txt"), 100001, 100001);
      // Same-size edits with the same mtime are invisible to a metadata-only scan.
      write("fixed.txt", "abcdef");
      fs.utimesSync(file("fixed.txt"), 100000, 100000);
      return output;
    });
    const report = await measureChanges(cwd, work);
    expect(work).toHaveBeenCalledTimes(1);
    expect(report.result).toBe(output);
    expect(report.complete).toBe(true);
    expect(report.observed).toEqual([
      "新增 · chapter/字幕.srt", "移除 · old.txt", "修改 · size.txt", "修改 · timestamp.txt"
    ]);
  });

  it("omits dependency trees, private records, credentials, hidden entries, directory links and hard links", async () => {
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    const report = await measureChanges(cwd, async () => {
      for (const name of [
        ".git/config", ".env", "node_modules/a.js", "venv/b", "vendor/c", "用户阅读/record.md",
        "对话交接/note.md", "data/credentials.json", "api-key.txt", "keys/id_rsa", "server.pem",
        "tokens/flag", "auth.json", "密钥.txt", "session.db", "authors/draft.md"
      ]) write(name);
      fs.writeFileSync(path.join(elsewhere, "other.txt"), "other");
      fs.symlinkSync(elsewhere, file("linked"), process.platform === "win32" ? "junction" : "dir");
      fs.linkSync(path.join(elsewhere, "other.txt"), file("hardlink.txt"));
    });
    expect(report).toMatchObject({ complete: true, observed: ["新增 · authors/draft.md"] });
    const work = vi.fn(async () => "ok");
    expect(await measureChanges(file("linked"), work)).toEqual({ result: "ok", observed: [], complete: false });
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("keeps work executable on scan failure and avoids a false addition or removal from a missing directory", async () => {
    const target = file("initially-absent");
    const create = vi.fn(async () => { write("initially-absent/input.txt"); return 1; });
    expect(await measureChanges(target, create)).toEqual({ result: 1, observed: [], complete: false });
    const remove = vi.fn(async () => {
      fs.unlinkSync(file("initially-absent/input.txt"));
      fs.rmdirSync(target);
      return 2;
    });
    expect(await measureChanges(target, remove)).toEqual({ result: 2, observed: [], complete: false });
    expect(create).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("marks depth overflow incomplete while preserving modifications seen by both snapshots", async () => {
    write("sub/".repeat(13) + "deep.txt");
    write("visible.txt");
    const report = await measureChanges(cwd, async () => {
      write("visible.txt", "a larger sample");
      return "done";
    });
    expect(report).toEqual({ result: "done", observed: ["修改 · visible.txt"], complete: false });
  });

  it.each([40, 41])("reports at most forty of %i changes and distinguishes truncation", async count => {
    const report = await measureChanges(cwd, async () => {
      for (let n = 0; n < count; n++) write("file-" + n + ".txt");
    });
    expect(report.observed).toHaveLength(40);
    expect(report.complete).toBe(count === 40);
  });

  it("does not suppress, replace or retry a failed writer", async () => {
    const error = new Error("worker failed");
    const work = vi.fn(async () => { throw error; });
    await expect(measureChanges(cwd, work)).rejects.toBe(error);
    expect(work).toHaveBeenCalledTimes(1);
  });
});
