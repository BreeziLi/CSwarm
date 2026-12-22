import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import type { Assignment, BatchOptions, BatchReply, BatchRunner, Plan } from "./types.js";

/** A fixed, local utility. No model, project scripts, user-provided commands or file contents. */
export const inspectPlan: Plan = {
  goal: "本地项目体检",
  write: false,
  concurrency: 2,
  members: [
    { name: "inventory", label: "项目清单", brief: "按文件名统计可见文件类型、项目入口和说明材料。", review: false, dependsOn: [] },
    { name: "assets", label: "资源检查", brief: "核算文件大小，列出大文件、空文件和临时文件线索。", review: false, dependsOn: [] },
    { name: "summary", label: "交付核对", brief: "交叉核对两份清单，汇总交付前值得人工确认的事项。", review: true, dependsOn: ["inventory", "assets"] }
  ]
};

const maximumEntries = 12000;
const maximumDepth = 12;
const hidden = /^\.|^(?:node_modules|__pycache__|venv|对话交接|用户阅读)$/iu;
// Preserve author names and authoring directories without exposing auth or authorization files.
const sensitive = /secret|credential|password|passwd|private|token|auth(?!or(?:s|ing|ed|ship)?(?:[^a-z]|$))|cookie|session|api[-_]?key|id_(?:rsa|ed25519|ecdsa|dsa)|密钥|凭据|口令|密码|隐私|^(?:keys?|env|secrets?|ssh|logs?)$|\.(?:env|pem|p12|pfx|cer|crt|key|kdbx|jks|db|sqlite3?|log)(?:$|[.-])/iu;

const groups: [string, RegExp][] = [
  ["代码", /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|java|kt|cs|cpp|cc|swift|h|c|rb|sh|ps1|html?|css|scss)$/i],
  ["文档", /\.(?:mdx?|rst|txt|rtf|pdf|tex|docx?|pptx?|odt)$/i],
  ["图片与设计", /\.(?:png|jpe?g|webp|gif|avif|bmp|svg|tiff?|psd|ai|fig|blend)$/i],
  ["音视频", /\.(?:mp[34]|wav|m4a|aac|flac|ogg|mov|mkv|webm|avi|prproj|aep|srt|vtt)$/i],
  ["数据与配置", /\.(?:jsonl?|tsv|csv|xlsx?|parquet|ini|toml|ya?ml|xml|sql)$/i],
  ["归档", /\.(?:zip|7z|rar|tgz|tar|gz)$/i]
];

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const index = Math.min(3, Math.floor(Math.log2(bytes) / 10));
  return (bytes / 1024 ** index).toFixed(1) + " " + ["B", "KiB", "MiB", "GiB"][index];
}

function rootPath(cwd: string) {
  if (!path.isAbsolute(cwd) || /^[\\/]{2}/.test(cwd)) throw new Error("请选择本机项目目录。");
  const root = path.resolve(cwd);
  const home = os.homedir();
  const relativeHome = path.relative(root, home);
  if (!relativeHome || (!path.isAbsolute(relativeHome) && relativeHome.split(path.sep)[0] !== "..")) {
    throw new Error("不能检查用户主目录或它的上级目录。");
  }
  const start = path.parse(root).root;
  if (root === start) throw new Error("不能检查磁盘根目录。");
  // Check each component: lstat of the final directory alone would follow linked parents.
  let cursor = start;
  for (const part of root.slice(start.length).split(path.sep)) {
    cursor = path.join(cursor, part);
    // realpath resolves macOS temporary project directories under this system prefix.
    const macTemp = process.platform === "darwin" && cursor === "/private" && /^\/private\/(?:tmp|var\/folders)\//.test(root);
    if (hidden.test(part) || (!macTemp && sensitive.test(part)) || !fs.lstatSync(cursor).isDirectory()) {
      throw new Error("不能检查隐藏目录、敏感目录或目录链接。");
    }
  }
  return root;
}

