import { planResearch, rolePreferences, validateInput } from "../planner.js";
import { detectResearch } from "../detect.js";
import { roleIds, stageIds, signalIds } from "../types.js";
import { roles, signals, stages } from "../catalog.js";
import { setupTasks } from "./tasks.js";

const examples = {
  tradeoff: "安全性提高了，但合法任务完成率下降。请找出受影响的任务，并核对全流程成本。",
  dual: "核对同一版本的两项改进能否同时成立，安全性是否优于基线，同等安全水平下总成本是否更低？",
  missing: "正式实验已完成，但部分结果文件未收齐，先核对缺失项。",
  frozen: "论文已冻结，按目标会议的 CFP 检查匿名版和附录要求。"
};
const paths = {
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  download: "M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5",
  scan: "M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M5 12h14",
  shield: "M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8 12l3 3 5-6",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  compare: "M4 4h6v16H4zM14 4h6v16h-6z",
  plus: "M12 5v14M5 12h14",
  settings: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z",
  down: "M6 9l6 6 6-6", x: "M5 5l14 14M5 19 19 5",
  check: "M4 12l5 5L20 6",
  statistician: "M4 20V5m0 15h17M8 16v-5m5 5V4m5 12V8",
  utility: "M3 18 9 12l4 3 8-10m-6 0h6v6M3 5l5 4m8 7 5 4",
  cost: "M5 7a7 3 0 1 0 14 0 7 3 0 1 0-14 0v10a7 3 0 1 0 14 0V7M5 12a7 3 0 1 0 14 0",
  literature: "M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14",
  runner: "M6 3v18l14-9z",
  editor: "M5 4h10M5 9h8M5 14h4M5 19h3m4 1 1-4L20 9l3 3-7 7z",
  data: "M3 4h18v16H3zM3 10h18M3 15h18M9 4v16",
  search: "M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0M16 16l5 5"
};
const $ = id => document.getElementById(id);
function node(tag, text = "", className = "") {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}
function icon(key) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k,v] of Object.entries({ viewBox:"0 0 24 24", fill:"none", stroke:"currentColor",
    "stroke-width":"1.8", "stroke-linecap":"round", "stroke-linejoin":"round", "aria-hidden":"true" })) svg.setAttribute(k,v);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[key]);
  svg.append(path);
  return svg;
}
function label(id, text) {
  $(id).textContent = text;
  if ($(id).dataset.icon) $(id).prepend(icon($(id).dataset.icon));
}
document.querySelectorAll("[data-icon]").forEach(el => el.prepend(icon(el.dataset.icon)));
let input, plan, baseline, timer;
const expanded = new Set();
function notify(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { $("toast").hidden = true; }, 3600);
}
function clearResourceAssumptions() {
  input.resources = $("resources").value = "local";
  input.pilotPassed = $("pilot").checked = false;
}
function setStage(id) {
  if (input.stage !== id) clearResourceAssumptions();
  input.stage = id;
  render();
}
stageIds.forEach((id, i) => {
  const button = node("button", stages[id].name);
  button.prepend(node("span", String(i + 1).padStart(2, "0")));
  button.dataset.stage = id;
  button.onclick = () => setStage(id);
  $("stages").append(button);
});
for (let i = 1; i <= 8; i++) $("parallel").add(new Option(i + " 人", i));
$("auto").onclick = () => setStage("auto");
function loadInput(next) {
  input = next;
  $("goal").value = input.goal;
  $("parallel").value = input.parallel ?? 3;
  $("resources").value = input.resources ?? "local";
  $("pilot").checked = input.pilotPassed ?? false;
  expanded.clear();
  render();
}
$("example").onchange = event => {
  const goal = examples[event.target.value];
  if (goal) loadInput({ goal, parallel: input.parallel, pin: input.pin, exclude: input.exclude });
  event.target.value = "";
};
$("goal").oninput = () => {
  input.goal = $("goal").value;
  clearResourceAssumptions();
  render();
};
$("clear").onclick = () => {
  loadInput({ goal: "", parallel: input.parallel, pin: input.pin, exclude: input.exclude });
  $("goal").focus();
};
$("resources").onchange = () => { input.resources = $("resources").value; render(); };
$("pilot").onchange = () => { input.pilotPassed = $("pilot").checked; render(); };
$("parallel").onchange = () => { input.parallel = Number($("parallel").value); render(); };

