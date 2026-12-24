import { planGoal, templates, validatePlan } from "../planner.js";
import { createChat } from "./chat.js";
import { createRouting } from "./policy.js";
import { $, el, btn, icon, renderGraph, layout, taskState, runState } from "./graph.js";

for (const marker of document.querySelectorAll("[data-i]")) marker.replaceWith(icon(marker.dataset.i));

const STORAGE = {
  theme: "cswarm.studio.theme",
  presets: "cswarm.studio.presets.v1",
  recent: "cswarm.studio.recentProjects.v1"
};

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function applyTheme(mode) {
  const dark = mode === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("themeToggle").replaceChildren(icon(dark ? "sun" : "moon"));
  $("themeToggle").title = dark ? "切换为浅色主题" : "切换为深色主题";
  try { localStorage.setItem(STORAGE.theme, dark ? "dark" : "light"); } catch {}
  requestAnimationFrame(() => layout());
}
const initialTheme = (() => {
  try {
    const saved = localStorage.getItem(STORAGE.theme);
    if (saved === "dark" || saved === "light") return saved;
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
})();
applyTheme(initialTheme);
$("themeToggle").onclick = () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

const token = location.hash.slice(1);
const hosted = location.protocol === "http:" && location.hostname === "127.0.0.1" && /^[0-9a-f]{64}$/.test(token);
let host, draft = [], matched = "code", preference = "auto", changed = false, resultTab = false;
let exampleIndex = 0, limit = 3, busy = false, planning = false, showAll = false;
const current = () => host?.run;
const members = () => current()?.tasks || draft;
const label = n => members().find(m => m.name === n)?.label || ({ coordinator: "CSwarm 主控", user: "你" })[n] || n;
const tpl = id => templates.find(t => t.id === id);
const writer = () => $("writer").value || undefined;
const routing = createRouting({notice, getRoster:()=> $("plannerMode").hidden?[]:draft, getWriter:writer});
const plan = () => ({
  goal: $("goal").value.trim(), members: draft, concurrency: limit, write: !!writer(), writer: writer(), autoRevise: $("revise").checked,
  routing: routing.value()
});
const toggle = (id, visible) => { $(id).hidden = !visible; };
const para = (text, cls = "muted") => el("p", text, cls);
const row = (...items) => { const r = el("div", undefined, "row"); r.append(...items); return r; };
const grow = () => el("span", undefined, "grow");
const modal = $("modal");
let timer;
function notice(message) {
  if (modal.open) { $("dialogError").textContent = message; return; }
  clearTimeout(timer);
  $("toast").textContent = message;
  toggle("toast", true);
  timer = setTimeout(() => toggle("toast", false), 4200);
}
const failure = e => notice(e?.message || "操作未完成。");
function dialog(title, content, actions = []) {
  $("modalTitle").textContent = title;
  $("content").replaceChildren(...content);
  $("dialogButtons").replaceChildren(...actions);
  $("dialogError").textContent = "";
  if (!modal.open) modal.showModal();
}
$("close").onclick = () => modal.close();
const cancel = () => btn("取消", () => modal.close());
function confirmAction(title, details, action, onApprove, cls = "primary") {
  dialog(title, details.map(text => para(text)), [cancel(), btn(action, () => { modal.close(); onApprove(); }, cls)]);
}
function download(file, content, type = "text/plain") {
  const href = URL.createObjectURL(new Blob([content], { type: type + ";charset=utf-8" }));
  const a = el("a"); a.href = href; a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(href), 2000);
}
function copyText(text, successMsg, fallbackTitle = "复制内容") {
  navigator.clipboard?.writeText(text).then(() => notice(successMsg)).catch(() => manualCopy(text, fallbackTitle)) ?? manualCopy(text, fallbackTitle);
}
function manualCopy(text, title = "协作指令") {
  const area = el("textarea"); area.value = text;
  dialog(title, [para("复制全部内容，粘贴到目标项目的 Codex 对话。"), area], [btn("关闭", () => modal.close(), "primary")]);
  area.focus(); area.select();
}
function rememberProject(cwd) {
  if (!cwd) return;
  const list = readStore(STORAGE.recent, []).filter(p => typeof p === "string" && p !== cwd);
  list.unshift(cwd);
  writeStore(STORAGE.recent, list.slice(0, 8));
}
async function api(action, rest = {}) {
  if (!hosted) throw new Error("请双击项目内 CSwarm.cmd 启动本机服务。");
  const r = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ action, runId: host?.runId, cwd: host?.cwd, ...rest })
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "请重新连接。");
  return data;
}
function absorb(state, force = false) {
  if(host && host.cwd!==state.cwd)routing.resetMembers();
  const render = force || !host || host.run?.version !== state.run?.version || host.runId !== state.runId;
  host = state;
  rememberProject(host.cwd);
  $("directory").textContent = host.cwd.split(/[\\/]/).pop() || host.cwd;
  $("project").title = host.cwd;
  $("connection").classList.add("on");
  $("connection").querySelector("span").textContent = "本机已连接";
  chat.sync(host);
  if (render) paint();
  if (host.issue) notice(host.issue);
}
async function act(action, data = {}) {
  if (busy) return;
  busy = true;
  try { absorb(await api(action, data), true); return true; } catch (e) { failure(e); return false; } finally { busy = false; }
}
async function poll() {
  if (!busy && !planning) {
    try {
      const data = await api("state");
      if (!busy && !planning) absorb(data);
    } catch {
      $("connection").classList.remove("on");
      $("connection").querySelector("span").textContent = "连接中断";
    }
  }
  setTimeout(poll, current()?.status === "running" ? 850 : 2500);
}
function setup() {
  const instructions = host
    ? [
      "日常 Codex 对话中直接输入 $cswarm 和任务即可调用本机技能。也可以在本页单独派工。",
      "独立配置目录：" + host.profile,
      "网页使用独立配置，点右上角登录或运行 CSwarm-Login.cmd。日常 Codex 技能沿用当前会话。",
      "选择可信项目。成员可通过本机工具读取资料，指定写入负责人后该成员可修改项目文件。",
      "运行记录保存在本机服务内存中，刷新可找回，关闭服务前请记得导出。"
    ]
    : [
      "当前为离线组队页。可自由编排团队并复制 $cswarm 或完整协作指令到 Codex。",
      "若要在网页内直接派工，请双击项目根目录的 CSwarm.cmd（也支持把项目文件夹拖到 CSwarm.cmd 上）。",
      "终端启动命令：node dist/cli.js studio"
    ];
  dialog("连接与使用", instructions.map(t => para(t)), [btn("知道了", () => modal.close(), "primary")]);
}
$("connection").onclick = setup;
function needHost() { if (!host) { setup(); return false; } return true; }
function settings(keep = true) {
  const last = keep ? writer() : null;
  const options = [new Option("全部只读", "")];
  for (const m of draft.filter(m => !m.review).reverse()) options.push(new Option(m.label, m.name));
  $("writer").replaceChildren(...options);
  if (last && draft.some(m => m.name === last && !m.review)) $("writer").value = last;
  $("parallel").textContent = limit;
  $("minus").disabled = limit <= 1;
  $("plus").disabled = limit >= 8;
  $("matched").textContent = changed ? "自定义分工" : preference === "auto" ? "识别为 " + tpl(matched).label : "";
  for (const item of $("types").children) {
    item.classList.toggle("chosen", preference === item.dataset.key);
    item.setAttribute("aria-pressed", item.classList.contains("chosen"));
  }
}
function match(clear = true) {
  try {
    const team = planGoal($("goal").value, preference);
    if(clear || matched!==team.template || draft.map(m=>m.name).join()!==team.members.map(m=>m.name).join())routing.resetMembers();
    draft = team.members; matched = team.template; changed = false;
    settings(!clear); paint();
  } catch (e) { failure(e); }
}
function withReplace(fn) {
  if (changed || writer()) confirmAction("重新组队", ["将替换当前分工并恢复为只读。"], "重新组队", fn);
  else fn();
}
for (const t of [{ id: "auto", label: "自动匹配" }, ...templates]) {
  const b = btn(t.label, () => withReplace(() => {
    const isExample = templates.some(item => item.example === $("goal").value);
    if (t.example && (isExample || !$("goal").value.trim())) $("goal").value = t.example;
    preference = t.id; match();
  }), "", t.id === "auto" ? "stars" : t.id);
  b.dataset.key = t.id;
  $("types").append(b);
}
$("goal").oninput = () => {
  if (!changed && $("goal").value.trim()) match(false);
  else paint();
};
$("goal").onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !current()) {
    e.preventDefault();
    copySwarmCommand();
  }
};
$("clearGoal").onclick = () => {
  $("goal").value = "";
  $("goal").focus();
  paint();
};
$("sample").onclick = () => withReplace(() => {
  exampleIndex = (templates.findIndex(t => t.example === $("goal").value) + 1) % templates.length;
  $("goal").value = templates[exampleIndex].example; preference = "auto"; match();
});
$("rematch").onclick = () => withReplace(() => match());
$("writer").onchange = () => { changed = true; paint(); };
$("minus").onclick = () => { limit--; settings(); paint(); };
$("plus").onclick = () => { limit++; settings(); paint(); };
$("revise").onchange = () => paint();

