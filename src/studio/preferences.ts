import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { routingSchema, type Routing } from "./routing.js";

// Only a user action in the local native panel can persist preferences.
// Team-specific choices are kept beside the private snapshot, outside projects.
function target(status?: string) {
  return status ? path.resolve(status)+".routing.json" : path.join(os.homedir(), ".cswarm", "routing.json");
}
export function loadRouting(status?: string): Routing {
  for (const p of (status?[target(status),target()]:[target()])) {
    try {
      const stat=fs.lstatSync(p,{throwIfNoEntry:false});
      if (!stat) continue;
      if (!stat.isFile() || stat.size>65536) throw Error();
      return routingSchema.parse(JSON.parse(fs.readFileSync(p,"utf8")));
    } catch { throw new Error("分工偏好无法读取，请在模型策略中重设。"); }
  }
  return {mode:"balanced"};
}
export function saveRouting(value:unknown, status?:string) {
  const parsed=routingSchema.parse(value);
  if (!status && parsed.overrides && Object.keys(parsed.overrides).length) throw Error("成员配置仅适用于本队。");
  const file=target(status), tmp=file+"."+randomUUID()+".tmp";
  if(!status)fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if (stat && !stat.isFile()) throw Error("无法保存偏好。");
  const data=JSON.stringify(parsed);
  if(Buffer.byteLength(data)>65536)throw Error("分工设置过长。");
  fs.writeFileSync(tmp,data,{encoding:"utf8",flag:"wx",mode:0o600});
  try { fs.renameSync(tmp,file); }
  catch(e){ fs.unlinkSync(tmp); throw e; }
  return parsed;
}
