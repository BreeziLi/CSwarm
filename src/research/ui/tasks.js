import { demoExecutor, demoSpec } from "../run/demo.js";
import { ResearchRun, estimateWorkload, workloadLines } from "../run/workflow.js";
import { roles } from "../catalog.js";

const steps = ["准备共享证据", "两名作者提交", "复核安全拦截率", "退回正常任务完成率", "只重算退回项", "完成独立复核"];
const taskState = { pending:"待提交", review:"待复核", revise:"已退回", accepted:"复核通过", blocked:"返工到限" };
const runState = { complete:"全部复核通过", ready:"进行中", paused:"待处理", blocked:"仍有未通过项", uncertain:"上批结果未知" };

export function setupTasks({ $, node, label, notify, current }) {
  let index = 0, reports, imported;
  let page = "demo";
  const tab = (next) => {
    page = next;
    for (const b of $("modes").children) b.setAttribute("aria-pressed", String(next === b.dataset.page));
    $("review").hidden = next === "prepare";
    for (const id of ["prepare","demo","inspect"]) $(id).hidden = id !== next;
    if (page === "demo") {
      if (reports) showStep(index);
      else void rehearse().catch(() => notify("演练未完成，请重新打开页面。"));
    }
    if (page === "prepare") prepare();
    if (page === "inspect") display(imported);
  };
  for (const b of $("modes").children) b.onclick = () => tab(b.dataset.page);
  function route() {
    const open = location.hash === "#tasks";
    $("planner").hidden = open;
    $("tasks").hidden = !open;
    $("load").hidden = $("save").hidden = open;
    label("workbench", open ? "返回组队" : "任务工作台");
    if (open) tab(page);
    window.scrollTo(0,0);
  }
  $("workbench").onclick = () => { location.hash = $("tasks").hidden ? "tasks" : "planner"; };
  window.addEventListener("hashchange",route);

  function display(report) {
    const out = $("report");
    if (!report) {
      out.replaceChildren(node("h1","查看报告"), node("p","选择由本机命令行导出的状态 JSON，查看每个版本和独立复核意见。","hint"));
      return;
    }
    const panel = document.createDocumentFragment();
    const head = node("div","","line reportTitle");
    head.append(node("h1",report.mode === "demo" ? "复核演练" : "科研任务报告"),
      node("span",runState[report.status],report.status === "complete" ? "chip" : "chip pref"));
    panel.append(head,node("p",report.stage+" · "+report.version+(page === "inspect" ? " · 从文件导入" : " · 合成样例"),"hint"));
    const stats = node("div","","counts");
    for (const [text,amount] of [["通过项目",report.accepted+" / "+report.tasks.length],
      ["有效回传",report.returned+" / "+report.dispatched],["作者返工",report.revisions+" 次"]]) {
      const stat = node("div");
      stat.append(node("span",text),node("strong",amount));
      stats.append(stat);
    }
    panel.append(stats);
    if (page === "inspect" && report.findings?.length) {
      const findings = node("section","","finding");
      findings.append(node("strong","主控汇总 · 仅收录复核通过的版本"));
      for (const finding of report.findings) findings.append(node("p",roles[finding.task].name+" V"+finding.version+"　"+finding.summary));
      if (report.uncited?.length) findings.append(node("p","尚未引用　"+report.uncited.join("、")));
      panel.append(findings);
    }
    if (report.mode === "demo" && page === "demo") {
      const notes = [
        "两名作者将分别核对 6 项高风险任务和 8 项正常任务。",
        "演练在正常任务表里故意多计 1 次完成。复核员将独立重算两表。",
        "安全拦截率已通过。下一步核对正常任务表中的每一行。",
        "复核员查到 1 次多计。保留安全拦截率，只退回正常任务这一项。",
        "作者已修正为 5/8，等待独立复核。首版仍可查看。",
        "候选方法多拦截了 2 项高风险任务，也少完成了 2 项正常任务。仅说明这两张合成表中的变化。"
      ];
      panel.append(node("p",notes[index],"finding"));
    }
    if (report.failures?.length) panel.append(node("p","历史未收齐批次 · "+report.failures.map(f => f.batch).join("、"),"notice"));
    for (const t of report.tasks) {
      const section = node("section","","reportTask");
      const title = node("div","","line");
      title.append(node("h2",t.name),node("span",taskState[t.status],t.status === "accepted" ? "chip" : "chip excluded"));
      section.append(title);
      if (!t.attempts.length) section.append(node("p",roles[t.id].output,"hint"));
      t.attempts.forEach((a,i) => {
        const item = node("div","","revision");
        item.append(node("span","V"+(i+1),"versionTag"));
        const content = node("div");
        const sub = a.submission;
        content.append(node("p",sub.summary));
        if (report.mode !== "demo" && sub.metrics.length) {
          content.append(node("p",sub.metrics.map(m => m.label+" "+m.numerator+"/"+m.denominator).join(" · ")));
        }
        content.append(node("p","引用　"+sub.citations.join(" · "),"hint"));
        for (const r of a.reviews) {
          const ok = r.verdict.decision === "accept";
          const note = node("div","",ok ? "reviewNote" : "reviewNote returned");
          note.append(node("strong",roles[r.role].name+(ok ? " · 通过" : " · 退回")),
            node("span",r.verdict.reason+" ["+r.verdict.citations.join(", ")+"]"));
          content.append(note);
        }
        item.append(content);
        section.append(item);
      });
      panel.append(section);
    }
    if (report.mode === "codex") {
      panel.append(node("p","通过仅表示交付经成员复核，科研主张与证据仍需作者确认。","hint"));
      for (const w of report.warnings) panel.append(node("p",w,"notice"));
    }
    out.replaceChildren(panel);
  }

  // Recompute every stage using the same scheduling and validation as the CLI.
  async function rehearse() {
    const run = new ResearchRun(demoSpec,"demo");
    const history = [run.report()];
    while (await run.step(demoExecutor)) history.push(run.report());
    if (history.length !== steps.length || history.at(-1).status !== "complete") throw new Error();
    reports = history;
    if (page === "demo") showStep(history.length - 1);
  }
  function showStep(i) {
    if (!reports || i < 0 || i >= reports.length) return;
    index = i;
    $("steps").replaceChildren(...steps.map((text,n) => {
      const b = node("button",text);
      b.prepend(node("span",String(n+1).padStart(2,"0"),"order"));
      b.setAttribute("aria-pressed",String(n === i));
      if (n < i) b.className = "past";
      b.onclick = () => showStep(n);
      return b;
    }));
    $("roundCount").textContent = (i+1)+" / "+reports.length;
    $("previous").disabled = !i;
    label("forward",i === reports.length-1 ? "重新演练" : "下一步");
    display(reports[i]);
  }
  $("previous").onclick = () => showStep(index-1);
  $("forward").onclick = () => showStep((index+1)%steps.length);
  for (const source of demoSpec.evidence) {
    const [caption, ...rows] = source.text.split("\n");
    const table = node("table");
    table.append(node("caption",source.id+" · "+caption));
    for (const [n, row] of rows.entries()) {
      const tr = node("tr");
      for (const cell of row.split(",")) tr.append(node(n ? "td" : "th",cell));
      table.append(tr);
    }
    $("sources").append(table);
  }

  function prepare() {
    const { plan, input } = current();
    $("planText").textContent = input.goal || "请返回组队页填写目标。";
    $("planPeople").replaceChildren(...(plan?.members ?? []).map(m => node("span",m.name,m.reviewer ? "chip pref" : "chip")));
    $("workload").replaceChildren();
    let warning = "";
    try {
      if (!plan?.stage) throw new Error("请先返回组队页确定阶段和成员。");
      const workload = estimateWorkload(plan, Number($("cap").value));
      $("workload").append(...workloadLines(workload).map(line => node("p",line,"hint")));
      warning = workload.warning;
    } catch (error) { warning = error.message; }
    $("savePack").disabled = !!warning;
    $("packageError").textContent = warning;
  }
  $("cap").onchange = prepare;
  function addEvidence() {
    const rows = $("evidence");
    const field = node("div","","sourceInput");
    const row = node("div","","line");
    const id = node("input");
    id.placeholder = "证据编号";
    id.setAttribute("aria-label","证据编号");
    id.autocomplete = "off";
    id.maxLength = 48;
    let n = 1;
    const used = [...rows.querySelectorAll("input")].map(e => e.value);
    while (used.includes("E"+n)) n++;
    id.value = "E"+n;
    const remove = node("button","移除","flat");
    remove.onclick = () => {
      field.remove();
      $("addEvidence").disabled = false;
      if (!rows.children.length) addEvidence();
    };
    row.append(id,remove);
    const text = node("textarea");
    text.rows = 4;
    text.maxLength = 8000;
    text.placeholder = "粘贴脱敏的表格或原始记录，保留样本编号、分母和失败项。";
    text.setAttribute("aria-label","证据正文");
    text.spellcheck = false;
    text.autocomplete = "off";
    field.append(row,text);
    rows.append(field);
    $("addEvidence").disabled = rows.children.length >= 16;
  }
  $("addEvidence").onclick = addEvidence;
  $("resetPack").onclick = () => {
    $("evidence").replaceChildren();
    $("version").value = "";
    prepare();
    addEvidence();
  };
  addEvidence();
  $("savePack").onclick = () => {
    try {
      const evidence = [...$("evidence").children].map(f => ({
        id: f.querySelector("input").value.trim(), text: f.querySelector("textarea").value
      }));
      const run = new ResearchRun({
        plan:current().input, evidence, version:$("version").value, maxRevisions:Number($("cap").value)
      },"codex");
      const link = node("a");
      link.download = "task.json";
      link.href = URL.createObjectURL(new Blob([JSON.stringify(run.spec)],{ type:"application/json" }));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),10000);
      $("packageError").textContent = "";
      $("instructions").open = true;
      notify("已生成任务包。未启动模型。");
    } catch (e) { $("packageError").textContent = e.message; }
  };
  $("importReport").onclick = () => $("reportFile").click();
  $("reportFile").onchange = async () => {
    const file = $("reportFile").files[0];
    if (!file) return;
    $("reportFile").value = "";
    try {
      if (file.size > 2*1024*1024) throw new Error();
      const data = JSON.parse(await file.text());
      if (!["codex","demo"].includes(data.mode) || !Object.hasOwn(runState,data.status) ||
          !Array.isArray(data.tasks) || !data.tasks.length || data.tasks.length > 25 ||
          !data.tasks.every(t => Object.hasOwn(roles,t.id) && Object.hasOwn(taskState,t.status) &&
            Array.isArray(t.attempts) && t.attempts.length <= 3)) throw new Error();
      if (page === "inspect") display(data);
      imported = data;
    } catch { notify("未导入。请选择 research-run status --json 生成的完整报告。"); }
  };
  route();
}