$("project").onclick = () => {
  if (!needHost()) return;
  if (chat.viewing())chat.toNewProject();
  if (current()) { dialog("当前项目", [para(host.cwd), para("新建任务后可切换项目。")], [btn("知道了", () => modal.close(), "primary")]); return; }
  const dir = el("input"); dir.id = "path"; dir.value = host.cwd; dir.setAttribute("aria-label", "项目绝对路径");
  const body = [para("粘贴项目文件夹的完整路径，或从下方最近项目中一键切换。"), dir];
  const recent = readStore(STORAGE.recent, []).filter(p => typeof p === "string");
  if (recent.length) {
    const box = el("div", undefined, "list-box");
    const renderRecent = () => {
      box.replaceChildren();
      const list = readStore(STORAGE.recent, []).filter(p => typeof p === "string");
      if (!list.length) { box.append(para("暂无最近项目记录。")); return; }
      for (const p of list) {
        const item = el("div", undefined, "list-item");
        const main = el("div", undefined, "list-item-main");
        main.append(el("strong", p.split(/[\\/]/).pop() || p, "clamp"), el("small", p, "clamp"));
        main.onclick = async () => {
          dir.value = p;
          if (await act("project", { text: p })) { modal.close(); $("writer").value = ""; paint(); notice("已切换到 " + host.cwd); }
        };
        const rm = btn("移除", () => {
          writeStore(STORAGE.recent, readStore(STORAGE.recent, []).filter(x => x !== p));
          renderRecent();
        }, "quiet");
        item.append(main, rm);
        box.append(item);
      }
    };
    body.push(el("label", "最近项目"), box);
    renderRecent();
  }
  dialog("切换本机项目", body, [
    cancel(),
    btn("使用此目录", async () => {
      if (await act("project", { text: dir.value.trim().replace(/^"|"$/g, "") })) {
        modal.close(); $("writer").value = ""; paint(); notice("已切换到 " + host.cwd);
      }
    }, "primary")
  ]);
};

