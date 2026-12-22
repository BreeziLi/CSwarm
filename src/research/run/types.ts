import type { ResearchInput, RoleId } from "../types.js";

export interface RunSpec {
  plan: ResearchInput;
  version: string;
  evidence: { id: string; text: string }[];
  maxRevisions?: number;
}
export interface Submission {
  summary: string;
  citations: string[];
  metrics: { label: string; numerator: number; denominator: number }[];
}
export interface Verdict {
  decision: "accept" | "revise";
  reason: string;
  citations: string[];
}
export interface Job {
  id: string;
  role: RoleId;
  kind: "author" | "review";
  prompt: string;
  task: RoleId;
  attempt: number;
  spec: RunSpec;
  submission?: Submission;
}
export interface Reply {
  id: string;
  text: string;
  worker: string;
}
export type Executor = (jobs: readonly Job[]) => Promise<Reply[]>;
