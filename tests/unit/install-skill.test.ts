import { spawnSync } from "node:child_process";
import {
  copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, symlinkSync, truncateSync, writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("native skill installer", () => {
  let root: string, home: string, target: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cswarm install-"));
    home = join(root, "测试 Codex");
    target = join(home, "skills", "cswarm");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

  const installer = fileURLToPath(new URL("../../scripts/install-skill.mjs", import.meta.url));
  function run(args: string[], codexHome = home, script = installer) {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: root, USERPROFILE: root, CODEX_HOME: codexHome };
    if (!codexHome) delete env.CODEX_HOME;
    return spawnSync(process.execPath, [script, ...args], {
      cwd: root, env, encoding: "utf8"
    });
  }

  it("checks without writing, installs from any cwd and leaves a matching install alone", () => {
    expect(run(["--check"]).status).toBe(1);
    expect(run(["--check", "--update"]).stderr).toContain("Usage");
    expect(existsSync(home)).toBe(false);
    expect(run([]).status).toBe(0);
    expect(run(["--check"]).status).toBe(0);
    expect(run([]).stdout).toContain("up to date");
    expect(run(["--update"]).stdout).toContain("up to date");
    expect(readdirSync(home)).toEqual(["skills"]);
    const built = readFileSync(new URL("../../dist/native/cswarm/scripts/team.cjs", import.meta.url));
    expect(readFileSync(join(target, "scripts/team.cjs")).equals(built)).toBe(true);
  });

  it("uses the user profile when CODEX_HOME is absent", () => {
    expect(run([], "").status).toBe(0);
    expect(existsSync(join(root, ".codex", "skills", "cswarm", "SKILL.md"))).toBe(true);
    expect(existsSync(home)).toBe(false);
  });

  it("rejects relative CODEX_HOME instead of writing into the working directory", () => {
    expect(run(["--update"], "relative").stderr).toContain("absolute path");
    expect(readdirSync(root)).toEqual([]);
  });

  it("rejects hard links and oversized files before updating", () => {
    mkdirSync(target, { recursive: true });
    const external = join(root, "private.txt");
    const skill = join(target, "SKILL.md");
    writeFileSync(external, "private");
    linkSync(external, skill);
    expect(run(["--update"]).stderr).toContain("hard-linked");
    expect(readFileSync(external, "utf8")).toBe("private");
    rmSync(skill);
    writeFileSync(skill, "");
    truncateSync(skill, 8 * 1024 * 1024 + 1);
    expect(run(["--update"]).stderr).toContain("8 MiB");
    expect(readdirSync(home)).toEqual(["skills"]);
  });

  it("blocks a concurrent update during replacement and restores the old skill if replacement fails", () => {
    expect(run([]).status).toBe(0);
    const skill = join(target, "SKILL.md");
    writeFileSync(skill, "preserve");
    // Trigger a second process exactly between the backup and final rename.
    const preload = join(root, "interrupt.mjs");
    writeFileSync(preload, `
      import fs from "node:fs";
      import { spawnSync } from "node:child_process";
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (!from.includes(".cswarm-install-")) return rename(from, to);
        const other = spawnSync(process.execPath, [process.argv[1], "--update"], { encoding: "utf8" });
        if (other.status !== 1 || !other.stderr.includes("Another install")) throw Error("Lock failed");
        throw Error("Simulated rename failure");
      };
    `);
    const result = run([pathToFileURL(preload).href, installer, "--update"], home, "--import");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Simulated rename failure");
    expect(readFileSync(skill, "utf8")).toBe("preserve");
    expect(readdirSync(home).filter(name => name.startsWith(".cswarm"))).toEqual([]);
    expect(run(["--update"]).status).toBe(0);
  });

  it("preserves edits by default and backs up the old directory on explicit update", () => {
    expect(run([]).status).toBe(0);
    const skill = join(target, "SKILL.md");
    writeFileSync(skill, "my edits");
    rmSync(join(target, "scripts/team.cjs"));
    expect(run(["--check"]).status).toBe(1);
    expect(run([]).stderr).toContain("--update");
    expect(readFileSync(skill, "utf8")).toBe("my edits");
    expect(run(["--update"]).status).toBe(0);
    const backups = join(home, "cswarm-backups");
    const [folder] = readdirSync(backups);
    expect(readFileSync(join(backups, folder, "cswarm", "SKILL.md"), "utf8")).toBe("my edits");
    expect(readdirSync(join(home, "skills"))).toEqual(["cswarm"]);
    expect(run(["--check"]).status).toBe(0);
  });

  it("refuses unknown files even on explicit update", () => {
    expect(run([]).status).toBe(0);
    const custom = join(target, "scripts", "custom.txt");
    writeFileSync(custom, "preserve");
    expect(run(["--update"]).stderr).toContain("custom.txt");
    expect(readFileSync(custom, "utf8")).toBe("preserve");
  });

  it.each([".", "skills", "skills/cswarm", "skills/cswarm/scripts", "cswarm-backups"])(
    "refuses to traverse a link at %s", name => {
      const outside = join(root, "outside");
      mkdirSync(outside);
      const link = join(home, name);
      mkdirSync(join(link, ".."), { recursive: true });
      if (name === "cswarm-backups") mkdirSync(target, { recursive: true });
      symlinkSync(outside, link, "junction");
      expect(run(["--update"]).status).toBe(1);
      expect(readdirSync(outside)).toEqual([]);
      expect(readdirSync(home)).not.toContain("config.toml");
    }
  );

  it("rejects a partial build before writing the profile", () => {
    mkdirSync(join(root, "scripts"));
    copyFileSync(installer, join(root, "scripts/install-skill.mjs"));
    cpSync(new URL("../../native/cswarm", import.meta.url), join(root, "dist/native/cswarm"), { recursive: true });
    const result = run([], home, "scripts/install-skill.mjs");
    expect(result.stderr).toContain("pnpm run build");
    expect(existsSync(home)).toBe(false);
  });
});