function openSavePreset() {
  const data = plan();
  try { validatePlan(data.goal, draft); } catch (e) { failure(e); return; }
  const nameInput = el("input");
  nameInput.maxLength = 40;
  nameInput.placeholder = "例如：我的全栈开发小队 / 论文精修团队";
  nameInput.value = (changed ? "自定义" : tpl(matched).label) + " · " + data.goal.slice(0, 14);
  dialog("存为我的常用模板", [
    para("将当前的目标、成员分工、并发上限保存到本机浏览器，方便以后一键调用。"),
    el("label", "模板名称"),
    nameInput
  ], [
    cancel(),
    btn("保存模板", () => {
      const name = nameInput.value.trim();
      if (!name) return notice("请填写模板名称。");
      const list = readStore(STORAGE.presets, []);
      list.unshift({
        id: "p-" + Date.now(),
        name,
        goal: data.goal,
        members: structuredClone(draft),
        concurrency: limit,
        autoRevise: $("revise").checked,
        savedAt: new Date().toLocaleDateString("zh-CN")
      });
      writeStore(STORAGE.presets, list.slice(0, 20));
      modal.close();
      notice("已保存模板「" + name + "」。");
    }, "primary")
  ]);
  nameInput.focus(); nameInput.select();
}
$("savePreset").onclick = openSavePreset;

function openPresets() {
  if (current()) { notice("请先新建任务再切换模板。"); return; }
  const box = el("div", undefined, "list-box");
  const renderList = () => {
    box.replaceChildren();
    const list = readStore(STORAGE.presets, []);
    if (!list.length) {
      box.append(para("还没有保存常用模板。编排好喜欢的团队后，点击左侧「存为我的常用模板」即可收藏。"));
      return;
    }
    for (const p of list) {
      const item = el("div", undefined, "list-item");
      const main = el("div", undefined, "list-item-main");
      main.append(
        el("strong", p.name, "clamp"),
        el("small", `${p.members.length} 位成员 · 并发 ${p.concurrency} · ${p.savedAt || ""}`, "clamp")
      );
      const apply = () => {
        try {
          validatePlan(p.goal, p.members);
          $("goal").value = p.goal;
          routing.resetMembers();
          draft = structuredClone(p.members);
          limit = Math.min(8, Math.max(1, p.concurrency || 3));
          $("revise").checked = !!p.autoRevise;
          preference = "auto";
          matched = planGoal(p.goal).template;
          changed = true;
          settings(false);
          paint();
          modal.close();
          notice("已载入模板「" + p.name + "」。");
        } catch (e) { failure(e); }
      };
      main.onclick = apply;
      const useBtn = btn("使用", apply, "primary");
      const delBtn = btn("删除", () => {
        writeStore(STORAGE.presets, readStore(STORAGE.presets, []).filter(x => x.id !== p.id));
        renderList();
      }, "quiet");
      item.append(main, useBtn, delBtn);
      box.append(item);
    }
  };
  renderList();
  dialog("我的常用模板", [box], [
    btn("将当前团队存为模板", () => { modal.close(); openSavePreset(); }),
    btn("关闭", () => modal.close(), "primary")
  ]);
}
$("presetsBtn").onclick = openPresets;

