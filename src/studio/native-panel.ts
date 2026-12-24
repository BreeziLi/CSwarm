import fs from "node:fs";
import { readStudioFile, studioFilePath } from "./preferences.js";

// The desktop does not distinguish a dismissed tab from a hidden one. Give
// each team one automatic open, including across coordinator/server restarts.
const stages = ["issued", "connected", "loaded", "visible"] as const;
type Stage = typeof stages[number];

export function panelStatus(snapshot: string): Stage | "none" {
  try {
    const { data } = readStudioFile(snapshot + ".panel", 64);
    const stage = data.toString("utf8").trim().split("\n").at(-1);
    const known = stages.find(value => value === stage);
    if (!known) throw Error("看板启动记录不完整。请勿自动重开。");
    return known;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "none";
    throw error;
  }
}

export function claimPanel(snapshot: string) {
  const marker = studioFilePath(snapshot + ".panel");
  let fd: number;
  try {
    fd = fs.openSync(marker, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return null;
    throw error;
  }
  // Only this process writes, through the original handle. Never store the
  // address, token, PID or project details. Reordered callbacks cannot regress.
  let last = -1;
  function record(stage: Stage) {
    const index = stages.indexOf(stage);
    if (index <= last) return;
    if (fs.fstatSync(fd).nlink !== 1) throw Error("看板启动记录已变化。");
    fs.writeSync(fd, stage + "\n");
    last = index;
  }
  record("issued");
  return record;
}
