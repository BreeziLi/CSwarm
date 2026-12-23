import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { isPathWithinRoots } from "../shared/paths.js";
import { proposeTeam } from "./lead.js";
import { memberSchema } from "./planner.js";
import { routingSchema } from "./routing.js";
import { StudioRun } from "./run.js";
import type { BatchRunner, Plan } from "./types.js";
import { Conversation } from "./conversation.js";
import { listenInBrowser } from "./listen.js";
import type { RoomFactory } from "./room-types.js";
import type { StudioProfile } from "./profile.js";

const optionalRouting = routingSchema.optional();
const planSchema = z.object({
  goal: z.string(), members: z.array(memberSchema), concurrency: z.number(), write: z.boolean(),
  writer: z.string().optional(), autoRevise: z.boolean().optional(), routing: optionalRouting
}).strict();

export function localProject(input: string, profile: string) {
  if (typeof input !== "string" || !path.isAbsolute(input) || /^[\\/]{2}|[\x00-\x1f]/.test(input))
    throw new Error("请输入本机项目文件夹的绝对路径。");
  let cwd: string;
  try {
    cwd = fs.realpathSync.native(input);
    if (!fs.statSync(cwd).isDirectory()) throw new Error();
  } catch { throw new Error("找不到可用的本机项目目录。"); }
  if (cwd === path.parse(cwd).root || /^(?:\\\\|\/\/)/.test(cwd)
      || isPathWithinRoots(os.homedir(), [cwd])
      || [profile, path.join(os.homedir(), ".codex"), path.join(os.homedir(), ".cswarm")]
        .some(p => isPathWithinRoots(p, [cwd]) || isPathWithinRoots(cwd, [p])))
    throw new Error("请选择具体项目目录，避开系统根、个人主目录及 Codex 配置目录。");
  return cwd;
}

interface StudioOptions {
  cwd: string;
  profile: string;
  runner: BatchRunner;
  inspect: { plan: Plan; runner: BatchRunner };
  html: string;
  openRoom?: RoomFactory;
  account?: StudioProfile;
}

