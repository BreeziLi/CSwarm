// Modified by CSwarm from Anthemy/codex-swarm.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");

if (process.argv.includes("--clean")) {
  fs.rmSync(distDir, { recursive: true, force: true });
  process.exit(0);
}

const from = path.join(root, "src", "ui", "static");
const to = path.join(distDir, "ui", "static");
fs.mkdirSync(to, { recursive: true });
for (const name of fs.readdirSync(from)) {
  fs.copyFileSync(path.join(from, name), path.join(to, name));
}

// A self-contained file works from file:// without installing a profile or starting a server.
const ui = path.join(root, "src", "research", "ui");
const bundle = await build({
  entryPoints: [path.join(ui, "app.js")], bundle: true, platform: "browser",
  format: "iife", target: "es2022", write: false, minify: true, legalComments: "inline"
});
const html = fs.readFileSync(path.join(ui, "index.html"), "utf8")
  .replace("/* CSS */", () => fs.readFileSync(path.join(ui, "style.css"), "utf8"))
  .replace("/* APP */", () => bundle.outputFiles[0].text);
fs.writeFileSync(path.join(distDir, "research.html"), html);

const studio = path.join(root, "src", "studio", "ui");
const app = await build({
  entryPoints: [path.join(studio, "app.js")], bundle: true, platform: "browser",
  format: "iife", target: "es2022", write: false, minify: true, legalComments: "inline"
});
const studioPage = fs.readFileSync(path.join(studio, "index.html"), "utf8")
  .replace("/* CSS */", () => ["style.css","chat.css","pane.css","policy.css","recap.css"].map(file =>
    fs.readFileSync(path.join(studio, file), "utf8")).join("\n"))
  .replace("/* APP */", () => app.outputFiles[0].text);
fs.writeFileSync(path.join(distDir, "swarm.html"), studioPage);

// The in-chat skill is separate from the optional MCP profile in skills/swarm.
const nativeSkill = path.join(distDir, "native", "cswarm");
fs.cpSync(path.join(root, "native", "cswarm"), nativeSkill, { recursive: true });
await build({
  entryPoints: [path.join(root, "src", "studio", "native-plan.ts")], platform: "node",
  bundle: true, target: "node22", format: "cjs", legalComments: "inline",
  outfile: path.join(nativeSkill, "scripts", "team.cjs")
});

fs.writeFileSync(path.join(nativeSkill, "scripts", "studio.html"), studioPage);
await build({
  entryPoints: [path.join(root, "native", "cswarm", "scripts", "board.cjs")],
  platform: "node", bundle: true, target: "node22", format: "cjs",
  outfile: path.join(nativeSkill, "scripts", "board.cjs")
});

// Use the same exporter as a real team. The example contains only synthetic events.
execFileSync(process.execPath, [path.join(nativeSkill, "scripts", "board.cjs"),
  path.join(root, "examples", "review.json"), "--export", path.join(distDir, "demo.html")]);
