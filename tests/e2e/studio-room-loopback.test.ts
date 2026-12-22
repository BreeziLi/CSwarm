import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { AppServerClient } from "../../src/protocol/app-server-client.js";
import { resolveCodexBinary } from "../../src/protocol/binary-resolver.js";
import { openRoom } from "../../src/studio/room.js";
import type { Room } from "../../src/studio/room-types.js";

const codex = resolveCodexBinary();
const firstCut = "CUT_V1_15S";
const firstSound = "SOUND_V1_15S";
const instruction = "@cut 为片尾增加两秒 USER_CREDIT_2S";
const handover = "@sound 请将音轨同步延长到十七秒 NEED_SOUND_17S";
const finalSound = "SOUND_V2_17S";
const verdict = "REVIEWED_17S";

// Only the model replies are simulated. Native Codex issues the actual tool
// calls, preserves each conversation, and sends the tool results to this server.
function reply(response: http.ServerResponse, seq: number, tool?: string, args?: object) {
  const id = "resp_" + seq;
  const item = tool
    ? { type: "function_call", id: "fc_" + seq, call_id: "call_" + seq, name: tool, arguments: JSON.stringify(args) }
    : { type: "message", id: "msg_" + seq, role: "assistant", content: [{ type: "output_text", text: "Complete." }] };
  const events = [
    { type: "response.created", response: { id } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id, status: "completed", output: [item] } }
  ];
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  response.end(events.map(event => "data: " + JSON.stringify(event) + "\n\n").join(""));
}

it.skipIf(!path.isAbsolute(codex))("wakes parked Codex room members via user and peer mentions without replacing either thread", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "studio-room-test-"));
  const profile = path.join(root, "profile");
  const cwd = path.join(root, "project");
  const threads: string[] = [];
  const completed = new Set<string>();
  const failures: string[] = [];
  const posts: Record<"cut" | "sound" | "reviewer", string[]> = { cut: [], sound: [], reviewer: [] };
  const first: Partial<Record<keyof typeof posts, http.ServerResponse>> = {};
  let seq = 0;
  let client: AppServerClient | undefined;
  let room: Room | undefined;
  const provider = http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/responses" || req.headers.authorization) {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      const role = /\[swarm initial assignment #\d+ for @(cut|sound|reviewer)\]/.exec(body)?.[1];
      if (role !== "cut" && role !== "sound" && role !== "reviewer") {
        failures.push("Missing initial assignment in conversation history");
        res.writeHead(400).end();
        return;
      }
      const step = posts[role].push(body);
      if (role === "reviewer") {
        if (step === 1) reply(res, ++seq, "read_board", {});
        else if (step === 2) reply(res, ++seq, "post_message", { kind: "done", text: verdict });
        else reply(res, ++seq);
      } else if (step === 1) {
        // Neither initial request can finish before its peer has actually started.
        first[role] = res;
        if (first.cut && first.sound) {
          reply(first.cut, ++seq, "post_message", { kind: "done", text: firstCut });
          reply(first.sound, ++seq, "post_message", { kind: "done", text: firstSound });
        }
      } else if (role === "cut" && step === 3) {
        reply(res, ++seq, "read_board", {});
      } else if (role === "cut" && step === 4) {
        reply(res, ++seq, "post_message", { kind: "question", text: handover });
      } else if (role === "sound" && step === 3) {
        reply(res, ++seq, "post_message", { kind: "done", text: finalSound });
      } else {
        reply(res, ++seq);
      }
    });
  });

  try {
    fs.mkdirSync(cwd);
    fs.mkdirSync(profile);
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
    client = new AppServerClient({ codexBin: codex, cwd: root, env, autoReconnect: false, requestTimeoutMs: 12000 });
    client.onNotification(event => {
      if (event.method === "turn/started") threads.push(event.params.threadId);
      if (event.method === "turn/completed" && event.params.turn.status === "completed") completed.add(event.params.turn.id);
    });
    const active = await openRoom({
      cwd, profile, goal: "准备一条十五秒短片，分别安排镜头与音轨。", appServerClient: client,
      members: [
        { name: "cut", label: "剪辑师", brief: "安排镜头时间线。", review: false, dependsOn: [] },
        { name: "sound", label: "声音设计", brief: "安排音轨时间线。", review: false, dependsOn: [] }
      ],
      maxTurns: 8
    });
    room = active;
    const parked = async (expectedTurns: number, expectedMembers = 2) => vi.waitFor(() => {
      const view = active.snapshot();
      expect(failures).toEqual([]);
      expect(view.issue).toBeFalsy();
      expect(view.turns).toBe(expectedTurns);
      expect(completed.size).toBe(expectedTurns);
      expect(view.members.map(m => m.state)).toEqual(Array(expectedMembers).fill("waiting"));
    }, { timeout: 12000, interval: 60 });
    await parked(2);
    expect(new Set(threads).size).toBe(2);
    expect([posts.cut.length, posts.sound.length]).toEqual([2, 2]);
    expect(active.snapshot().messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "cut", text: firstCut }),
      expect.objectContaining({ name: "sound", text: firstSound })
    ]));

    await active.post(instruction);
    await parked(4);
    expect([posts.cut.length, posts.sound.length]).toEqual([5, 4]);
    expect(threads).toHaveLength(4);
    expect(threads.slice(2).sort()).toEqual(threads.slice(0, 2).sort());
    // Avoid printing full native request bodies in test logs.
    expect(posts.cut[2].includes("USER_CREDIT_2S")).toBe(true);
    const readContains = (request: string, text: string) => {
      const input = JSON.parse(request).input as Array<{ type: string; output?: unknown }>;
      const toolResults = input.filter(item => item.type === "function_call_output");
      expect(JSON.stringify(toolResults.at(-1)?.output ?? "").includes(text)).toBe(true);
    };
    readContains(posts.cut[3], firstSound);
    expect(posts.sound[2].includes("NEED_SOUND_17S")).toBe(true);
    // A reviewer joining later can recover the current state from the same board.
    await active.add([{ name: "reviewer", label: "终审", brief: "核对调整后的音轨。", review: true, dependsOn: [] }]);
    await parked(5, 3);
    expect(threads).toHaveLength(5);
    expect(new Set(threads).size).toBe(3);
    expect(seq).toBe(12);
    readContains(posts.reviewer[1], finalSound);
    const messages = active.snapshot().messages;
    expect(messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "user", text: instruction, targets: ["cut"] }),
      expect.objectContaining({ name: "cut", text: handover, targets: ["sound"] }),
      expect.objectContaining({ name: "sound", text: finalSound }),
      expect.objectContaining({ name: "reviewer", text: verdict })
    ]));
    expect(messages.every((m, i) => i === 0 || m.seq > messages[i - 1].seq)).toBe(true);
    await active.close();
    room = undefined;
    expect(client.isConnected()).toBe(false);
    expect(fs.readdirSync(cwd)).toEqual([]);
  } finally {
    provider.closeAllConnections();
    await room?.close();
    await client?.close();
    await new Promise<void>(resolve => provider.close(() => resolve()));
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}, 60000);
