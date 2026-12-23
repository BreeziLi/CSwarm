import fs from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, parse, resolve } from "node:path";

const files = ["SKILL.md", "agents/openai.yaml", "scripts/board.cjs", "scripts/studio.html", "scripts/team.cjs"];
const usage = "node scripts/install-skill.mjs [--check | --update]";
const maxFileBytes = 8 * 1024 * 1024;

function directoryExists(path) {
  const stat = fs.lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory()) throw new Error(`Expected a directory, refusing links or files at ${path}`);
  return true;
}

function readFile(path) {
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error(`Refusing non-regular or hard-linked file: ${path}`);
    if (stat.size > maxFileBytes) throw new Error(`File exceeds 8 MiB: ${path}`);
    // Bound the actual read even if the file grows after fstat.
    const data = Buffer.alloc(stat.size + 1);
    if (fs.readSync(fd, data) !== stat.size) throw new Error(`File changed while reading: ${path}`);
    return data.subarray(0, stat.size);
  } finally {
    fs.closeSync(fd);
  }
}

// Read only known regular files. Never follow a junction or install unrelated build output.
function readSkill(root) {
  const contents = new Map();
  for (const folder of ["", "agents", "scripts"]) {
    const dir = join(root, folder);
    if (!directoryExists(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const name = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory() && (name === "agents" || name === "scripts")) continue;
      const path = join(root, name);
      if (!entry.isFile() || !files.includes(name)) {
        throw new Error(`Unexpected file, directory or link. Review and move it before retrying: ${path}`);
      }
      contents.set(name, readFile(path));
    }
  }
  return contents;
}

function install() {
  const [mode, extra] = process.argv.slice(2);
  if (extra !== undefined || ![undefined, "--check", "--update"].includes(mode)) {
    throw new Error(`Usage: ${usage}`);
  }
  const dist = resolve(import.meta.dirname, "../dist");
  const native = join(dist, "native");
  const built = directoryExists(dist) && directoryExists(native) && readSkill(join(native, "cswarm"));
  if (!built || !files.every(name => built.get(name)?.length)) {
    throw new Error("Missing or incomplete native skill. Run pnpm run build first.");
  }

  const configured = process.env.CODEX_HOME ?? join(homedir(), ".codex");
  if (!isAbsolute(configured) || (process.platform === "win32" && parse(configured).root.length === 1)) {
    throw new Error("CODEX_HOME must be an absolute path.");
  }
  const home = resolve(configured);
  const exists = directoryExists(home);
  const lock = join(home, ".cswarm-install.lock");
  const busy = `Another install may be active. Retry later or remove the stale lock after checking: ${lock}`;
  if (mode === "--check") {
    if (exists && fs.lstatSync(lock, { throwIfNoEntry: false })) throw new Error(busy);
    return syncSkill(home, built, mode);
  }
  if (!exists) fs.mkdirSync(home, { recursive: true });
  try {
    fs.mkdirSync(lock);
  } catch (error) {
    if (error.code === "EEXIST") throw new Error(busy);
    throw error;
  }
  try {
    syncSkill(home, built, mode);
  } finally {
    fs.rmdirSync(lock);
  }
}

function syncSkill(home, built, mode) {
  const skills = join(home, "skills");
  const target = join(skills, "cswarm");
  const installed = directoryExists(home) && directoryExists(skills) && directoryExists(target);
  if (installed) {
    const current = readSkill(target);
    const changed = files.filter(name => !current.get(name)?.equals(built.get(name)));
    if (!changed.length) return console.log(`CSwarm is up to date at ${target}`);
    if (mode !== "--update") {
      throw new Error(`Files differ at ${target}: ${changed.join(", ")}. Review before running node scripts/install-skill.mjs --update.`);
    }
  } else if (mode === "--check") {
    throw new Error(`CSwarm is not installed at ${target}. Run node scripts/install-skill.mjs.`);
  }

  fs.mkdirSync(skills, { recursive: true });
  const stage = fs.mkdtempSync(join(home, ".cswarm-install-"));
  let backup;
  try {
    for (const folder of ["agents", "scripts"]) fs.mkdirSync(join(stage, folder));
    for (const [name, data] of built) fs.writeFileSync(join(stage, name), data, { flag: "wx" });
    if (installed) {
      // Keep the previous copy outside skills so Codex won't discover a duplicate.
      const backups = join(home, "cswarm-backups");
      if (!directoryExists(backups)) fs.mkdirSync(backups, { mode: 0o700 });
      const previous = join(fs.mkdtempSync(join(backups, "skill-")), "cswarm");
      fs.renameSync(target, previous);
      backup = previous;
    }
    fs.renameSync(stage, target);
  } catch (error) {
    try {
      if (backup && !directoryExists(target)) fs.renameSync(backup, target);
    } finally {
      if (backup && fs.existsSync(backup)) console.error(`Previous skill preserved at ${backup}`);
      fs.rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
    }
    throw error;
  }
  if (backup) console.log(`Previous skill backed up at ${backup}`);
  console.log(`CSwarm installed at ${target}. Open a new Codex conversation and type $cswarm followed by your goal.`);
}

try {
  install();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