function modelReady() {
  if (!needHost()) return false;
  if (["needed","pending","checking"].includes(host.login)) {
    chat.account();
    return false;
  }
  if (!host.profileExists) {
    dialog("需要独立登录", [
      para("尚未找到独立配置目录，请先打开 CSwarm-Login.cmd 完成登录。"),
      para(host.profile),
      para("已有 Codex 会话时，也可直接复制 $cswarm 指令粘贴使用。")
    ], [cancel(), btn("复制 $cswarm", () => { modal.close(); copySwarmCommand(); }, "primary")]);
    return false;
  }
  return true;
}
$("ai").onclick = () => {
  if (planning) { void api("cancel-plan").catch(failure); return; }
  if (!modelReady()) return;
  const text = $("goal").value.trim();
  if (!text) return notice("请填写项目目标。");
  confirmAction("由 Codex 主控拆解", [host.cwd, "只启动一位只读主控。它会读取项目相关材料并消耗模型额度。建议分工将替换草稿，确认启动前不会派工。"], "调用主控", async () => {
    planning = true; paint();
    try {
      const response = await api("plan", { text, confirm: true, routing:routing.value() });
      validatePlan(text, response.members);
      routing.resetMembers();
      draft = response.members; changed = true; settings(false);
      notice("主控已交回分工，请核对成员及文件权限。");
    } catch (e) { failure(e); } finally { planning = false; paint(); }
  });
};

function copySwarmCommand() {
  const data = plan();
  try { validatePlan(data.goal, draft); } catch (e) { failure(e); return; }
  const roles = draft.map(m => {
    const perm = m.review ? "只读评审" : writer() === m.name ? "可写" : "只读";
    const dep = m.dependsOn.length ? `，等待 ${m.dependsOn.join("、")}` : "，首轮并行";
    return `- @${m.name}（${m.label} · ${perm}${dep}）：${m.brief}`;
  });
  const text = [
    `$cswarm ${data.goal}`,
    "本队模型策略 "+JSON.stringify(data.routing),
    `并发上限 ${limit}；${writer() ? `仅允许 @${writer()} 修改项目文件` : "全员只读交付"}；${data.autoRevise ? "评审打回时局部返工一轮" : "评审发现问题先列出清单待我确认"}。`,
    "成员分工：",
    ...roles
  ].join("\n");
  copyText(text, "已复制 $cswarm 指令，可直接粘贴到 Codex 对话。", "$cswarm 指令");
}
$("copySwarm").onclick = copySwarmCommand;

function copyPrompt() {
  const data = plan();
  try { validatePlan(data.goal, draft); } catch (e) { failure(e); return; }
  const lines = [
    "请在当前项目实际执行以下 CSwarm 协作任务。你是主控，负责按依赖并行派发独立子代理、转交成果、处理阻塞并验收，遵循项目规则和现有授权。可用时直接使用多代理工具。没有对应能力时如实说明，不能假装并发。",
    "总目标：" + data.goal, "并发上限 " + limit + "。对就绪成员并行派工，后续成员须收到依赖项的产出。以当前会话所在项目为准。",
    "本队模型策略 "+JSON.stringify(data.routing),
    ...draft.map(m => "@" + m.name + " " + m.label + "（" + (m.review ? "独立评审" : writer() === m.name ? "唯一可写" : "只读") + "，" + (m.dependsOn.length ? "等待 " + m.dependsOn.join("、") : "立即并行") + "）" + m.brief),
    writer() ? "只允许 @" + writer() + " 在目标范围内修改项目文件，保留已有工作。" : "本轮全部只读，在对话中交付成果。",
    data.autoRevise ? "评审不通过时只安排对应成员和受影响的下游返工一轮。" : "评审发现问题时列出缺项和负责人，等待我决定是否返工。",
    "不要自行发布、提交或启动云资源。最后交付可直接使用的成果、变更、验证情况和剩余风险。"
  ].join("\n");
  copyText(lines, "已复制完整协作指令，请粘贴到目标项目的 Codex 对话。", "协作指令");
}
$("copy").onclick = copyPrompt;

