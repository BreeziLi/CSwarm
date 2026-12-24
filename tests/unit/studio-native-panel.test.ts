import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = promisify(execFile);

describe("native skill panel example", () => {
  const skill = fs.readFileSync(new URL("../../native/cswarm/SKILL.md", import.meta.url), "utf8");
  const example = Array.from(skill.matchAll(/^```js\r?\n([\s\S]*?)^```/gm), match => match[1])
    .find(code => code.includes("open_in_codex"));
  const token = "abcdef".repeat(6);
  const url = `http://127.0.0.1:43210/${token}/native`;

  async function simulate(output: string, ...chunks: string[]) {
    if (!example) throw Error("Missing native panel example");
    const text = vi.fn();
    const launch = vi.fn(async () => ({ output, session_id: 42 }));
    const poll = vi.fn(async () => {
      if (!chunks.length) throw Error("Unexpected poll");
      return { output: chunks.shift() };
    });
    const open = vi.fn(async () => ({ isError: false, content: [{ type: "text", text: "queued " + url }] }));
    const tools = { exec_command: launch, write_stdin: poll, mcp__codex_app__open_in_codex: open };
    await runInNewContext(`(async () => {\n${example}\n})()`, { tools, text, console: { log: text, error: text } });
    expect(launch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      cmd: expect.stringContaining("--auto --wait-visible")
    }));
    expect(JSON.stringify(text.mock.calls)).not.toContain(token);
    return { text, poll, open };
  }

  it("waits on the same session for a complete line and sends a queued request only once", async () => {
    const { poll, open, text } = await simulate("", "", url.slice(0, 32), url.slice(32) + "\r\nnext\n");
    expect(poll).toHaveBeenCalledTimes(3);
    for (const args of poll.mock.calls) expect(args).toEqual([expect.objectContaining({ session_id: 42, chars: "" })]);
    expect(open).toHaveBeenCalledExactlyOnceWith({ target: { type: "browser", url }, placement: "right" });
    expect(text).toHaveBeenCalledExactlyOnceWith({ sid: 42, requested: true });
  });

  it.each([
    ["suppressed", "suppressed"],
    ["remote", url.replace("127.0.0.1", "example.invalid")],
    ["invalid port", url.replace("43210", "65536")],
    ["zero port", url.replace("43210", "0")],
    ["malformed", url.replace(token, token.slice(1))],
    ["unexpected query", url + "?retry=1"]
  ])("ignores a %s first line even when followed by a valid address", async (_, first) => {
    const { poll, open } = await simulate(first + "\n" + url + "\n");
    expect(poll).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe("native board automatic panel", () => {
  let dir: string, script: string, status: string;
  const children = new Set<ChildProcess>();
  const options = () => ({
    cwd: dir, windowsHide: true, timeout: 15_000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir, CODEX_HOME: dir }
  });
  function team(name: string) {
    const file = path.join(dir, name, "status.json");
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify({ members: [{ id: "root" }], events: [] }));
    return file;
  }
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "studio-panel-"));
    script = path.join(dir, "board.cjs");
    await build({
      entryPoints: [fileURLToPath(new URL("../../native/cswarm/scripts/board.cjs", import.meta.url))],
      platform: "node", bundle: true, format: "cjs", target: "node22", outfile: script
    });
    fs.copyFileSync(new URL("../../src/studio/ui/index.html", import.meta.url), path.join(dir, "studio.html"));
    status = team("first team");
  });
  async function stop(child: ChildProcess) {
    if (!children.has(child)) return;
    const closed = once(child, "close");
    child.kill();
    await closed;
  }
  afterEach(async () => {
    await Promise.all(Array.from(children, stop));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  // Avoid passing temporary script stack frames to Vitest after fixture cleanup.
  function diagnostic(error: string) {
    return error.split(/\r?\n/).find(line => /^\w*Error:/.test(line)) || error.trim().split("\n")[0] || "No panel response";
  }
  async function state(file = status) {
    try {
      return (await run(process.execPath, [script, file, "--panel-status"], options())).stdout.trim();
    } catch (error) {
      throw Error(diagnostic(String(error)));
    }
  }
  async function start(file = status, args = ["--auto"]) {
    const child = spawn(process.execPath, [script, file, ...args], options());
    children.add(child);
    child.once("close", () => children.delete(child));
    let error = "";
    child.stderr.on("data", chunk => { error += chunk; });
    const closed = once(child, "close");
    const lines = createInterface({ input: child.stdout });
    const line = await Promise.race([
      once(lines, "line").then(([value]) => String(value)),
      closed.then(() => { throw Error(diagnostic(error)); })
    ]);
    if (line === "suppressed") {
      expect(await closed, error).toEqual([0, null]);
    } else {
      expect(line).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]+\/native$/);
    }
    return { child, line };
  }

  it("issues once per team, persists across server restarts and allows a manual reopen", async () => {
    expect(await state()).toBe("none");
    const preview = path.join(dir, "preview.html");
    fs.writeFileSync(preview, "<p>team preview</p>");
    const first = await start(status, ["--auto", preview]);
    expect(first.line).not.toBe("suppressed");
    expect(await (await fetch(new URL("preview", first.line))).text()).toBe("<p>team preview</p>");
    expect(await state()).toBe("issued");
    const marker = fs.readFileSync(status + ".panel", "utf8");
    expect(marker).not.toContain("http://");
    expect(marker).not.toContain(new URL(first.line).pathname.split("/")[1]);
    expect((await start()).line).toBe("suppressed");
    await stop(first.child);
    fs.writeFileSync(status, JSON.stringify({ members: [{ id: "root" }], events: [{ by: "root", text: "update" }] }));
    expect((await start(status, ["--auto", "--wait-visible"])).line).toBe("suppressed");
    const manual = await start(status, ["--reopen"]);
    expect((await fetch(manual.line)).status).toBe(200);
    const other = team("second team");
    expect(await state(other)).toBe("none");
    expect((await start(other)).line).not.toBe("suppressed");
  });

  it("honors a manual open before an automatic launcher has claimed this team", async () => {
    const manual = await start(status, ["--reopen"]);
    expect((await fetch(manual.line)).status).toBe(200);
    await stop(manual.child);
    expect((await start()).line).toBe("suppressed");
    expect((await start(status, ["--reopen"])).line).not.toBe("suppressed");
  });

  it("allows only one simultaneous launcher to issue the panel", async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => start()));
    expect(results.filter(result => result.line === "suppressed")).toHaveLength(3);
    expect(await state()).toBe("issued");
  });

  it.each(["invalid", "hard-linked"])("fails closed on a %s panel record", async kind => {
    const marker = status + ".panel";
    const content = kind === "invalid" ? "private-test-token" : "visible\n";
    fs.writeFileSync(marker, content);
    if (kind === "hard-linked") fs.linkSync(marker, path.join(dir, "alias"));
    expect((await start()).line).toBe("suppressed");
    expect(fs.readFileSync(marker, "utf8")).toBe(content);
    await expect(run(process.execPath, [script, status, "--panel-status"], options())).rejects.toMatchObject({
      killed: false, stdout: "", stderr: expect.not.stringMatching(/private-test-token|http:\/\//)
    });
  });

  it("does not consume the first launch when the template is missing", async () => {
    const html = path.join(dir, "studio.html");
    fs.renameSync(html, html + ".bak");
    await expect(run(process.execPath, [script, status, "--auto"], options())).rejects.toMatchObject({ killed: false });
    fs.renameSync(html + ".bak", html);
    expect(await state()).toBe("none");
    expect((await start()).line).not.toBe("suppressed");
  });

  it("distinguishes a request from a loaded or visible panel and rejects forged receipts", async () => {
    const { child, line } = await start();
    const origin = new URL(line).origin;
    const headers = { origin, "x-cswarm-panel": "1" };
    const visible = new URL("panel/visible", line);
    const loaded = new URL("panel/loaded", line);
    expect((await fetch(line)).status).toBe(200);
    expect(await state()).toBe("connected");
    for (const response of [
      await fetch(visible),
      await fetch(visible, { method: "POST", headers: { origin } }),
      await fetch(visible, { method: "POST", headers: { "x-cswarm-panel": "1" } }),
      await fetch(visible, { method: "POST", headers: { ...headers, origin: "https://example.invalid" } }),
      await fetch(new URL("/wrong/panel/visible", line), { method: "POST", headers })
    ]) expect([403, 404]).toContain(response.status);
    expect(await state()).toBe("connected");
    const post = { method: "POST", headers };
    expect((await fetch(loaded, post)).status).toBe(204);
    expect(await state()).toBe("loaded");
    expect((await fetch(visible, post)).status).toBe(204);
    expect((await fetch(loaded, post)).status).toBe(204);
    expect((await fetch(line)).status).toBe(200);
    await stop(child);
    expect(await state()).toBe("visible");
    expect((await start()).line).toBe("suppressed");
  });
});
