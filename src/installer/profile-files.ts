import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalizePath, isPathWithinRoots } from "../shared/paths.js";

// Only the fixed paths below are managed. A receipt never supplies a filename.
export function profileFiles(home: string) {
  const skills = path.join(home, "skills");
  const skill = path.join(skills, "swarm");
  const agents = path.join(skill, "agents");
  return {
    home, skills, skill, agents,
    config: path.join(home, "config.toml"),
    receipt: path.join(home, ".codex-swarm-install.json"),
    markdown: path.join(skill, "SKILL.md"),
    yaml: path.join(agents, "openai.yaml")
  };
}

export type ProfileFiles = ReturnType<typeof profileFiles>;

export function checkDirectory(dir: string): boolean {
  const st = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!st) return false;
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Refusing a linked or non-directory install path: ${dir}`);
  }
  return true;
}

export function checkProfileDirs(files: ProfileFiles): void {
  const root = canonicalizePath(files.home);
  for (const dir of [files.home, files.skills, files.skill, files.agents]) {
    if (!checkDirectory(dir)) break;
    if (!isPathWithinRoots(dir, [root])) throw new Error(`Path outside install profile: ${dir}`);
  }
}

export function readFile(file: string, options?: { packageAsset: boolean }): string | null {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st) return null;
  // Package managers may hard-link read-only input assets from a content store.
  if (!st.isFile() || (!options?.packageAsset && st.nlink !== 1)) {
    throw new Error(`Unexpected file type or link at ${file}`);
  }
  const raw = fs.readFileSync(file);
  const text = raw.toString("utf8");
  if (!Buffer.from(text).equals(raw)) throw new Error(`Expected UTF-8 text: ${file}`);
  return text;
}

export function backupConfig(file: string, content: string): string {
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(/[-:]/g, "").replace("T", "-");
  const base = `${file}.bak-codex-swarm-${stamp}`;
  try {
    fs.writeFileSync(base, content, { flag: "wx", mode: 0o600 });
    return base;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    const alternative = `${base}-${crypto.randomUUID()}`;
    fs.writeFileSync(alternative, content, { flag: "wx", mode: 0o600 });
    return alternative;
  }
}

interface Edit {
  path: string;
  before: string | null;
  after: string | null;
}

function writeEdit(file: string, expected: string | null, next: string | null): void {
  if (readFile(file) !== expected) throw new Error(`File changed during profile update: ${file}`);
  if (next === null) {
    fs.unlinkSync(file);
    return;
  }
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, next, { flag: "wx", mode: 0o600 });
  try {
    if (expected === null) {
      // A concurrent first install must not replace a file created after preflight.
      fs.linkSync(tmp, file);
    } else {
      fs.renameSync(tmp, file);
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function removeIfEmpty(dir: string): void {
  try {
    fs.rmdirSync(dir);
  } catch (err) {
    if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes((err as NodeJS.ErrnoException).code ?? "")) throw err;
  }
}

// Roll back in reverse order, checking each file for concurrent edits first.
export function updateFiles(dirs: string[], edits: Edit[]): void {
  const created: string[] = [];
  const applied: Edit[] = [];
  try {
    for (const dir of dirs) {
      if (!checkDirectory(dir)) {
        fs.mkdirSync(dir, { mode: 0o700 });
        created.push(dir);
      }
    }
    for (const edit of edits) {
      if (edit.before === edit.after) continue;
      writeEdit(edit.path, edit.before, edit.after);
      applied.push(edit);
    }
  } catch (err) {
    const failures: unknown[] = [err];
    for (const edit of applied.reverse()) {
      try { writeEdit(edit.path, edit.after, edit.before); }
      catch (rollbackErr) { failures.push(rollbackErr); }
    }
    for (const dir of created.reverse()) {
      try { removeIfEmpty(dir); }
      catch (cleanupErr) { failures.push(cleanupErr); }
    }
    if (failures.length > 1) throw new AggregateError(failures, "Profile update failed and rollback was incomplete.");
    throw err;
  }
}