export async function launchStudio(options: StudioOptions) {
  const token = randomBytes(32).toString("hex");
  const profile = path.resolve(options.profile);
  let cwd = localProject(options.cwd, profile);
  let run: StudioRun | undefined;
  let runId = randomUUID();
  let mode: "inspect" | "codex" | null = null;
  let pending: Promise<void> | undefined;
  let planner: AbortController | undefined;
  let issue = "";
  let origin = "";
  const rooms = new Map<string, Conversation>();
  const overview = () => Array.from(rooms.values(), room => room.summary()).reverse();
  const state = () => ({
    cwd, profile, profileExists: Boolean(fs.statSync(profile, { throwIfNoEntry: false })?.isDirectory()),
    runId, mode, issue, planning: !!planner, run: run?.snapshot() ?? null,
    rooms: overview(), login: options.account?.status() ?? "unknown"
  });
  const track = (work: Promise<void>) => {
    pending = work.catch(e => { issue = e instanceof Error ? e.message : "任务失败"; })
      .finally(() => { pending = undefined; });
  };
  const action = async (body: Record<string, unknown>) => {
    if (body.action === "state") return state();
    if (body.runId !== runId) throw new Error("团队已变化，请刷新页面。");
    const { action, text, name } = body;
    if (typeof action !== "string") throw new Error("操作格式错误。");
    if (action === "check-login" || action === "login") {
      if (!options.account) throw new Error("当前运行环境没有账户服务。");
      if (action === "login") {
        if (body.confirm !== true) throw new Error("请确认登录独立配置。");
        options.account.login();
      } else options.account.check();
      return state();
    }
    if (action === "room-start") {
      if (!options.openRoom || body.cwd !== cwd || localProject(cwd, profile) !== cwd) throw new Error("请核对当前项目。");
      const strategy = z.enum(["smart","fast","inspect"]).parse(body.strategy);
      if (strategy !== "inspect") {
        if (body.confirm !== true) throw new Error("请确认调用模型和回合限制。");
        if (["checking", "needed", "pending"].includes(options.account?.status() ?? "unknown"))
          throw new Error("请先完成独立 Codex 账户登录。");
        if (Array.from(rooms.values()).filter(r => !r.closed && r.summary().strategy !== "inspect").length >= 3)
          throw new Error("已同时保留三支团队，请先结束一个会话。");
      }
      if (rooms.size >= 16) throw new Error("本次已保留 16 个会话。请先导出并移除不再需要的记录。");
      const room = new Conversation({
        cwd, profile, goal: z.string().parse(text), strategy, maxTurns: z.number().int().parse(body.maxTurns),
        routing: strategy === "inspect" ? undefined : optionalRouting.parse(body.routing),
        open: options.openRoom, runner: options.runner, inspect: options.inspect
      });
      rooms.set(room.id, room);
      return { room: room.snapshot(), rooms: overview() };
    }
    if (action.startsWith("room-")) {
      const room = rooms.get(z.string().parse(body.id));
      if (!room) throw new Error("该会话已移除。");
      if (action === "room-close") await room.close();
      else if (action === "room-apply") {
        const summary = room.summary();
        if (body.confirm !== true || body.allowWriter !== "delivery-owner" ||
            body.cwd !== summary.cwd || localProject(summary.cwd, profile) !== summary.cwd)
          throw new Error("请先核对本次写入的项目与负责人。");
        if (Array.from(rooms.values()).some(r => r.writing) || (pending && run?.snapshot().plan.write))
          throw new Error("已有写入任务，请等它完成。");
        room.apply(z.number().int().positive().parse(body.seq), z.string().parse(body.text));
      }
      else if (action === "room-drop") {
        if (!room.closed || body.confirm !== true) throw new Error("先结束会话，再确认移除记录。");
        rooms.delete(room.id);
        return { rooms: overview() };
      } else if (action === "room-post") {
        const project = room.summary().cwd;
        if (localProject(project, profile) !== project) throw new Error("会话项目目录已变化。");
        await room.send(z.string().parse(text));
      }
      else if (action !== "room-view") throw new Error("无效会话操作。");
      return { room: room.snapshot(), rooms: overview() };
    }
    if (action === "cancel-plan" && planner) {
      planner.abort();
      return state();
    }
    if (planner) throw new Error("主控正在读取项目，请稍候。");
    if (["start", "inspect", "project", "plan", "reset"].includes(String(action))) {
      if (pending || (run && !["done","stopped"].includes(run.snapshot().status)))
        throw new Error("请先停止当前队伍。");
      if (action === "reset") {
        runId = randomUUID();
        run = undefined;
        mode = null;
        issue = "";
        return state();
      }
      if (run) throw new Error("请先新建任务。");
      if (action === "project") {
        cwd = localProject(z.string().parse(text), profile);
        runId = randomUUID();
        return state();
      }
      if (localProject(cwd, profile) !== cwd || body.cwd !== cwd) throw new Error("项目目录已变化，请重新选择。");
      if (action !== "inspect" && body.confirm !== true) throw new Error("请先确认模型调用。");
      if (action === "plan") {
        planner = new AbortController();
        try {
          const members = await proposeTeam(z.string().parse(text), { cwd, profile }, options.runner, planner.signal,
            optionalRouting.parse(body.routing));
          return { members };
        } finally { planner = undefined; }
      }
      const inspection = action === "inspect";
      const plan = inspection ? options.inspect.plan : planSchema.parse(body.plan);
      if (plan.write && body.allowWriter !== plan.writer) throw new Error("请确认项目写入负责人。");
      if (plan.write && Array.from(rooms.values()).some(r => r.writing)) throw new Error("已有写入任务，请等它完成。");
      run = new StudioRun(plan, { cwd, profile }, inspection ? options.inspect.runner : options.runner);
      mode = inspection ? "inspect" : "codex";
      runId = randomUUID();
      track(run.start());
      return state();
    }
    if (!run) throw new Error("没有可操作的任务。");
    if ((action === "resume" || action === "redo") && localProject(cwd, profile) !== cwd)
      throw new Error("项目目录已变化，请重新选择。");
    if ((action === "resume" || action === "redo") && run.snapshot().plan.write &&
        Array.from(rooms.values()).some(r => r.writing)) throw new Error("已有写入任务，请等它完成。");
    if (action === "pause") run.pause();
    else if (action === "stop") run.stop();
    else if (action === "resume") {
      if (pending || !["blocked", "paused"].includes(run.snapshot().status)) throw new Error("当前不可继续。");
      if (mode === "codex" && body.confirm !== true) throw new Error("请确认继续派工。");
      track(run.start());
    } else if (mode === "codex" && action === "note") run.note(z.string().parse(text));
    else if (mode === "codex" && action === "add" && body.confirm === true) run.add(memberSchema.parse(body.member));
    else if (mode === "codex" && action === "redo" && body.confirm === true) {
      if (pending) throw new Error("请等待当前批次结束。");
      track(run.redo(z.string().parse(name), z.string().parse(text)));
    } else throw new Error("当前操作不可用。");
    return state();
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(data));
    };
    const site = req.headers["sec-fetch-site"];
    if (!origin || "http://" + req.headers.host !== origin ||
        (req.headers.origin !== undefined && req.headers.origin !== origin) ||
        (site && site !== "same-origin" && !(site === "none" && req.method === "GET")))
      return json(403, { error: "仅接受本机访问。" });
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(options.html);
    }
    if (req.method === "GET" && req.url === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    if (req.url !== "/api" || req.method !== "POST" || req.headers.origin !== origin
      || req.headers.authorization !== "Bearer " + token || req.headers["content-type"] !== "application/json")
      return json(403, { error: "请使用本机启动窗口提供的完整地址。" });
    try {
      const data: Buffer[] = [];
      let size = 0;
      for await (const piece of req) {
        size += piece.length;
        if (size > 128 * 1024) return json(413, { error: "请求内容过长。" });
        data.push(piece);
      }
      const body = JSON.parse(Buffer.concat(data).toString("utf8"));
      if (!body || typeof body !== "object" || Array.isArray(body))
        return json(400, { error: "请求格式不正确。" });
      const result = await action(body);
      json(200, result);
    } catch (e) {
      json(400, { error: e instanceof Error && !(e instanceof z.ZodError) && !(e instanceof SyntaxError)
        ? e.message : "请求格式不正确。" });
    }
  });
  origin = await listenInBrowser(server);
  return {
    url: origin + "/#" + token,
    async close() {
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      planner?.abort();
      run?.stop();
      options.account?.close();
      server.closeAllConnections();
      await Promise.all([closed, pending, ...Array.from(rooms.values(), room => room.close())]);
    }
  };
}
