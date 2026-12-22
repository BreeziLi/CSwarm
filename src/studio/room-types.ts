import type { IAppServerClient } from "../shared/contracts.js";
import type { StudioMember } from "./types.js";

export interface RoomOptions {
  cwd: string;
  profile: string;
  goal: string;
  members: StudioMember[];
  maxTurns: number;
  appServerClient?: IAppServerClient;
  signal?: AbortSignal;
}

export interface RoomMessage {
  seq: number;
  name: string;
  targets: string[];
  text: string;
  kind: string;
  at: number;
}

export interface RoomMember extends StudioMember {
  state: "working" | "waiting" | "killed" | "stopped" | "pending";
  model: string;
  error?: string;
}

export interface RoomView {
  members: RoomMember[];
  messages: RoomMessage[];
  turns: number;
  maxTurns: number;
  issue?: string;
}

export interface Room {
  snapshot(): RoomView;
  post(text: string): Promise<void>;
  add(members: StudioMember[]): Promise<void>;
  close(): Promise<void>;
}
export type RoomFactory = (options: RoomOptions) => Promise<Room>;
