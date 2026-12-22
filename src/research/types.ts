export const stageIds = [
  "literature", "replication", "design", "pilot", "experiment", "analysis", "writing", "submission"
] as const;
export const signalIds = [
  "tradeoff", "missing", "mismatch", "holdout", "replay", "frozen", "dual", "failed", "reuse", "cost", "offline", "overlap"
] as const;
export const roleIds = [
  "literature", "skeptic", "replicator", "auditor", "method", "designer", "resources", "runner",
  "monitor", "verifier", "statistician", "reviewer", "figure", "writer", "numbers", "editor",
  "anonymity", "utility", "coverage", "data", "evidence", "cost", "contrast", "diagnosis", "recovery"
] as const;
export type Stage = typeof stageIds[number];
export type Signal = typeof signalIds[number];
export type RoleId = typeof roleIds[number];
export interface RoleSpec {
  name: string;
  task: string;
  output: string;
  check: string;
  reviewer: boolean;
}
export interface StageSpec { name: string; members: RoleId[]; gate: string }
export interface SignalSpec { name: string; members: RoleId[]; advice: string; blocksRun: boolean }

export interface ResearchInput {
  goal: string;
  stage?: Stage | "auto";
  signals?: Signal[];
  pin?: RoleId[];
  exclude?: RoleId[];
  parallel?: number;
  resources?: "local" | "pilot" | "full";
  pilotPassed?: boolean;
}
export interface PlannedRole extends RoleSpec {
  id: RoleId;
  reasons: string[];
  pinned: boolean;
  wave: number;
  access: "read-only";
}
export interface ResearchPlan {
  mode: "plan-only";
  stage: Stage | null;
  stageName: string;
  reasons: string[];
  alternatives: Stage[];
  signals: Signal[];
  parallel: number;
  members: PlannedRole[];
  warnings: string[];
  gates: string[];
  restrictions: { network: false; tools: false; write: false; execute: false };
}
