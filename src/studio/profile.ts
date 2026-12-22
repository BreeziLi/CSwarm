import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveCodexBinary } from "../protocol/binary-resolver.js";
import { isolatedEnv, localDirectory } from "./runtime.js";

export type LoginStatus = "checking" | "needed" | "pending" | "ready" | "unknown";
export interface StudioProfile {
  status(): LoginStatus;
  check(): void;
  login(): void;
  close(): void;
}

/** Never return CLI output or credentials to the browser. Login is an explicit UI action only. */
export function studioProfile(profile: string): StudioProfile {
  let state: LoginStatus = "checking";
  let active: ReturnType<typeof spawn> | undefined;
  let closed = false;
  function run(login: boolean) {
    if (active || closed) return;
    if (!fs.existsSync(profile) && !login) { state = "needed"; return; }
    if (login && !fs.existsSync(profile)) fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
    const directory = localDirectory(profile);
    const env = isolatedEnv(directory);
    const binary = resolveCodexBinary(env);
    if (!path.isAbsolute(binary)) throw new Error("找不到可用的 Codex 客户端，请检查本机安装。");
    state = login ? "pending" : "checking";
    const child = spawn(binary, login ? ["login"] : ["login","status"], {
      cwd: directory, windowsHide: true, shell: false, env, stdio: ["ignore","ignore","pipe"]
    });
    active = child;
    let missing = false;
    child.stderr?.on("data", part => { if (/not logged in/i.test(String(part))) missing = true; });
    const timeout = setTimeout(() => child.kill(), login ? 240000 : 8000);
    timeout.unref();
    const finish = (code: number | null) => {
      clearTimeout(timeout);
      if (active !== child || closed) return;
      active = undefined;
      state = code === 0 ? "ready" : missing || login ? "needed" : "unknown";
    };
    child.once("error", () => finish(null));
    child.once("close", finish);
  }
  function check() {
    try { run(false); } catch { state = "unknown"; }
  }
  check();
  return {
    status: () => state,
    check,
    login() { if (state !== "ready") run(true); },
    close() { closed = true; active?.kill(); }
  };
}
