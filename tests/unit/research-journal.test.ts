import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJournal, openJournal, readJournal, type Journal } from "../../src/research/run/journal.js";

let parent: string;
let dir: string;
const writers: Journal[] = [];
function keep(journal: Journal) {
  writers.push(journal);
  return journal;
}

beforeEach(() => {
  parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-history-")));
  dir = path.join(parent, "研究 batch");
});
afterEach(() => {
  for (const writer of writers.splice(0)) writer.close();
  fs.rmSync(parent, { recursive: true, force: true });
});

function database<T>(operation: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.join(dir, "journal.sqlite"));
  try { return operation(db); } finally { db.close(); }
}

describe("local research journal", () => {
  it("persists ordered revisions and returns independent copies of the latest committed state", () => {
    const initial = { version: "v1", attempts: ["首版"] };
    const writer = keep(createJournal(dir, initial));
    initial.attempts[0] = "changed";
    (writer.current as typeof initial).attempts[0] = "also changed";
    expect(readJournal(dir)).toEqual({ version: "v1", attempts: ["首版"] });
    const reviewed = { version: "v1", attempts: ["首版", "退回"] };
    writer.append(reviewed);
    expect(writer.current).toEqual(reviewed);
    expect(readJournal(dir)).toEqual(reviewed);
    writer.close();
    writer.close();
    expect(() => writer.append({})).toThrow(/关闭/);
    const resumed = keep(openJournal(dir));
    expect(resumed.current).toEqual(reviewed);
    resumed.append({ final: "复核通过" });
    expect(readJournal(dir)).toEqual({ final: "复核通过" });
    const rows = database(db => db.prepare("SELECT seq, json FROM snapshots ORDER BY seq").all());
    expect(rows.map(r => r.seq)).toEqual([1, 2, 3]);
    expect(rows.map(r => JSON.parse(String(r.json)))).toEqual([
      { version: "v1", attempts: ["首版"] }, reviewed, { final: "复核通过" }
    ]);
  });

  it("permits readers, excludes a second writer, and releases ownership on close", () => {
    const first = keep(createJournal(dir, null));
    expect(() => keep(openJournal(dir))).toThrow(/独占/);
    expect(readJournal(dir)).toBeNull();
    first.append(0);
    expect(() => keep(openJournal(dir))).toThrow(/独占/);
    first.close();
    const next = keep(openJournal(dir));
    next.append(false);
    expect(readJournal(dir)).toBe(false);
  });

  it("recovers after the owner exits without close, preserving the last committed revision", () => {
    const module = new URL("../../src/research/run/journal.ts", import.meta.url).href;
    const child = spawnSync(process.execPath, [
      "--experimental-strip-types", "--input-type=module", "--eval",
      `import { createJournal } from ${JSON.stringify(module)};
       const writer = createJournal(process.argv[1], "created");
       writer.append("committed");
       process.exit(0);`, dir
    ], { encoding: "utf8", timeout: 10000, windowsHide: true });
    expect(child.status, child.stderr ?? child.error?.message).toBe(0);
    const writer = keep(openJournal(dir));
    expect(writer.current).toBe("committed");
    writer.append("resumed");
    expect(readJournal(dir)).toBe("resumed");
  });

  it.each([
    "UPDATE snapshots SET json='true' WHERE seq=1",
    "UPDATE snapshots SET digest='broken' WHERE seq=2",
    "DELETE FROM snapshots WHERE seq=1",
    "DELETE FROM snapshots WHERE seq=2",
    "DELETE FROM snapshots WHERE seq=3"
  ])("rejects a damaged history on read and resume (%s)", sql => {
    const writer = keep(createJournal(dir, { a: 1 }));
    writer.append({ a: 2 });
    writer.append({ a: 3 });
    writer.close();
    database(db => db.exec(sql));
    expect(() => readJournal(dir)).toThrow(/校验/);
    expect(() => keep(openJournal(dir))).toThrow(/校验/);
    expect(() => keep(openJournal(dir))).toThrow(/校验/);
  });

  it("stops appending if another connection changes history", () => {
    const writer = keep(createJournal(dir, { count: 1 }));
    database(db => db.exec("UPDATE snapshots SET json='null' WHERE seq=1"));
    expect(() => writer.append({ count: 2 })).toThrow(/校验/);
    expect(writer.current).toEqual({ count: 1 });
    expect(database(db => db.prepare("SELECT count(*) AS n FROM snapshots").get()?.n)).toBe(1);
  });

  it("never initializes a reader, overwrites an existing directory, or echoes an invalid input", () => {
    expect(() => readJournal(dir)).toThrow();
    expect(() => keep(openJournal(dir))).toThrow();
    expect(() => keep(createJournal(dir, undefined))).toThrow(/JSON/);
    expect(fs.existsSync(dir)).toBe(false);
    fs.mkdirSync(dir);
    expect(() => keep(createJournal(dir, "private"))).toThrow(/尚不存在/);
    fs.writeFileSync(path.join(dir, "unrelated.txt"), "keep");
    expect(() => keep(createJournal(dir, "private"))).toThrow(/尚不存在/);
    expect(fs.readdirSync(dir)).toEqual(["unrelated.txt"]);
    expect(fs.readFileSync(path.join(dir, "unrelated.txt"), "utf8")).toBe("keep");
  });

  it("leaves the previous state intact after invalid JSON and accepts the next valid snapshot", () => {
    const writer = keep(createJournal(dir, "ready"));
    const cyclic: Record<string, unknown> = {};
    cyclic["private field"] = cyclic;
    for (const input of [undefined, cyclic, 1n, { value: Infinity }]) {
      expect(() => writer.append(input)).toThrow(/JSON/);
      expect(() => writer.append(input)).not.toThrow(/private field/);
      expect(readJournal(dir)).toBe("ready");
    }
    writer.append("next");
    expect(readJournal(dir)).toBe("next");
  });

  it("rejects linked directories, linked ancestors and multiply linked database files", () => {
    keep(createJournal(dir, "ready")).close();
    const alias = path.join(parent, "alias");
    fs.symlinkSync(dir, alias, process.platform === "win32" ? "junction" : "dir");
    expect(() => readJournal(alias)).toThrow(/链接/);
    expect(() => keep(openJournal(alias))).toThrow(/链接/);
    expect(() => keep(createJournal(path.join(alias, "child"), "other"))).toThrow(/链接/);
    expect(fs.existsSync(path.join(dir, "child"))).toBe(false);
    fs.linkSync(path.join(dir, "journal.sqlite"), path.join(parent, "second.sqlite"));
    expect(() => readJournal(dir)).toThrow(/链接/);
    expect(() => keep(openJournal(dir))).toThrow(/链接/);
  });
});