function preferences() {
  return {
    pin: input.pin ?? rolePreferences(input.goal, true),
    exclude: input.exclude ?? rolePreferences(input.goal, false)
  };
}
function profile() {
  const { pin, exclude } = preferences();
  $("preferences").replaceChildren(
    ...pin.filter(id => !exclude.includes(id)).map(id => node("span","固定 · "+roles[id].name,"chip pref")),
    ...exclude.map(id => node("span","排除 · "+roles[id].name,"chip excluded")));
}
function roleView(member) {
  const row = node("details","","person");
  row.dataset.role = member.id;
  row.open = expanded.has(member.id);
  const summary = node("summary");
  const avatar = node("span","","avatar");
  const icons = { writer:"editor", method:"literature", contrast:"compare", designer:"settings",
    figure:"statistician", resources:"data", monitor:"utility", replicator:"compare", coverage:"data" };
  const image = paths[member.id] ? member.id : icons[member.id] ?? (member.reviewer ? "shield" : "search");
  avatar.append(icon(image));
  const desc = node("div","","desc");
  const name = node("strong",member.name);
  if (member.pinned) name.append(node("span","已固定","chip pref"));
  desc.append(name,node("p", member.task));
  summary.append(avatar,desc,icon("down"));
  const detail = node("div","","detail");
  for (const [key, value] of [["依据",member.reasons.join(" · ")],["交付",member.output],["验收",member.check],
    ["权限","只读建议，不联网、不调用外部工具"]]) detail.append(node("span",key),node("span",value));
  row.append(summary,detail);
  row.ontoggle = () => {
    if (!row.isConnected) return;
    if (row.open) expanded.add(member.id);
    else expanded.delete(member.id);
    updateExpand();
  };
  return row;
}
function updateExpand() {
  const all = plan?.members.length && plan.members.every(m => expanded.has(m.id));
  label("expand", all ? "全部收起" : "全部展开");
}
$("expand").onclick = () => {
  const open = !plan.members.every(m => expanded.has(m.id));
  for (const m of plan.members) open ? expanded.add(m.id) : expanded.delete(m.id);
  showWaves();
};
function showWaves() {
  $("waves").replaceChildren();
  let group, wave;
  for (const m of plan?.members ?? []) {
    if (wave !== m.wave) {
      wave = m.wave;
      const batch = node("div","",m.reviewer ? "batch review" : "batch");
      group = node("div");
      const job = m.reviewer ? "独立复核" : m.id === "runner" ? "批次规划" : "任务分工";
      group.append(node("div", "第 " + wave + " 轮　" + job, "round"));
      batch.append(node("span", String(wave).padStart(2,"0"),"order"),group);
      $("waves").append(batch);
    }
    group.append(roleView(m));
  }
  updateExpand();
}
function compare() {
  label("compare",baseline ? "结束对比" : "留作对比");
  $("changes").replaceChildren();
  if (!baseline || !plan) return;
  const current = plan.members.map(m => m.id);
  const added = current.filter(id => !baseline.includes(id));
  const removed = baseline.filter(id => !current.includes(id));
  const kept = current.filter(id => baseline.includes(id));
  for (const [verb,ids] of [["加入",added],["退出",removed],["保留",kept]]) {
    if (ids.length) $("changes").append(node("p",verb+"　"+ids.map(id => roles[id].name).join("、")));
  }
}
$("compare").onclick = () => {
  baseline = baseline ? null : plan.members.map(m => m.id);
  compare();
};
function render() {
  plan = input.goal.trim() ? planResearch(input) : null;
  const current = plan?.stage ?? (input.stage !== "auto" ? input.stage : null);
  for (const button of $("stages").children) button.setAttribute("aria-pressed", String(button.dataset.stage === current));
  $("auto").setAttribute("aria-pressed", String(!input.stage || input.stage === "auto"));
  $("resourceFields").hidden = !["experiment","pilot"].includes(current);
  $("pilotField").hidden = current !== "experiment";
  $("exampleNote").textContent = Object.values(examples).includes(input.goal) ? "示例目标 · 可直接编辑" : input.goal.length + " / 4000";
  $("title").textContent = plan?.stageName ?? "等待研究目标";
  $("why").textContent = plan ? plan.reasons.join(" · ") : "输入目标或选择示例，查看建议团队。";
  const chips = plan?.signals.map(id => node("span",signals[id].name,"chip")) ?? [];
  $("conditions").replaceChildren(...(chips.length ? chips : [node("span","暂无额外情况，可手动补充","hint")]));
  profile();
  $("warnings").replaceChildren(...(plan?.warnings ?? []).map(w => node("p",w)));
  $("gates").replaceChildren();
  if (plan?.gates.length) {
    const [first, ...rest] = plan.gates;
    const details = node(rest.length ? "details" : "div");
    const head = node(rest.length ? "summary" : "strong", "推进条件" + (rest.length ? " · " + plan.gates.length + " 项" : ""));
    if (rest.length) { head.prepend(icon("check")); head.append(icon("down")); }
    details.append(head);
    const lead = node(rest.length ? "span" : "p", first);
    if (rest.length) head.append(lead);
    else details.append(lead);
    if (rest.length) {
      const list = node("ul");
      list.append(...rest.map(g => node("li",g)));
      details.append(list);
    }
    $("gates").append(details);
  }
  const count = plan?.members.length ?? 0;
  $("size").textContent = count ? "建议团队 · " + count + " 人 / " + plan.members.at(-1).wave + " 轮" : "暂无分工";
  $("save").disabled = !plan;
  $("copy").disabled = $("expand").disabled = !count;
  $("compare").disabled = !count && !baseline;
  compare();
  showWaves();
}