function scan(cwd: string, inventory: boolean) {
  const root = rootPath(cwd);
  const queue = [{ dir: root, depth: 0 }];
  const counts = new Map<string, number>();
  const largest: { name: string; bytes: number }[] = [];
  const sample: string[] = [];
  const attention: string[] = [];
  const entries: string[] = [];
  let readme = false, files = 0, bytes = 0, empty = 0, temporary = 0, large = 0;
  let seen = 0, skipped = 0, inaccessible = 0, deep = 0, capped = false;

  // Both checks collect independent counts. Stream each directory rather than loading a huge listing.
  for (const { dir, depth } of queue) {
    if (capped) break;
    let handle: fs.Dir | undefined;
    try {
      if (!fs.lstatSync(dir).isDirectory() || path.relative(dir, fs.realpathSync.native(dir))) {
        throw new Error("目录已变化。");
      }
      handle = fs.opendirSync(dir);
      for (;;) {
        if (seen >= maximumEntries) { capped = true; break; }
        const entry = handle.readSync();
        if (!entry) break;
        seen++;
        if (entry.isSymbolicLink() || hidden.test(entry.name) || sensitive.test(entry.name)) {
          skipped++;
          continue;
        }
        const file = path.join(dir, entry.name);
        const stat = fs.lstatSync(file, { throwIfNoEntry: false });
        if (!stat) { inaccessible++; continue; }
        if (stat.isDirectory()) {
          if (depth < maximumDepth) queue.push({ dir: file, depth: depth + 1 });
          else deep++;
          continue;
        }
        if (!stat.isFile() || stat.nlink !== 1) { skipped++; continue; }
        files++;
        bytes += stat.size;
        const name = path.relative(root, file).replace(/[\p{Cc}\p{Cf}]/gu, "�").slice(0, 150);
        if (inventory) {
          const group = groups.find(([, pattern]) => pattern.test(entry.name))?.[0] ?? "其他";
          counts.set(group, (counts.get(group) ?? 0) + 1);
          if (sample.length < 5) sample.push(name);
          if (!depth && /^readme(?:\..+)?$/i.test(entry.name)) readme = true;
          if (!depth && /^(?:package\.json|pyproject\.toml|go\.mod|cargo\.toml|makefile|pom\.xml|index\.html|main\.[a-z]+)$/i.test(entry.name) && entries.length < 6) {
            entries.push(name);
          }
        } else {
          const residue = /(?:~|\.(?:bak|tmp|old|orig|swp|part|crdownload))$/i.test(entry.name);
          if (residue) temporary++;
          if (!stat.size) empty++;
          if (stat.size >= 20 * 1024 ** 2) large++;
          if ((residue || !stat.size) && attention.length < 4) attention.push(name);
          largest.push({ name, bytes: stat.size });
          largest.sort((a, b) => b.bytes - a.bytes);
          largest.length = Math.min(largest.length, 4);
        }
      }
    } catch {
      if (!depth) throw new Error("无法安全读取项目根目录。");
      inaccessible++;
    } finally {
      handle?.closeSync();
    }
  }
  const lines = [
    `已见 ${files} 个文件，共 ${size(bytes)}（${bytes} 字节）。`,
    `检查了 ${seen} 个条目，跳过 ${skipped} 个隐藏、敏感、依赖或链接等条目。`
  ];
  if (capped || inaccessible || deep) {
    lines.push(`范围受限，${capped ? "已达 " + maximumEntries + " 个条目上限，" : ""}超出 ${maximumDepth} 层的目录 ${deep} 个，读取异常 ${inaccessible} 处。`);
  }
  if (inventory) {
    if (counts.size) lines.push("类型分布 · " + [...counts].sort((a, b) => b[1] - a[1]).map(([label, n]) => label + " " + n).join("、"));
    if (entries.length) lines.push("根目录入口线索 · " + entries.join("、"));
    if (sample.length) lines.push("文件示例 · " + sample.join("、"));
    lines.push(readme ? "根目录可见 README，未检查正文。" : "根目录未见 README，交付时可核对是否另有使用说明。");
  } else {
    lines.push(`待确认 · ≥20 MiB 文件 ${large} 个，空文件 ${empty} 个，临时或备份文件 ${temporary} 个。`);
    if (attention.length) lines.push("空文件或临时文件示例 · " + attention.join("、"));
    if (largest.length) lines.push("体积靠前的文件", ...largest.map(e => `${size(e.bytes)}  ${e.name}`));
  }
  return lines.join("\n");
}