$("inspect").onclick = () => {
  if (!needHost()) return;
  confirmAction("本地项目体检", [host.cwd, "两个只读工具线程并行检查文件类型和大小，再由汇总线程核对。跳过隐藏项和目录内的链接。不会读取正文或调用模型，此操作独立于左侧项目目标。"], "开始体检", () => act("inspect"));
};
$("go").onclick = () => {
  const data = plan();
  try { validatePlan(data.goal, draft); } catch (e) { failure(e); return; }
  if (!modelReady()) return;
  confirmAction("启动 Codex CSwarm", [host.cwd, data.goal,
    routing.explain(draft,data.writer),
    draft.length + " 位成员，最多 " + limit + " 路并行。" + (data.autoRevise ? "评审可触发一轮局部返工，额外消耗额度。" : "自动返工已关闭。"),
    data.write ? "允许 " + label(data.writer) + " 修改当前项目文件。已写入的改动不会随停止撤销。" : "所有成员使用只读沙箱。",
    "成员可读取项目资料，相关内容会发往模型服务并消耗额度。只在可信项目中使用，确认没有敏感材料。"], data.write ? "授权写入并启动" : "确认启动", () => act("start", { plan: data, confirm: true, allowWriter: data.writer }));
};
function edit(name) {
  const active = current();
  const original = members().find(m => m.name === name);
  if (active && original) { showTask(original); return; }
  const form = (labelText, value, id, max, multi = false) => {
    const input = el(multi ? "textarea" : "input"); input.id = id; input.maxLength = max; input.value = value;
    const field = el("label", labelText); field.append(input); return field;
  };
  let i = 1;
  while (members().some(m => m.name === "agent-" + i)) i++;
  const check = el("input"); check.type = "checkbox"; check.checked = original?.review || false;
  const role = el("label", "独立评审 · 只读", "row"); role.prepend(check);
  const deps = el("div", undefined, "checks");
  for (const m of members().filter(m => m.name !== name)) {
    const c = el("input"); c.type = "checkbox"; c.value = m.name; c.checked = !!original?.dependsOn.includes(m.name);
    const l = el("label", m.label); l.prepend(c); deps.append(l);
  }
  const actions = [cancel()];
  if (original) actions.unshift(btn("移除成员", () => {
    if (draft.length === 1) return notice("至少保留一名成员。");
    routing.resetMembers(name);
    draft = draft.filter(m => m.name !== name).map(m => ({ ...m, dependsOn: m.dependsOn.filter(id => id !== name) }));
    changed = true; modal.close(); settings(); paint();
  }, "danger"), grow());
  actions.push(btn(active ? "确认增员" : "保存分工", async () => {
    const member = {
      name: $("memberName").value.trim(), label: $("memberLabel").value.trim(), brief: $("brief").value.trim(),
      review: check.checked, dependsOn: [...deps.querySelectorAll("input:checked")].map(c => c.value)
    };
    try {
      if (active) {
        if (await act("add", { member, confirm: true })) modal.close();
        return;
      }
      const next = original ? draft.map(m => m.name === name ? member : { ...m, dependsOn: m.dependsOn.map(n => n === name ? member.name : n) }) : [...draft, member];
      validatePlan($("goal").value, next);
      if(original && original.name!==member.name)routing.resetMembers(original.name);
      draft = next; changed = true; modal.close(); settings(); paint();
    } catch (e) { failure(e); }
  }, "primary"));
  dialog(original ? "编辑分工" : "添加成员", [
    form("角色名称", original?.label || "", "memberLabel", 40),
    form("代号 · 小写英文、数字、连字符", original?.name || "agent-" + i, "memberName", 24),
    form("任务和交付要求", original?.brief || "", "brief", 2000, true), role,
    para("等待谁交付？不勾选即可并行。"), deps,
    ...(active ? [para("新增成员只读，执行时会消耗模型额度。运行中加入会在后续批次自动派工，暂停或已结束时需点击继续执行。")] : [])
  ], actions);
}
$("add").onclick = () => edit();
function showTask(m) {
  const contents = [para("@" + m.name + " · " + taskState[m.status] + " · 第 " + m.attempt + " 轮"), para(m.brief)];
  if(m.model||m.effort)contents.push(para("请求配置 · "+(m.model||"默认模型")+" / "+(m.effort||"默认强度")));
  if (m.dependsOn.length) contents.push(para("接收 " + m.dependsOn.map(label).join("、") + " 的成果"));
  if (m.error || m.warning) contents.push(para(m.error || m.warning, "caution"));
  if (m.result) contents.push(el("pre", m.result));
  const actions = [];
  if (m.result) {
    actions.push(btn("复制结果", () => copyText(m.result, "已复制 " + m.label + " 的交付结果。"), "", "copy"));
    actions.push(btn("下载交付", () => download(m.name + ".txt", m.result), "", "save"));
  }
  if (host.mode === "codex" && m.attempt && ["done", "blocked", "paused"].includes(current().status)) {
    const feedback = el("textarea"); feedback.id = "reason"; feedback.maxLength = 2000; feedback.placeholder = "填写退回原因和预期修正…";
    contents.push(feedback, para("将重做此项和依赖它的下游，并继续就绪任务。会消耗模型额度，原有写入授权保持不变。"));
    actions.push(btn("返工并继续", async () => {
      if (!feedback.value.trim()) return notice("请说明返工原因。");
      if (await act("redo", { confirm: true, name: m.name, text: feedback.value })) modal.close();
    }, "primary"));
  }
  dialog(m.label, contents, actions);
}
function lead() {
  const p = current()?.plan || plan();
  dialog("CSwarm 主控", [
    para(p.goal), para((host?.mode === "inspect" ? "本地工具线程" : "Codex 成员") + " · " + p.members.length + " 名成员 · 并发上限 " + p.concurrency),
    para(p.write ? "仅 " + label(p.writer) + " 可写，提交后需核对磁盘文件。" : "所有成员只读。"),
    para("同批成员可通过看板交流。后续批次收到依赖成员的交付，每份至多 12000 字，截断时带提示。"),
    ...p.members.map(m => para(m.label + " ← " + (m.dependsOn.map(label).join("、") || "直接派工")))
  ], [btn("知道了", () => modal.close(), "primary")]);
}
$("pause").onclick = () => act("pause");
$("resume").onclick = () => {
  if (host.mode === "inspect") return act("resume");
  confirmAction("继续派工", ["继续就绪任务并重试尚无结果的失败项，保留已有交付。会消耗额度，原有文件权限继续生效。"], "继续执行", () => act("resume", { confirm: true }));
};
$("stop").onclick = () => confirmAction("停止当前队伍", ["将请求中断在途成员，已产生的费用与文件改动不会撤销。停止后不能继续本轮。"], "确认停止", () => act("stop"), "danger");
$("fresh").onclick = () => confirmAction("新建任务", ["将清空本轮内存记录，请先导出需保留的结果。保留上次组队草稿，恢复为只读。"], "新建任务", async () => {
  routing.resetMembers();
  $("writer").value = ""; $("revise").checked = false;
  if (await act("reset")) { showAll = false; selectTab(false); }
});
const sendInstruction = async () => {
  const field = $("instruction");
  if (!field.value.trim()) return notice("请输入追加指令。");
  if (await act("note", { text: field.value })) { field.value = ""; notice("已发到看板，本批成员下次读板可见，后续任务会带上。"); }
};
$("send").onclick = sendInstruction;
$("instruction").onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); void sendInstruction(); }
};
$("save").onclick = () => {
  try {
    if (!current()) validatePlan(plan().goal, draft);
    download("swarm" + (current() ? "-report" : "-team") + ".json", JSON.stringify({
      schema: "cswarm.studio.v1", plan: current()?.plan || plan(), run: current() || undefined
    }, null, 2), "application/json");
    notice("导出为明文文件，请妥善保管。");
  } catch (e) { failure(e); }
};
$("load").onclick = () => $("file").click();
$("file").onchange = async () => {
  const file = $("file").files[0]; $("file").value = "";
  if (!file) return;
  try {
    if (file.size > 17000000) throw new Error("文件过大。");
    const { schema, plan: p } = JSON.parse(await file.text());
    if (schema !== "cswarm.studio.v1" || !p || !Number.isInteger(p.concurrency) || p.concurrency < 1 || p.concurrency > 8) throw new Error("请选择 CSwarm 导出的团队文件。");
    validatePlan(p.goal, p.members);
    routing.resetMembers();
    $("goal").value = p.goal;
    preference = "auto"; matched = planGoal(p.goal).template;
    draft=p.members.map(({name,label,brief,review,dependsOn})=>({name,label,brief,review,dependsOn}));
    limit = p.concurrency;
    $("revise").checked = false; changed = true; settings(false); paint();
    notice("已导入分工。写入和自动返工已关闭，模型策略沿用本机设置，请重新核对。");
  } catch (e) { failure(e); }
};
function selectTab(value) {
  resultTab = value;
  toggle("board", !value); toggle("deliveries", value);
  $("results").classList.toggle("chosen", value);
  $("network").classList.toggle("chosen", !value);
  paint();
}
$("network").onclick = () => selectTab(false);
$("results").onclick = () => selectTab(true);
$("history").onclick = () => {
  showAll = !showAll;
  $("history").replaceChildren(showAll ? "收起记录" : "展开记录", icon(showAll ? "down" : "up"));
  document.querySelector(".feed").classList.toggle("big", showAll);
  feed();
};
function feed() {
  const target = $("updates");
  const events = current()?.events || [
    { name: "coordinator", text: changed ? "使用自定义分工。点成员卡片修改任务或调整依赖，也可存为常用模板。" : "已按" + tpl(matched).label + "匹配团队，点击成员可修改职责与依赖。" },
    { name: "user", text: host ? "运行前请核对项目目录。支持直接派工，或一键复制 $cswarm 到 Codex。" : "可一键复制 $cswarm 指令到已有 Codex 对话；直接派工请双击 CSwarm.cmd。" }
  ];
  const pin = target.scrollHeight - target.scrollTop - target.clientHeight < 28;
  target.replaceChildren();
  for (const e of events) {
    const entry = el("div", undefined, e.kind === "error" ? "entry error" : "entry");
    const text = el("div", e.text, showAll ? "" : "short");
    entry.append(el("time", e.at ? new Date(e.at).toLocaleTimeString("zh-CN", { hour12: false }) : "准备"), el("strong", label(e.name), "clamp"), text);
    target.append(entry);
  }
  if (!showAll || pin) target.scrollTop = target.scrollHeight;
}
function cards() {
  const target = $("deliveries");
  const list = [...members()];
  if (current()) list.sort((a, b) => Number(b.review) - Number(a.review));
  target.replaceChildren();
  for (const m of list) {
    const card = el("article");
    card.append(
      row(el("h2", m.label), el("small", "@" + m.name), grow(), el("span", taskState[m.status] || "待启动", "state " + (m.status || "")),
        btn(current() ? "查看详情" : "编辑", () => edit(m.name), "link")),
      para(m.brief),
      el("small", m.dependsOn.length ? "依赖  " + m.dependsOn.map(label).join(" · ") : "就绪即可并行")
    );
    if (m.error || m.warning) card.append(para(m.error || m.warning, "caution"));
    if (m.result) {
      const bar = el("div", undefined, "article-actions");
      bar.append(
        btn("复制结果", () => copyText(m.result, "已复制 " + m.label + " 的交付结果。"), "", "copy"),
        btn("下载交付", () => download(m.name + ".txt", m.result), "", "save")
      );
      card.append(el("pre", m.result), bar);
    }
    target.append(card);
  }
}
function paint() {
  const run = current();
  const status = run?.status || "ready";
  const isAI = host?.mode === "codex";
  const finished = ["done", "stopped"].includes(status);
  const configuring = !run;
  $("asideTitle").textContent = run ? (isAI ? "项目任务" : "本地项目体检") : "新建任务";
  for (const id of ["draftButtons", "config", "sample"]) toggle(id, configuring);
  for (const id of ["live", "controls"]) toggle(id, !configuring);
  $("inspect").disabled = !!run || planning;
  $("load").disabled = !!run || planning;
  $("presetsBtn").disabled = !!run || planning;
  $("project").disabled = planning;
  toggle("add", configuring || (isAI && !["stopping", "stopped"].includes(status)));
  $("add").disabled = members().length >= 10 || planning;
  $("status").dataset.state = status;
  $("status").textContent = planning ? "主控拆解中" : runState[status];
  if (run) {
    $("runGoal").textContent = isAI ? run.plan.goal : host.cwd;
    const count = members().filter(m => m.status === "done").length;
    $("counts").textContent = count + " / " + members().length + " 已交付 · " + (run.plan.writer ? "仅 " + label(run.plan.writer) + " 可写" : "只读");
    document.querySelector(".meter span").style.width = (100 * count / members().length) + "%";
    $("activeList").replaceChildren(...members().map(m => {
      const b = btn("", () => edit(m.name));
      b.append(el("span", m.label, "clamp"), el("span", taskState[m.status], "state " + m.status));
      return b;
    }));
    toggle("directions", isAI && ["running", "pausing", "paused", "blocked"].includes(status));
    toggle("pause", status === "running");
    toggle("resume", status === "paused" || status === "blocked");
    toggle("stop", !finished && status !== "stopping");
    toggle("fresh", finished);
    $("hint").textContent = finished ? "关闭本机服务前，请导出需要的成果。" : "停止不会撤销已写入的内容。";
  } else {
    $("hint").textContent = host ? (writer() ? "仅指定成员可写入，启动前需确认。" : "默认只读，支持直接派工或复制 $cswarm。") : "离线组队 · 直接派工请双击 CSwarm.cmd";
    for (const c of document.querySelectorAll("#config button:not(#ai),#config select,#config textarea,#config input,#go,#sample")) c.disabled = planning;
    if (!planning) { $("minus").disabled = limit <= 1; $("plus").disabled = limit >= 8; }
    $("ai").replaceChildren(icon(planning ? "x" : "stars"), planning ? "取消拆解" : "主控拆解");
  }
  if (resultTab) cards();
  else renderGraph({
    members: members(), writer: run ? run.plan.writer : writer(), template: host?.mode === "inspect" ? "scan" : matched,
    edit: name => { if (!planning) edit(name); }, lead, parallel: run?.plan.concurrency || limit
  });
  feed();
}
$("goal").value = templates[0].example;
$("directory").textContent = "离线组队";
$("connection").querySelector("span").textContent = "连接说明";
const chat = createChat({
  getHost: () => host, api, act, dialog, notice, copyText, download, routing,
  transfer(goal, copy) {
    if (copy) {
      const saved = draft, previousGoal = $("goal").value, previousWriter = $("writer").value, revise = $("revise").checked;
      try {
        draft = planGoal(goal).members;
        $("goal").value = goal;
        $("writer").value = "";
        $("revise").checked = false;
        copyPrompt();
      } finally {
        draft = saved;
        $("goal").value = previousGoal;
        $("writer").value = previousWriter;
        $("revise").checked = revise;
      }
    } else if (current()) notice("手动编排中已有任务，结束后可重新组队。");
    else withReplace(() => {
      $("goal").value = goal;
      preference = "auto";
      match();
    });
  }
});
match();
if (hosted) void poll();

