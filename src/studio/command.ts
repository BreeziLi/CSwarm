import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { launchStudio } from "./host.js";
import { inspectPlan, inspectBatch } from "./inspect.js";
import { executeBatch } from "./runtime.js";
import { studioProfile } from "./profile.js";
import { openRoom } from "./room.js";

export async function runStudio(args: string[], options: {
  stdout: NodeJS.WritableStream; stderr: NodeJS.WritableStream; profile: string;
  open: (url: string) => void | Promise<void>; signal?: AbortSignal;
}) {
  try {
    const { values } = parseArgs({ args, options: {
      project: { type: "string" }, profile: { type: "string" },
      "no-open": { type: "boolean" }, help: { type: "boolean", short: "h" }
    } });
    if (values.help) {
      options.stdout.write("codex-swarm studio [--project DIR] [--profile DIR] [--no-open]\n本机多项目协作台。连接持续到 Ctrl+C。仅在页面确认派工后调用模型。\n");
      return 0;
    }
    const profile = path.resolve(values.profile ?? options.profile);
    const server = await launchStudio({
      cwd: path.resolve(values.project ?? "."), profile, runner: executeBatch, openRoom, account: studioProfile(profile),
      inspect: { plan: inspectPlan, runner: inspectBatch }, html: fs.readFileSync(new URL("../swarm.html", import.meta.url), "utf8")
    });
    options.stdout.write("CSwarm 仅供本机使用，请勿分享此私有网址。Ctrl+C 停止服务。\n" + server.url + "\n");
    try {
      await new Promise<void>(resolve => {
        const stop = () => {
          process.off("SIGINT", stop);
          process.off("SIGTERM", stop);
          options.signal?.removeEventListener("abort", stop);
          resolve();
        };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        options.signal?.addEventListener("abort", stop, { once: true });
        if (options.signal?.aborted) return stop();
        if (!values["no-open"]) void Promise.resolve().then(() => options.open(server.url))
          .catch(() => options.stderr.write("请手动打开上面的本机网址。\n"));
      });
    } finally { await server.close(); }
    return 0;
  } catch (e) {
    options.stderr.write((e instanceof Error ? e.message : "启动失败。") + "\n");
    return 1;
  }
}
