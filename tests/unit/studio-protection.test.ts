import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRouting, localFilePath, readStudioFile, saveRouting } from "../../src/studio/preferences.js";

describe("Studio private files", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-private-")); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); });

  it("accepts bounded regular files and refuses aliased preference files and directories", () => {
    const file = path.join(dir, "team.json");
    fs.writeFileSync(file, "{}");
    expect(readStudioFile(file, 2).data.toString()).toBe("{}");
    expect(() => readStudioFile(file, 1)).toThrow();
    expect(() => localFilePath("//server/share/file.json")).toThrow();
    expect(() => localFilePath("\\/server/share/file.json")).toThrow();
    saveRouting({ mode: "quality" }, file);
    expect(loadRouting(file)).toEqual({ mode: "quality" });
    fs.linkSync(file + ".routing.json", path.join(dir, "copy"));
    expect(() => loadRouting(file)).toThrow();
    expect(() => saveRouting({ mode: "balanced" }, file)).toThrow();
    const real = path.join(dir, "real"), alias = path.join(dir, "alias");
    fs.mkdirSync(real);
    fs.symlinkSync(real, alias, "junction");
    expect(() => saveRouting({ mode: "balanced" }, path.join(alias, "team.json"))).toThrow();
    expect(fs.readdirSync(real)).toEqual([]);
  });

  it("exports only display fields into an offline archive and never overwrites it", async () => {
    const script = path.join(dir, "board.cjs");
    await build({
      entryPoints: [fileURLToPath(new URL("../../native/cswarm/scripts/board.cjs", import.meta.url))],
      platform: "node", bundle: true, format: "cjs", target: "node22", outfile: script
    });
    fs.copyFileSync(new URL("../../src/studio/ui/index.html", import.meta.url), path.join(dir, "studio.html"));
    const status = path.join(dir, "team.json"), output = path.join(dir, "archive.html");
    fs.writeFileSync(status, JSON.stringify({
      title: "团队", writer: "private-writer", models: [{ id: "private-catalog" }],
      members: [{ id: "root", role: "主控", thread: "private-thread" }],
      events: [{ by: "root", text: "</script>进度", internal: "private-event", basedOn: [1], reviewOf: 2, verdict: "accept" }]
    }));
    const archive = () => execFileSync(process.execPath, [script, status, "--export", output], { stdio: "pipe" });
    archive();
    const page = fs.readFileSync(output, "utf8");
    expect(page).not.toContain("private-");
    expect(page).toContain("connect-src 'none';frame-src 'none'");
    expect(page).toContain("\\u003c/script>进度");
    expect(page).toContain("主控");
    expect(page).toContain('"basedOn":[1],"reviewOf":2,"verdict":"accept"');
    if (process.platform !== "win32") expect(fs.statSync(output).mode & 0o077).toBe(0);
    expect(archive).toThrow();
    expect(fs.readFileSync(output, "utf8")).toBe(page);
  });
});
