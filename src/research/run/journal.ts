import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface Journal {
  readonly current: unknown;
  append(snapshot: unknown): void;
  close(): void;
}

type Cursor = { seq: number; digest: string; json: string };
const start: Cursor = { seq: 0, digest: "cswarm-research-v1", json: "" };
const invalid = "运行记录不完整或校验失败，请保留原目录并核对备份。";
const unsafe = "运行目录须位于本机，路径和记录文件不能是链接。";

class JournalError extends Error {}

// Keep raw filesystem paths, SQL diagnostics and payloads out of CLI errors.
function guarded<T>(fn: () => T): T {
  try { return fn(); }
  catch (error) {
    if (error instanceof JournalError) throw error;
    throw new JournalError("无法读写运行记录，请检查目录、文件完整性和可用空间。");
  }
}

function paths(dir: string, create = false) {
  if (!dir.trim() || /^[\\/]{2}/.test(dir)) throw new JournalError(unsafe);
  const root = path.resolve(dir);
  const parent = create ? path.dirname(root) : root;
  for (let p = parent; ; p = path.dirname(p)) {
    const stat = fs.lstatSync(p);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new JournalError(unsafe);
    if (p === path.dirname(p)) break;
  }
  if (create) {
    try { fs.mkdirSync(root, { mode: 0o700 }); }
    catch { throw new JournalError("请使用尚不存在的运行目录，父目录须可写。"); }
  }
  const history = path.join(root, "journal.sqlite");
  const lease = path.join(root, "writer.sqlite");
  for (const file of [history, lease]) {
    if (create) fs.closeSync(fs.openSync(file, "wx", 0o600));
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      const stat = fs.lstatSync(file + suffix, { throwIfNoEntry: false });
      if (!stat && suffix) continue;
      if (!stat?.isFile() || stat.nlink !== 1) throw new JournalError(unsafe);
    }
  }
  return { history, lease };
}

function encode(value: unknown): string {
  try {
    const json = JSON.stringify(value, (_, v) => {
      if (typeof v === "number" && !Number.isFinite(v)) throw new Error();
      return v;
    });
    if (json !== undefined) return json;
  } catch { /* Do not echo any part of the snapshot. */ }
  throw new JournalError("运行快照必须是可序列化的 JSON 数据。");
}

function next(cursor: Cursor, json: string): Cursor {
  const seq = cursor.seq + 1;
  const digest = createHash("sha256").update(seq + ":" + cursor.digest + ":").update(json).digest("hex");
  return { seq, digest, json };
}

// Check the complete chain in one consistent read. SQLite's AUTOINCREMENT
// high-water mark also catches removal of the last row. This is not a signature.
function verify(db: DatabaseSync): Cursor {
  let cursor = start;
  for (const row of db.prepare("SELECT seq, json, digest FROM snapshots ORDER BY seq").iterate()) {
    if (typeof row.json !== "string") throw new JournalError(invalid);
    cursor = next(cursor, row.json);
    if (cursor.seq !== row.seq || cursor.digest !== row.digest) throw new JournalError(invalid);
  }
  const head = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'snapshots'").get();
  if (!cursor.seq || head?.seq !== cursor.seq) throw new JournalError(invalid);
  return cursor;
}

export function readJournal(dir: string): unknown {
  return guarded(() => {
    const db = new DatabaseSync(paths(dir).history, { readOnly: true });
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1500; BEGIN");
      return JSON.parse(verify(db).json);
    } finally { db.close(); }
  });
}

function writer(dir: string, initial?: string): Journal {
  const root = path.resolve(dir);
  const files = paths(dir, initial !== undefined);
  // A dedicated SQLite transaction holds the OS lock across commits. Keeping
  // it separate lets readers inspect committed steps while a worker is busy.
  const lock = new DatabaseSync(files.lease);
  let db: DatabaseSync | undefined;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    try { db?.close(); } finally { lock.close(); }
  }
  try {
    try { lock.exec("PRAGMA busy_timeout=0; BEGIN IMMEDIATE"); }
    catch { throw new JournalError("无法独占运行目录，请确认没有其他进程正在续跑。"); }
    const history = db = new DatabaseSync(files.history);
    history.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    let cursor = start;
    const insert = (json: string) => {
      const row = next(cursor, json);
      const result = history.prepare("INSERT INTO snapshots(json, digest) VALUES (?, ?)").run(row.json, row.digest);
      if (result.changes !== 1 || result.lastInsertRowid !== row.seq) throw new JournalError(invalid);
      return row;
    };
    if (initial !== undefined) {
      history.exec("CREATE TABLE snapshots(seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL, digest TEXT NOT NULL) STRICT");
      cursor = insert(initial);
    } else {
      cursor = verify(history);
    }
    const version = () => history.prepare("PRAGMA data_version").get()!.data_version;
    const openedAt = version();
    history.exec("COMMIT");
    return {
      get current() { return JSON.parse(cursor.json); },
      append(snapshot) {
        if (closed) throw new JournalError("运行记录已关闭。");
        const json = encode(snapshot);
        guarded(() => {
          paths(root);
          history.exec("BEGIN IMMEDIATE");
          try {
            // Another connection changed history after verification.
            if (version() !== openedAt) throw new JournalError(invalid);
            const row = insert(json);
            history.exec("COMMIT");
            cursor = row;
          } catch (error) {
            try { history.exec("ROLLBACK"); } catch { close(); }
            throw error;
          }
        });
      },
      close
    };
  } catch (error) {
    close();
    throw error;
  }
}

export function createJournal(dir: string, initial: unknown): Journal {
  return guarded(() => writer(dir, encode(initial)));
}

export function openJournal(dir: string): Journal {
  return guarded(() => writer(dir));
}
