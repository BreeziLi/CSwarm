import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const maxEntries = 12000;
const maxDepth = 12;
const maxChanges = 40;
const excluded = /^\.|^(?:node_modules|__pycache__|venv|vendor|site-packages|对话交接|用户阅读)$/iu;
const sensitive = /secret|credential|password|passwd|private|token|auth(?!or(?:s|ing|ed|ship)?(?:[^a-z]|$))|cookie|session|api[-_]?key|id_(?:rsa|ed25519|ecdsa|dsa)|密钥|凭据|口令|密码|隐私|^(?:keys?|env|secrets?|ssh|logs?)$|\.(?:env|pem|ppk|p12|pfx|cer|crt|key|kdbx|jks|db|sqlite3?|log)(?:$|[.-])/iu;
type Snapshot = { files: Map<string, string>; complete: boolean };

async function scan(cwd: string): Promise<Snapshot> {
  const files = new Map<string, string>();
  const partial = { files, complete: false };
  try {
    if (!path.isAbsolute(cwd) || /^[\\/]{2}/.test(cwd)) return partial;
    const root = path.resolve(cwd);
    const base = path.parse(root).root;
    const home = path.relative(root, os.homedir());
    if (root === base || !home || (!path.isAbsolute(home) && home.split(path.sep)[0] !== "..")) return partial;
    const deadline = performance.now() + 4000;
    let cursor = base;
    for (const part of root.slice(base.length).split(path.sep)) {
      cursor = path.join(cursor, part);
      const macTemp = process.platform === "darwin" && cursor === "/private" && /^\/private\/(?:tmp|var\/folders)\//.test(root);
      if (excluded.test(part) || (!macTemp && sensitive.test(part)) || !(await fs.lstat(cursor)).isDirectory())
        return partial;
    }
    const queue = [{ dir: root, depth: 0 }];
    let complete = true, seen = 0;
    for (const { dir, depth } of queue) {
      if (performance.now() > deadline) return partial;
      try {
        // Recheck queued paths before opening them in case a directory was replaced.
        if (!(await fs.lstat(dir)).isDirectory() || path.relative(dir, await fs.realpath(dir))) {
          complete = false;
          continue;
        }
        for await (const entry of await fs.opendir(dir)) {
          if (++seen > maxEntries || performance.now() > deadline) return partial;
          if (entry.isSymbolicLink() || excluded.test(entry.name) || sensitive.test(entry.name)) continue;
          const file = path.join(dir, entry.name);
          const stat = await fs.lstat(file, { bigint: true });
          if (stat.isDirectory()) {
            if (depth < maxDepth) queue.push({ dir: file, depth: depth + 1 });
            else complete = false;
          } else if (stat.isFile() && stat.nlink === 1n) {
            const name = path.relative(root, file).split(path.sep).join("/");
            if (name.length > 1024) { complete = false; continue; }
            files.set(name, stat.size + ":" + stat.mtimeNs);
          }
        }
      } catch { complete = false; }
    }
    return { files, complete };
  } catch {
    // Metadata checks are best effort. Do not block the authorized operation or leak absolute paths.
    return partial;
  }
}

/** Observed metadata differences cannot establish authorship or validate file contents. */
export async function measureChanges<T>(cwd: string, work: () => Promise<T>): Promise<{
  result: T; observed: string[]; complete: boolean;
}> {
  const before = await scan(cwd);
  const result = await work();
  const after = await scan(cwd);
  const complete = before.complete && after.complete;
  const observed: string[] = [];
  for (const name of [...new Set([...before.files.keys(), ...after.files.keys()])].sort()) {
    const previous = before.files.get(name);
    const current = after.files.get(name);
    // Missing paths in incomplete scans are not evidence of creation or removal.
    if (previous === current || (!complete && (!previous || !current))) continue;
    if (observed.length === maxChanges) return { result, observed, complete: false };
    const action = !previous ? "新增" : !current ? "移除" : "修改";
    observed.push(action + " · " + name.replace(/[\p{Cc}\p{Cf}]/gu, "�"));
  }
  return { result, observed, complete };
}
