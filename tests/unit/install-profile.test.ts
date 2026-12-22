import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodexInstaller } from "../../src/installer/codex-installer.js";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
let root: string;
let swarmHome: string;
let profile: string;
let config: string;
let skill: string;
let installer: CodexInstaller;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-profile-"));
  swarmHome = path.join(root, "swarm");
  profile = path.join(swarmHome, "profile");
  config = path.join(profile, "config.toml");
  skill = path.join(profile, "skills", "swarm");
  vi.stubEnv("CODEX_HOME", path.join(root, "personal"));
  installer = new CodexInstaller({ swarmHome, repoRoot });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("Isolated install profile", () => {
  it("performs a no-op reinstall and restores an initially empty config exactly", () => {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(config, "");
    const { backupPath } = installer.install();
    const installed = fs.readFileSync(config, "utf8");
    expect(installer.install().backupPath).toBeNull();
    expect(fs.readFileSync(config, "utf8")).toBe(installed);
    installer.uninstall();
    expect(fs.readFileSync(config, "utf8")).toBe("");
    expect(fs.readFileSync(backupPath!, "utf8")).toBe("");
    expect(installer.uninstall().removedSkill).toBe(false);
  });

  it("ignores the ambient CODEX_HOME, removes only its own files, and never purges data", () => {
    const personal = path.join(root, "personal");
    fs.mkdirSync(personal);
    fs.writeFileSync(path.join(personal, "config.toml"), "personal");
    expect(installer.install().configPath).toBe(config);
    const note = path.join(skill, "notes.txt");
    fs.writeFileSync(note, "user file");
    fs.writeFileSync(path.join(profile, "settings.txt"), "user setting");
    expect(() => installer.uninstall({ purgeData: true })).toThrow(/purge-data/);
    expect(fs.existsSync(config)).toBe(true);
    installer.uninstall();
    expect(fs.existsSync(config)).toBe(false);
    expect(fs.existsSync(path.join(skill, "SKILL.md"))).toBe(false);
    expect(fs.readFileSync(note, "utf8")).toBe("user file");
    expect(fs.readFileSync(path.join(profile, "settings.txt"), "utf8")).toBe("user setting");
    expect(fs.readdirSync(personal)).toEqual(["config.toml"]);
    expect(fs.readFileSync(path.join(personal, "config.toml"), "utf8")).toBe("personal");
  });

  it.each([
    '[ "mcp_servers" . "swarm" . env ]',
    '[mcp_servers]\nswarm = { command = "personal" }',
    "mcp_servers.swarm.command = 'personal'",
    'mcp_servers = { swarm = { command = "personal" } }'
  ])("preserves foreign TOML registration %s", (toml) => {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(config, toml);
    expect(() => installer.install()).toThrow(/mcp_servers\.swarm/);
    expect(() => installer.uninstall()).toThrow(/mcp_servers\.swarm/);
    expect(fs.readFileSync(config, "utf8")).toBe(toml);
    expect(fs.readdirSync(profile)).toEqual(["config.toml"]);
  });

  it("leaves an existing skill untouched, even on uninstall", () => {
    fs.mkdirSync(skill, { recursive: true });
    const original = path.join(skill, "SKILL.md");
    fs.writeFileSync(original, "user skill");
    expect(() => installer.install()).toThrow(/skill/i);
    expect(() => installer.uninstall()).toThrow(/skill/i);
    expect(fs.readFileSync(original, "utf8")).toBe("user skill");
    expect(fs.existsSync(config)).toBe(false);
  });

  it.each(["config", "skill"])("does not overwrite user-edited %s on update or uninstall", (file) => {
    const { skillPath } = installer.install();
    const target = file === "config" ? config : skillPath;
    const edited = fs.readFileSync(target, "utf8").replace(/swarm/g, "edited");
    fs.writeFileSync(target, edited);
    expect(() => installer.install()).toThrow();
    expect(() => installer.uninstall()).toThrow();
    expect(fs.readFileSync(target, "utf8")).toBe(edited);
    expect(fs.existsSync(config)).toBe(true);
    expect(fs.existsSync(skillPath)).toBe(true);
  });

  it("restores original bytes without clobbering later user sections or earlier backups", () => {
    const before = '# keep\r\nmodel = "original"';
    const later = '[projects.demo]\r\ntrust_level = "trusted"\r\n';
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(config, before);
    const first = installer.install();
    const installed = fs.readFileSync(config, "utf8");
    fs.appendFileSync(config, later);
    const second = new CodexInstaller({ swarmHome, repoRoot, nodeExecPath: "new-node" }).install();
    expect(second.backupPath).not.toBe(first.backupPath);
    expect(fs.readFileSync(first.backupPath!, "utf8")).toBe(before);
    expect(fs.readFileSync(second.backupPath!, "utf8")).toBe(installed + later);
    installer.uninstall();
    expect(fs.readFileSync(config, "utf8")).toBe(before + "\r\n" + later);
  });

  it("fails before changing the profile if a source asset is missing", () => {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(config, "# untouched");
    const badSource = new CodexInstaller({ swarmHome, repoRoot: root });
    expect(() => badSource.install()).toThrow();
    expect(fs.readFileSync(config, "utf8")).toBe("# untouched");
    expect(fs.readdirSync(profile)).toEqual(["config.toml"]);
  });

  it("rolls back the other files if replacing the config fails", () => {
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(config, "# untouched");
    const rename = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (to === config) throw new Error("config locked");
      rename(from, to);
    });
    expect(() => installer.install()).toThrow("config locked");
    expect(fs.readFileSync(config, "utf8")).toBe("# untouched");
    expect(fs.existsSync(skill)).toBe(false);
    vi.restoreAllMocks();
    expect(() => installer.install()).not.toThrow();
  });

  it("restores the managed registration and skill when removal fails mid-uninstall", () => {
    const { skillPath } = installer.install();
    const before = fs.readFileSync(config, "utf8");
    const unlink = fs.unlinkSync;
    vi.spyOn(fs, "unlinkSync").mockImplementation((file) => {
      if (file === path.join(skill, "agents", "openai.yaml")) throw new Error("yaml locked");
      unlink(file);
    });
    expect(() => installer.uninstall()).toThrow("yaml locked");
    expect(fs.readFileSync(config, "utf8")).toBe(before);
    expect(fs.existsSync(skillPath)).toBe(true);
    vi.restoreAllMocks();
    expect(installer.uninstall().removedSkill).toBe(true);
  });

  it("rejects an unrelated or missing ownership receipt without deleting anything", () => {
    const { skillPath } = installer.install();
    const receipt = path.join(profile, ".codex-swarm-install.json");
    fs.writeFileSync(receipt, "{}");
    expect(() => installer.uninstall()).toThrow(/receipt/);
    fs.unlinkSync(receipt);
    expect(() => installer.uninstall()).toThrow(/mcp_servers\.swarm/);
    expect(fs.existsSync(config)).toBe(true);
    expect(fs.existsSync(skillPath)).toBe(true);
  });

  it.each(["profile", "skills"])("refuses a linked %s destination", (name) => {
    const destination = name === "profile" ? profile : path.join(profile, "skills");
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const personal = path.join(root, "personal");
    fs.mkdirSync(personal);
    fs.symlinkSync(personal, destination, process.platform === "win32" ? "junction" : "dir");
    expect(() => installer.install()).toThrow();
    expect(fs.readdirSync(personal)).toEqual([]);
  });
});
