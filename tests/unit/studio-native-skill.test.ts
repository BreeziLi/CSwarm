import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createServer } from "node:http";
import { listenInBrowser } from "../../src/studio/listen.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { memberStates, messageLabels, replayFrame } from "../../src/studio/pane-data.js";
import { saveRouting } from "../../src/studio/preferences.js";

const read = (file: string) => readFileSync(new URL("../../" + file, import.meta.url), "utf8");

describe("CSwarm in Codex", () => {
  it("releases ephemeral ports reserved by the browser before returning the URL", async () => {
    const server = createServer((_req, res) => res.end("ok"));
    const address = server.address.bind(server);
    const ports = [6666, 6667, 10080];
    server.address = () => ports.length
      ? { address: "127.0.0.1", family: "IPv4", port: ports.shift()! } : address();
    try {
      const origin = await listenInBrowser(server);
      expect(ports).toHaveLength(0);
      expect(await (await fetch(origin)).text()).toBe("ok");
    } finally {
      server.close();
    }
  });

  it("keeps the daily skill, launcher and studio shortcut consistent", () => {
    expect(read("native/cswarm/SKILL.md")).toMatch(/^name: cswarm\s*$/m);
    expect(read("native/cswarm/agents/openai.yaml")).toContain("$cswarm ");
    expect(read("src/studio/ui/app.js")).toContain("$cswarm ${data.goal}");
    expect(read("CSwarm.cmd")).toContain("studio");
  });

  it("ships the native panel and documents a snapshot with real Studio handoff fields", () => {
    const skill = read("native/cswarm/SKILL.md");
    expect(skill).toContain("scripts/board.cjs");
    expect(skill).toContain("open_in_codex");
    expect(read("native/cswarm/scripts/board.cjs")).toContain("studio.html");
    expect(read("scripts/copy-assets.mjs")).toMatch(/nativeSkill,\s*["']scripts["'],\s*["']studio\.html["']/);

    const example = /```json\s+([\s\S]+?)\s+```/.exec(skill)?.[1];
    const id = z.string().regex(/^[a-z][a-z0-9_-]*$/);
    const text = z.string().trim().min(1);
    const snapshot = z.object({
      title: text, goal: text, completed: z.boolean(),
      members: z.array(z.object({
        id, role: text, task: text, status: text, dependsOn: z.array(id).default([])
      })).min(2),
      events: z.array(z.object({
        by: id, to: z.array(id), text, kind: text, at: z.number().int().positive()
      })).min(1)
    }).parse(JSON.parse(example ?? "null"));
    const names = new Set(snapshot.members.map(member => member.id));
    expect(names.size).toBe(snapshot.members.length);
    expect(names.has("root")).toBe(true);
    for (const member of snapshot.members) {
      expect(["done", ...Object.keys(memberStates)]).toContain(member.status);
      for (const dependency of member.dependsOn) expect(names.has(dependency)).toBe(true);
    }
    const posts = snapshot.events.map(({ by, to, text, kind, at }, i) => {
      for (const name of [by, ...to]) expect(names.has(name)).toBe(true);
      expect(Object.keys(messageLabels)).toContain(kind);
      return { seq: i + 1, name: by, targets: to, text, kind, at };
    });
    const { edges } = replayFrame(posts, null);
    expect(edges.some(edge => edge.to === "root")).toBe(true);
    expect(edges.some(edge => edge.from === "root")).toBe(true);
  });

  it("plans a UTF-8 task from stdin and hands both independent results to review", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cswarm-skill-"));
    const outfile = join(dir, "team.cjs");
    try {
      await build({
        entryPoints: [fileURLToPath(new URL("../../src/studio/native-plan.ts", import.meta.url))],
        platform: "node", bundle: true, format: "cjs", target: "node22", outfile
      });
      const input = "$cswarm 给论文的消融实验做统计分析，复核指标分母";
      const env={...process.env,HOME:dir,USERPROFILE:dir};
      const result = execFileSync(process.execPath, [outfile], { input, encoding: "utf8",env });
      expect(JSON.parse(result)).toMatchObject({
        template: "research", stage: "analysis", batches: [["statistician", "sources"], ["reviewer"]]
      });
      expect(result).not.toContain("$cswarm");
      const file=join(dir,"team.json");
      const status={writer:"",members:[
        {id:"root",status:"working",role:"主控",task:"协调"},
        {id:"inventory",status:"pending",role:"清点",task:"批量提取日志",tier:"routine"},
        {id:"check",status:"pending",role:"把关",task:"验收",review:true,dependsOn:["inventory"]}
      ], models:[{id:"strong",efforts:["high"],best:true},{id:"light",efforts:["low"],fast:true}]};
      const launch=()=>{
        writeFileSync(file,JSON.stringify({...status,writer:status.writer||undefined}));
        return JSON.parse(execFileSync(process.execPath,[outfile,"--pending",file],{encoding:"utf8",env}));
      };
      expect(launch()).toMatchObject([{id:"inventory",spawn:{reasoning_effort:"low"}}]);
      saveRouting({mode:"economy"},file);
      expect(launch()).toMatchObject([{id:"inventory",spawn:{model:"light",reasoning_effort:"low"}}]);
      status.writer="inventory";
      expect(launch()).toMatchObject([{id:"inventory",spawn:{model:"strong",reasoning_effort:"high"}}]);
      status.members[1].status="working";
      expect(launch()).toEqual([]);
      status.members[1].status="done";
      expect(launch()).toMatchObject([{id:"check",spawn:{model:"strong",reasoning_effort:"high"}}]);
      status.members[2].status="done";
      expect(launch()).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
});
