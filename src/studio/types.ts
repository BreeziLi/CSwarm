import type { EffortLevel, IAppServerClient } from "../shared/contracts.js";
import type { Routing, Tier } from "./routing.js";

export interface StudioMember {
  name: string;
  label: string;
  brief: string;
  review: boolean;
  dependsOn: string[];
  model?: string;
  effort?: EffortLevel;
  tier?: Tier;
}

export interface Plan {
  goal: string;
  members: StudioMember[];
  concurrency: number;
  write: boolean;
  writer?: string;
  autoRevise?: boolean;
  routing?: Routing;
}

export interface Assignment extends StudioMember {
  /** Contains the goal, specific task, dependencies, past feedback and any user steering. */
  prompt: string;
  inputs?: Array<{ name: string; result: string; truncated: boolean }>;
}

export interface BatchOptions {
  cwd: string;
  profile: string;
  write: boolean;
  writer?: string;
  jobs: Assignment[];
  signal: AbortSignal;
  onMessage: (name: string, text: string) => void;
  /** Additional user messages since this batch began. Include in board reads. */
  notes: () => string[];
  appServerClient?: IAppServerClient;
  timeoutMs?: number;
}

export interface BatchReply {
  name: string;
  text?: string;
  error?: string;
  warning?: string;
}

export type BatchRunner = (options: BatchOptions) => Promise<BatchReply[]>;
