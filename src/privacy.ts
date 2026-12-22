import crypto from "node:crypto";
import path from "node:path";
import { checkDirectory, readFile, updateFiles } from "./installer/profile-files.js";
import { getSwarmPaths } from "./shared/constants.js";
import type { MemberRecord } from "./shared/contracts.js";

function exportPaths(home: string, id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid export ID.");
  const root = getSwarmPaths(home).swarmsDir;
  const dir = path.join(root, id);
  for (const parent of [home, root, dir]) checkDirectory(parent);
  return {
    root, dir,
    board: path.join(dir, "board.jsonl"),
    members: path.join(dir, "members.json"),
    receipt: path.join(dir, ".codex-swarm-export.json")
  };
}

// Bind the receipt to the exact two files and swarm. No paths come from a receipt.
function exportReceipt(id: string, board: string, members: string): string {
  const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
  return JSON.stringify({
    source: "codex-swarm", version: 1, swarmId: id,
    boardSha256: sha256(board), membersSha256: sha256(members)
  }) + "\n";
}

export function writeBoardExport(home: string, id: string, board: string, records: MemberRecord[]): string {
  const files = exportPaths(home, id);
  const summaries = records.map(({ instanceId, logicalName, role, phase, runState }) =>
    ({ instanceId, logicalName, role, phase, runState }));
  const members = JSON.stringify(summaries, null, 2) + "\n";
  if ([files.board, files.members, files.receipt].some(file => readFile(file) !== null)) {
    throw new Error("An export already exists. Move or clear it first.");
  }
  updateFiles([files.root, files.dir], [
    { path: files.board, before: null, after: board },
    { path: files.members, before: null, after: members },
    { path: files.receipt, before: null, after: exportReceipt(id, board, members) }
  ]);
  return files.dir;
}

function ownedFiles(home: string, args: string[]): Array<{ path: string; before: string }> {
  const [, kind, id] = args;
  if (kind === "logs" && args.length === 2) {
    checkDirectory(home);
    const dir = getSwarmPaths(home).logsDir;
    checkDirectory(dir);
    const log = path.join(dir, "errors.log");
    const before = readFile(log);
    if (before === null) return [];
    const lines = before.trimEnd().split(/\r?\n/);
    const owned = lines.every(line => {
      try { return JSON.parse(line)?.source === "codex-swarm"; }
      catch { return false; }
    });
    if (!owned) throw new Error("Refusing to clear a legacy, mixed, or unrecognized log.");
    return [{ path: log, before }];
  }
  if (kind === "exports" && id && args.length === 3) {
    const files = exportPaths(home, id);
    const board = readFile(files.board);
    const members = readFile(files.members);
    const receipt = readFile(files.receipt);
    if (board === null && members === null && receipt === null) return [];
    if (board === null || members === null || receipt === null || receipt !== exportReceipt(id, board, members)) {
      throw new Error("Refusing to clear a modified, incomplete, or unrecognized export.");
    }
    return [
      { path: files.board, before: board },
      { path: files.members, before: members },
      { path: files.receipt, before: receipt }
    ];
  }
  throw new Error("Usage: privacy-clear logs | exports <swarmId> [--confirm]");
}

export function clearPrivateFiles(home: string, args: string[], confirmed: boolean): string[] {
  const files = ownedFiles(home, args);
  if (confirmed) updateFiles([], files.map(file => ({ ...file, after: null })));
  return files.map(file => file.path);
}
