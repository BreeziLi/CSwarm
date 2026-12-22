import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { AppServerClient } from "../../src/protocol/app-server-client.js";
import { resolveCodexBinary } from "../../src/protocol/binary-resolver.js";
import { createNativeExecutor } from "../../src/research/run/native.js";

const codex = resolveCodexBinary();
const sample = { summary: "Synthetic tally", citations: ["fixture"], metrics: [
  { label: "completed", numerator: 2, denominator: 3 }
] };

// Exercise real native thread/fork, turn/start, dynamic tool RPC and teardown.
// The only Responses provider is this fixture. There is no login or inference.
it.skipIf(!path.isAbsolute(codex))("round-trips a research assignment through Codex and loopback Responses SSE", async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "cswarm-loopback-"));
  const posts: string[] = [];
  const provider = http.createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/responses" || request.headers.authorization) {
      response.writeHead(404).end();
      return;
    }
    let text = "";
    request.setEncoding("utf8");
    request.on("data", chunk => { text += chunk; });
    request.on("end", () => {
      posts.push(text);
      const id = "resp_" + posts.length;
      const item = posts.length === 1 ? {
        type: "function_call", id: "fc_1", call_id: "call_1", name: "post_message",
        arguments: JSON.stringify({ kind: "done", text: JSON.stringify(sample) })
      } : {
        type: "message", id: "msg_1", role: "assistant",
        content: [{ type: "output_text", text: "Complete." }]
      };
      const events = [
        { type: "response.created", response: { id } },
        { type: "response.output_item.done", output_index: 0, item },
        { type: "response.completed", response: { id, status: "completed", output: [item] } }
      ];
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.end(events.map(e => "data: " + JSON.stringify(e) + "\n\n").join(""));
    });
  });

  try {
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    const address = provider.address();
    if (!address || typeof address === "string") throw new Error("Missing fixture port.");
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
    for (const key of ["PATH","PATHEXT","SYSTEMROOT","WINDIR","COMSPEC","TMP","TEMP","TMPDIR"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const client = new AppServerClient({ codexBin: codex, cwd: profile, env, autoReconnect: false });
    const exec = createNativeExecutor({ profile, appServerClient: client, timeoutMs: 14000 });
    const replies = await exec([{
      id: "author:statistician:1", kind: "author", role: "statistician", task: "statistician", attempt: 1,
      spec: { version: "demo", plan: { goal: "example" }, evidence: [{ id: "fixture", text: "2/3" }] },
      prompt: "Count synthetic observations CSWARM_LOOPBACK_2_OF_3. Return JSON via post_message."
    }]);
    expect(replies).toEqual([{ id: "author:statistician:1", worker: expect.stringMatching(/^rs-/), text: JSON.stringify(sample) }]);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toContain("CSWARM_LOOPBACK_2_OF_3");
    const tools: Array<{ name?: string; type: string }> = JSON.parse(posts[0]).tools;
    const names = tools.map(tool => tool.name ?? tool.type);
    expect(names).toContain("post_message");
    // Native releases may also expose intrinsic helpers such as view_image.
    for (const name of ["swarm", "read_board", "spawn_agent", "exec_command", "shell", "shell_command",
      "local_shell", "apply_patch", "web_search", "web_search_preview"]) {
      expect(names).not.toContain(name);
    }
    expect(posts[1]).toContain("function_call_output");
    expect(posts[1]).toContain("Result received");
    expect(client.isConnected()).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    provider.closeAllConnections();
    await new Promise<void>(resolve => provider.close(() => resolve()));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}, 25000);
