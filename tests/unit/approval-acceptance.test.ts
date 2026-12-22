import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AcceptanceGate,
  acceptanceEnvironment
} from "../../src/engine/approval-acceptance.js";

describe("host acceptance approval", () => {
  const cwd = fs.realpathSync.native(process.cwd());
  const command = "pnpm run test:unit";

  it("requires a host grant for any supplied command, including an empty value", () => {
    const gate = new AcceptanceGate();
    expect(gate.take(cwd)).toBeUndefined();
    for (const requested of ["", "  ", command]) {
      expect(() => gate.take(cwd, requested)).toThrow(/host must approve/);
    }
  });

  it("matches the original exact command and real directory for just one attempt", () => {
    const approval = { cwd, command };
    const gate = new AcceptanceGate(approval);
    approval.command = "pnpm run build";
    expect(gate.take(cwd)).toBeUndefined();
    for (const requested of [approval.command, command + " ", command.toUpperCase()]) {
      expect(() => gate.take(cwd, requested)).toThrow(/host must approve/);
    }
    expect(() => gate.take(path.join(cwd, "src"), command)).toThrow(/host must approve/);
    expect(() => gate.take(".", command)).toThrow(/host must approve/);
    expect(gate.take(cwd, command)).toEqual({ cwd, command });
    expect(() => gate.take(cwd, command)).toThrow(/host must approve/);
  });

  it("rejects invalid host configuration before accepting a merge", () => {
    for (const approval of [
      { cwd: ".", command },
      { cwd: path.join(cwd, "package.json"), command },
      { cwd, command: "  " },
      { cwd, command: "\0" }
    ]) {
      expect(() => new AcceptanceGate(approval)).toThrow(/Host approval requires/);
    }
  });

  it("passes only the environment keys needed for ordinary command execution", () => {
    expect(acceptanceEnvironment({
      PATH: "tools", TEMP: "scratch", LANG: "en_US.UTF-8", CODEX_HOME: "profile",
      SWARM_EXTRA: "extra", NODE_OPTIONS: "options", TEST_API_KEY: "fixture",
      CODEX_SWARM_WORKER_MCP_ALLOWLIST: "probe"
    })).toEqual({ PATH: "tools", TEMP: "scratch", LANG: "en_US.UTF-8" });
  });
});
