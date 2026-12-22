import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { AppServerClient } from "../../src/protocol/app-server-client.js";
import { resolveCodexBinary } from "../../src/protocol/binary-resolver.js";
import { proposeTeam } from "../../src/studio/lead.js";
import { StudioRun } from "../../src/studio/run.js";
import { executeBatch } from "../../src/studio/runtime.js";
import type { BatchRunner, Plan } from "../../src/studio/types.js";

const codex = resolveCodexBinary();
const plan: Plan = {
  goal: "剪一条 15 秒的旅行短片，按镜头和音乐分别提出建议，再合成时间线。",
  concurrency: 2, write: false, autoRevise: true,
  members: [
    { name: "cut", label: "剪辑师", brief: "安排镜头 JOB_CUT", review: false, dependsOn: [] },
    { name: "sound", label: "声音设计", brief: "安排音乐 JOB_SOUND", review: false, dependsOn: [] },
    { name: "editor", label: "总编", brief: "核对时间线 JOB_EDIT", review: true, dependsOn: ["cut", "sound"] }
  ]
};
const update = "SYNC_LANDMARK_5S";
const note = "USER_END_CARD_2S";
const firstCut = "CUT_NOTES_01";
const feedback = "[[RETURN:cut]]\nEXTEND_END_CARD";
const results = { cut: "CUT_REVISED_04", sound: "AUDIO_NOTES_02", editor: "TIMELINE_05" };

// Only the Responses provider is simulated. The native app-server must issue
// each board call itself and pass its result back through the model protocol.
function send(res: http.ServerResponse, seq: number, name?: string, args?: object) {
  const id = "resp_" + seq;
  const item = name
    ? { type: "function_call", id: "fc_" + seq, call_id: "call_" + seq, name, arguments: JSON.stringify(args) }
    : { type: "message", id: "msg_" + seq, role: "assistant", content: [{ type: "output_text", text: "Complete." }] };
  const events = [
    { type: "response.created", response: { id } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id, status: "completed", output: [item] } }
  ];
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.end(events.map(e => "data: " + JSON.stringify(e) + "\n\n").join(""));
}

