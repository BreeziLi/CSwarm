import fs from "node:fs";
import path from "node:path";
import { SwarmError } from "../shared/errors.js";

/** Supplied by the host at startup. Never accept this capability from a tool call. */
export interface AcceptanceApproval {
  readonly cwd: string;
  readonly command: string;
}

function realDirectory(cwd: string): string | undefined {
  if (!path.isAbsolute(cwd)) return undefined;
  try {
    const real = fs.realpathSync.native(cwd);
    return fs.statSync(real).isDirectory() ? real : undefined;
  } catch {
    return undefined;
  }
}

export class AcceptanceGate {
  private pending?: AcceptanceApproval;

  public constructor(approval?: AcceptanceApproval) {
    if (!approval) return;
    const cwd = realDirectory(approval.cwd);
    const command = approval.command;
    if (!cwd || !command.trim() || command.includes("\0")) {
      throw new SwarmError(
        "PERMISSION_DENIED",
        "Host approval requires an existing absolute directory and a non-empty acceptance command."
      );
    }
    this.pending = { cwd, command };
  }

  /** Consume before the first await so simultaneous merges cannot share a grant. */
  public take(targetCwd: string, command?: string): AcceptanceApproval | undefined {
    if (command === undefined) return undefined;
    const approval = this.pending;
    if (!approval || approval.command !== command || realDirectory(targetCwd) !== approval.cwd) {
      throw new SwarmError(
        "PERMISSION_DENIED",
        "Merge blocked before any Git operation. The host must approve this exact acceptance_cmd and target directory for one merge attempt.",
        { reason: "ACCEPTANCE_APPROVAL_REQUIRED", targetCwd }
      );
    }
    this.pending = undefined;
    return approval;
  }
}

// Keep executable discovery, temp paths and locale. Do not copy API keys,
// injected runtime flags or agent configuration into the verification command.
const ACCEPTANCE_ENV_KEYS = new Set([
  "PATH", "HOME", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE",
  "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "USERPROFILE", "APPDATA",
  "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432"
]);

export function acceptanceEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const name of Object.keys(source)) {
    const key = process.platform === "win32" ? name.toUpperCase() : name;
    if (ACCEPTANCE_ENV_KEYS.has(key)) env[name] = source[name];
  }
  return env;
}
