import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { routingSchema, type Routing } from "./routing.js";

// Reject network/device names before any filesystem access, including Windows streams.
export function localFilePath(input: string) {
  const file = path.resolve(input);
  if (/^[\\/]{2}|[\x00-\x1f]/.test(input) || /^[\\/]{2}/.test(file) ||
      (process.platform === "win32" && file.slice(2).includes(":")))
    throw new Error("请使用本机文件路径。");
  return file;
}

export function studioFilePath(input: string) {
  const file = localFilePath(input);
  const dir = path.dirname(file);
  if (!fs.lstatSync(dir).isDirectory()) throw Error("需要本机目录。");
  localFilePath(fs.realpathSync.native(dir));
  return file;
}

// Check the opened file as well as the name. Read at most the verified size,
// even if the producer updates the snapshot while it is being served.
export function readStudioFile(input: string, limit: number) {
  const file = studioFilePath(input);
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n || before.size > limit) throw Error("文件不可用或过大。");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const stat = fs.fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino ||
        stat.size !== before.size || stat.nlink !== 1n) throw Error("文件已变化。");
    const data = Buffer.alloc(Number(stat.size));
    for (let offset = 0; offset < data.length;) {
      const count = fs.readSync(fd, data, offset, data.length - offset, offset);
      if (!count) throw Error("文件读取不完整。");
      offset += count;
    }
    return { data, stamp: Number(stat.mtimeNs) / 1e6 };
  } finally { fs.closeSync(fd); }
}

// Only a user action in the local native panel can persist preferences.
// Team-specific choices are kept beside the private snapshot, outside projects.
function target(status?: string) {
  return localFilePath(status ? status+".routing.json" : path.join(os.homedir(), ".cswarm", "routing.json"));
}
export function loadRouting(status?: string): Routing {
  for (const p of (status?[target(status),target()]:[target()])) {
    try {
      return routingSchema.parse(JSON.parse(readStudioFile(p,65536).data.toString("utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw new Error("分工偏好无法读取，请在模型策略中重设。");
    }
  }
  return {mode:"balanced"};
}
export function saveRouting(value:unknown, status?:string) {
  const parsed=routingSchema.parse(value);
  if (!status && parsed.overrides && Object.keys(parsed.overrides).length) throw Error("成员配置仅适用于本队。");
  const file=target(status), tmp=file+"."+randomUUID()+".tmp";
  if(!status)fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  studioFilePath(file);
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("无法保存偏好。");
  const data=JSON.stringify(parsed);
  if(Buffer.byteLength(data)>65536)throw Error("分工设置过长。");
  fs.writeFileSync(tmp,data,{encoding:"utf8",flag:"wx",mode:0o600});
  try { fs.renameSync(tmp,file); }
  catch(e){ fs.unlinkSync(tmp); throw e; }
  return parsed;
}