it.skipIf(!path.isAbsolute(codex))("runs parallel Studio workers, shares live notes and revises only the returned task before final review via Codex", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-studio-test-"));
  const profile = path.join(root, "profile");
  const cwd = path.join(root, "project");
  const clients: AppServerClient[] = [];
  const threads = new Set<string>();
  const posts: Record<keyof typeof results, string[]> = { cut: [], sound: [], editor: [] };
  const failures: string[] = [];
  let seq = 0;
  let cut: http.ServerResponse | undefined;
  let sound: http.ServerResponse | undefined;
  let run: StudioRun;
  let planning = true;
  const provider = http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/responses" || req.headers.authorization) {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      if (planning) {
        if (seq === 0) send(res, ++seq, "post_message", { kind: "done", text: JSON.stringify(plan.members) });
        else send(res, ++seq);
        return;
      }
      const role = body.includes("JOB_EDIT") ? "editor" : body.includes("JOB_SOUND") ? "sound" :
        body.includes("JOB_CUT") ? "cut" : undefined;
      if (!role) {
        failures.push("No assigned role in model input");
        res.writeHead(400).end();
        return;
      }
      const step = posts[role].push(body);
      if (role !== "editor" && step === 1) {
        // Neither worker gets any response until both requests are in flight.
        if (role === "cut") cut = res;
        else sound = res;
        if (cut && sound) {
          run.note(note);
          run.pause();
          send(cut, ++seq, "post_message", { kind: "update", text: update });
        }
      } else if (role === "cut" && step === 2 && sound) {
        // The next request only arrives after post_message has returned.
        send(sound, ++seq, "read_board", {});
        send(res, ++seq, "post_message", { kind: "done", text: firstCut });
      } else if (role === "editor" && step === 1) {
        send(res, ++seq, "post_message", { kind: "done", text: feedback });
      } else if ((role === "sound" && step === 2) || (role === "cut" && step === 4) || (role === "editor" && step === 3)) {
        send(res, ++seq, "post_message", { kind: "done", text: results[role] });
      } else {
        send(res, ++seq);
      }
    });
  });

  try {
    fs.mkdirSync(profile);
    fs.mkdirSync(cwd);
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    const address = provider.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback port");
    const url = "http://127.0.0.1:" + address.port + "/v1";
    fs.writeFileSync(path.join(profile, "config.toml"), [
      'model = "gpt-5.4"', 'model_provider = "fixture"', 'openai_base_url = "' + url + '"',
      'check_for_update_on_startup = false', 'cli_auth_credentials_store = "file"',
      '[analytics]', 'enabled = false',
      '[model_providers.fixture]', 'name = "Fixture"', 'base_url = "' + url + '"',
      'wire_api = "responses"', 'requires_openai_auth = false', 'supports_websockets = false',
      'request_max_retries = 0', 'stream_max_retries = 0'
    ].join("\n"));
    vi.stubEnv("CODEX_SWARM_WORKER_NETWORK_ALLOWLIST", "");
    vi.stubEnv("CODEX_SWARM_WORKER_MCP_ALLOWLIST", "");
    const env: NodeJS.ProcessEnv = {
      CODEX_HOME: profile, HOME: profile, USERPROFILE: profile, OPENAI_BASE_URL: url,
      HTTP_PROXY: "http://127.0.0.1:1", HTTPS_PROXY: "http://127.0.0.1:1", NO_PROXY: "127.0.0.1"
    };
    for (const key of ["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "TMP", "TEMP", "TMPDIR"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const runner: BatchRunner = async options => {
      const client = new AppServerClient({ codexBin: codex, cwd: root, env, autoReconnect: false });
      clients.push(client);
      client.onNotification(event => {
        if (event.method === "turn/started") threads.add(event.params.threadId);
      });
      return executeBatch({ ...options, appServerClient: client, timeoutMs: 12000 });
    };
    const members = await proposeTeam(plan.goal, { cwd, profile }, runner, new AbortController().signal);
    planning = false;
    expect(members).toEqual(plan.members);
    expect(threads.size).toBe(1);
    expect(seq).toBe(2);
    expect(fs.readdirSync(cwd)).toEqual([]);
    run = new StudioRun({ ...plan, members }, { cwd, profile }, runner);
    await run.start();
    const paused = run.snapshot();
    expect(paused.status, JSON.stringify(paused.tasks)).toBe("paused");
    expect(paused.tasks.map(t => t.status)).toEqual(["done", "done", "waiting"]);
    expect(posts.editor.length).toBe(0);
    await run.start();
    const snapshot = run.snapshot();
    expect(failures).toEqual([]);
    expect(snapshot.status, JSON.stringify(snapshot.tasks)).toBe("done");
    expect(snapshot.autoUsed).toBe(true);
    expect(threads.size).toBe(6);
    expect([posts.cut.length, posts.sound.length, posts.editor.length]).toEqual([5, 3, 4]);
    // Keep failures compact. Full model request bodies contain tool schemas and platform details.
    const contains = (body: string, ...tokens: string[]) => {
      for (const token of tokens) expect(body.includes(token), "Missing: " + token).toBe(true);
    };
    expect(posts.sound[0].includes(update) || posts.sound[0].includes(note)).toBe(false);
    contains(posts.sound[1], "function_call_output", update, note);
    contains(posts.editor[0], firstCut, results.sound, note);
    contains(posts.cut[3], firstCut, "EXTEND_END_CARD");
    contains(posts.editor[2], results.cut, results.sound);
    expect(posts.editor[2].includes(firstCut)).toBe(false);
    expect(snapshot.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "message", name: "cut", text: expect.stringContaining(update) }),
      expect.objectContaining({ kind: "user", text: note })
    ]));
    expect(snapshot.tasks.map(t => [t.name, t.attempt, t.status, t.result])).toEqual([
      ["cut", 2, "done", results.cut], ["sound", 1, "done", results.sound], ["editor", 2, "done", results.editor]
    ]);
    expect(clients.every(c => !c.isConnected())).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    provider.closeAllConnections();
    await Promise.all(clients.map(c => c.close()));
    await new Promise<void>(resolve => provider.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}, 60000);