function summarize(inputs: Assignment["inputs"]) {
  const reports = ["inventory", "assets"].map(name => inputs?.find(i => i.name === name && !i.truncated)?.result);
  const [inventory, assets] = reports;
  if (!inventory || !assets) throw new Error("缺少完整的清单或资源报告。");
  const [first, second] = [inventory.split("\n"), assets.split("\n")];
  const equal = first[0] === second[0];
  const partial = [...first, ...second].some(line => line.startsWith("范围受限"));
  return [
    equal ? "两次统计的文件数和总字节数一致。" + first[0] : "两次统计不一致，目录可能正在变化。请等待写入结束后重新体检。",
    partial ? "存在未覆盖目录或读取限制，以下仅为局部统计。" : "",
    ...first.filter(line => /^(类型分布|根目录)/.test(line)),
    ...second.filter(line => line.startsWith("待确认")),
    "仅对可见文件名和大小做本地统计。未读取正文、运行项目或检查内容安全，以上线索不代表交付验收通过。"
  ].filter(Boolean).join("\n");
}

interface Check {
  kind: "studio-inspect";
  name: string;
  cwd: string;
  inputs?: Assignment["inputs"];
}

if (!isMainThread && workerData?.kind === "studio-inspect") {
  const { name, cwd, inputs } = workerData as Check;
  try {
    const text = name === "summary" ? summarize(inputs) : scan(cwd, name === "inventory");
    parentPort!.postMessage({ name, text });
  } catch (error) {
    const message = error instanceof Error && !("code" in error) ? error.message : "读取项目元数据失败。";
    parentPort!.postMessage({ name, error: message });
  }
}

function runCheck(job: Assignment, options: BatchOptions): Promise<BatchReply> {
  const { name, inputs } = job;
  const { cwd, signal, onMessage, timeoutMs = 15000 } = options;
  return new Promise(resolve => {
    if (signal.aborted) return resolve({ name, error: "本地体检已取消。" });
    onMessage(name, name === "summary" ? "正在核对两次独立统计。" : "已启动本地只读线程，仅检查文件元数据。");
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { kind: "studio-inspect", name, cwd, inputs } satisfies Check,
      env: {},
      execArgv: import.meta.url.endsWith(".ts") ? ["--experimental-strip-types", "--no-warnings=ExperimentalWarning"] : [],
      resourceLimits: { maxOldGenerationSizeMb: 48 }
    });
    let settled = false;
    function finish(reply: BatchReply) {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      clearTimeout(timer);
      void worker.terminate().finally(() => resolve(reply));
    }
    const cancel = () => finish({ name, error: "本地体检已取消。" });
    const timer = setTimeout(() => finish({ name, error: "本地体检超时，已请求中止。" }), Math.min(timeoutMs, 15000));
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    worker.once("message", finish);
    worker.once("error", () => finish({ name, error: "项目体检线程异常。" }));
    worker.once("exit", () => finish({ name, error: "项目体检线程意外退出。" }));
  });
}

export const inspectBatch: BatchRunner = async options => {
  const names = new Set(options.jobs.map(job => job.name));
  if (options.write || options.writer !== undefined || !names.size || names.size !== options.jobs.length ||
      [...names].some(name => !inspectPlan.members.some(member => member.name === name))) {
    throw new Error("本地体检仅支持固定的只读任务。");
  }
  return Promise.all(options.jobs.map(job => runCheck(job, options)));
};