function edit(people) {
  const detected = new Set(detectResearch(input.goal).signals);
  const choices = people ? roles : signals;
  const prefs = preferences();
  const fields = [];
  $("pickerHeading").textContent = people ? "调整团队角色" : "补充研究情况";
  $("pickerHint").textContent = people
    ? "按推荐、固定或排除。成员变更只影响分工建议，资源和证据条件仍然有效。"
    : "已从目标识别的情况会随目标文字更新。可在这里勾选额外情况。";
  $("choices").replaceChildren();
  $("query").hidden = !people;
  $("query").value = "";
  const roster = (plan?.members ?? []).map(m => m.id);
  const ids = people ? [...new Set([...roster, ...prefs.pin, ...prefs.exclude, ...roleIds])] : signalIds;
  for (const id of ids) {
    const item = choices[id];
    const row = node("label");
    const name = node("span",item.name);
    name.append(node("small", people ? item.task : detected.has(id) ? "从目标识别" : item.advice));
    const control = node(people ? "select" : "input");
    control.setAttribute("aria-label",item.name);
    if (people) {
      control.add(new Option("推荐","auto"));
      control.add(new Option("固定","pin"));
      control.add(new Option("排除","exclude"));
      control.value = prefs.exclude.includes(id) ? "exclude" : prefs.pin.includes(id) ? "pin" : "auto";
    } else {
      control.type = "checkbox";
      control.checked = detected.has(id) || !!input.signals?.includes(id);
      control.disabled = detected.has(id);
    }
    fields.push({ id, row, control });
    row.append(name,control);
    $("choices").append(row);
  }
  const blank = node("p","未找到匹配角色。试试“复核”或“数据”。");
  blank.hidden = true;
  $("choices").append(blank);
  $("query").oninput = () => {
    for (const { id, row } of fields) {
      row.hidden = !(roles[id].name + roles[id].task + id).includes($("query").value.trim().toLowerCase());
    }
    blank.hidden = fields.some(f => !f.row.hidden);
  };
  $("reset").onclick = () => {
    for (const { control } of fields) {
      if (people) control.value = "auto";
      else if (!control.disabled) control.checked = false;
    }
  };
  $("apply").onclick = () => {
    if (people) {
      for (const key of ["pin","exclude"]) input[key] = fields.filter(f => f.control.value === key).map(f => f.id);
    } else {
      input.signals = fields.filter(f => f.control.checked && !f.control.disabled).map(f => f.id);
    }
    $("picker").close();
    render();
  };
  $("picker").showModal();
  $("choices").scrollTop = 0;
}
$("editRoles").onclick = () => edit(true);
$("editSignals").onclick = () => edit(false);
$("close").onclick = () => $("picker").close();

function report() {
  const lines = ["CSwarm 科研分工建议 · 只读规划，未启动成员或实验",plan.stageName,
    ...plan.reasons, ...plan.warnings.map(w => "提醒　"+w),"","推进条件",...plan.gates.map(g => "• "+g)];
  for (const m of plan.members) lines.push("", "第 "+m.wave+" 轮 · "+m.name+(m.reviewer ? " · 独立复核" : ""),
    "任务　"+m.task, "依据　"+m.reasons.join("、"), "交付　"+m.output, "验收　"+m.check);
  return lines.join("\n");
}
$("copy").onclick = async () => {
  const text = report();
  try {
    await navigator.clipboard.writeText(text);
    notify("已复制分工与验收条件，未包含原始目标。");
  } catch {
    $("transferTitle").textContent = "手动复制分工";
    $("transferNote").textContent = "浏览器未允许直接复制，请复制下方已选中的内容。";
    $("transferText").hidden = false;
    $("transferText").value = text;
    $("download").hidden = true;
    $("transfer").showModal();
    $("transferText").select();
  }
};
$("save").onclick = () => {
  $("transferTitle").textContent = "保存组队配置";
  $("transferNote").textContent = "JSON 会以明文包含研究目标、阶段选择、角色偏好和资源假设。请保存在本地私有目录，避免写入密钥或未公开数据。";
  $("transferText").hidden = true;
  $("download").hidden = false;
  $("transfer").showModal();
};
$("cancelTransfer").onclick = () => $("transfer").close();
$("download").onclick = () => {
  const link = node("a");
  link.download = "cswarm-research.json";
  link.href = URL.createObjectURL(new Blob([JSON.stringify(validateInput(input),null,2)], { type:"application/json" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  $("transfer").close();
};
$("load").onclick = () => $("file").click();
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  $("file").value = "";
  try {
    if (file.size > 65536) throw new Error();
    const data = new TextDecoder("utf-8",{ fatal:true }).decode(await file.arrayBuffer());
    const next = validateInput(JSON.parse(data));
    loadInput(next);
    notify("配置已导入，资源设置只用于建议。");
  } catch {
    notify("无法导入。请选择不超过 64 KiB 的有效 UTF-8 组队配置。");
  }
};
loadInput({ goal:examples.tradeoff });
setupTasks({ $, node, label, notify, current: () => ({ input, plan }) });