import { nativePost } from "../receipts.js";
const archive = document.getElementById("cswarm-archive");
if (archive || (location.hostname==="127.0.0.1" && /^\/[a-f0-9]{36}\/native$/.test(location.pathname))) {
  document.body.classList.add("native-mode");
  const viewer=el("dialog",undefined,"native-viewer");
  viewer.setAttribute("aria-label","作品预览");
  viewer.append(btn("关闭作品",()=>viewer.close(),"quiet","x"));
  viewer.onclose=()=>viewer.querySelector("iframe")?.remove();
  document.body.append(viewer);
  const link=btn("打开作品",()=>{
    const frame=el("iframe");
    frame.setAttribute("sandbox","allow-scripts");
    frame.referrerPolicy="no-referrer";
    frame.title="作品预览";
    frame.src="preview";
    viewer.append(frame);
    viewer.showModal();
    frame.focus();
  },"native-preview");
  link.hidden=true;
  $("roomBar").insertBefore(link,$("exportRoom"));
  const badge=$("connection");
  badge.disabled=true;
  badge.querySelector("span").setAttribute("aria-live","polite");
  $("project").disabled=true;
  let panelRendered=false;
  async function reportPanel(path){
    try {
      await fetch(path,{
        method:"POST",mode:"same-origin",redirect:"error",keepalive:true,
        headers:{"x-cswarm-panel":"1"}
      });
    }catch{
      // Panel acknowledgement is optional and must not interrupt data polling.
    }
  }
  function onPanelVisible(){
    if(document.visibilityState!=="visible")return;
    document.removeEventListener("visibilitychange",onPanelVisible);
    window.removeEventListener("pageshow",onPanelVisible);
    void reportPanel("panel/visible");
  }
  async function syncNative(){
    try {
      const res=archive?null:await fetch("data",{cache:"no-store"});
      if(res && !res.ok)throw Error();
      const s=archive?JSON.parse(archive.textContent):await res.json();
      const members=s.members.map(m=>({name:m.id,label:m.role,brief:m.task,task:m.task,output:m.output||"按分工交付",review:!!m.review,dependsOn:m.dependsOn||[],nativeDone:m.status==="done",state:m.status==="done"?"waiting":m.status,model:m.model||"Codex",effort:m.effort,tier:m.tier}));
      const messages=s.events.map(nativePost);
      routing.update(s,members,!!archive);
      const room={id:"native",strategy:"native",status:s.completed?"ready":"working",cwd:s.title,goal:s.title,context:s.goal,
        members,messages,actions:[],turns:s.stamp,since:messages[0]?.at||s.stamp,stamp:s.stamp,canPost:false};
      chat.renderNative({room,rooms:[room]});
      link.hidden=!!archive||!s.preview;
      document.body.classList.remove("waiting-board");
      if(!badge.classList.contains("connected")){
        badge.querySelector("span").textContent=archive?"会话回放":"Codex 对话";
        badge.classList.add("connected","on");
      }
      if(!archive&&!panelRendered){
        panelRendered=true;
        if(document.visibilityState==="visible")onPanelVisible();
        else {
          document.addEventListener("visibilitychange",onPanelVisible);
          window.addEventListener("pageshow",onPanelVisible);
          void reportPanel("panel/loaded");
        }
      }
    }catch{
      $("loadingBoard").querySelector("span").textContent="连接中断，正在重新读取本机团队进度…";
      badge.querySelector("span").textContent="主控同步中断 · 重连中…";
      badge.classList.remove("connected","on");
      link.hidden=true;
    }finally{if(!archive)setTimeout(syncNative,1600)}
  }
  void syncNative();
}
