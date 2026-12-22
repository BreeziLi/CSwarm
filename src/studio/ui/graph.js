const paths = {
  folder:"M3 6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2ZM3 10h18",
  down:"m6 9 6 6 6-6", up:"m6 15 6-6 6 6",
  scan:"M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M5 12h14",
  save:"M3 16v4h18v-4M12 3v12m-5-5 5 5 5-5", load:"M3 16v4h18v-4M12 15V3m-5 5 5-5 5 5",
  refresh:"M3 11a9 9 0 0115-6l2 2m0-5v5h-5M21 13a9 9 0 01-15 6l-2-2m0 5v-5h5",
  team:"M2 20v-2a5 5 0 015-5h4a5 5 0 015 5v2M13 6a4 4 0 11-8 0 4 4 0 018 0M17 3a4 4 0 010 7m1 4q4 1 4 6",
  stars:"M10 3q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5",
  play:"M6 4v16l14-8Z", send:"m2 10 19-7-7 19-3-9-9-3Zm9 3L21 3", copy:"M9 9h12v12H9ZM5 15H3V3h12v2",
  graph:"M9 3h6v5H9ZM3 16h6v5H3Zm12 0h6v5h-6Zm-3-8v4m-6 4v-4h12v4",
  docs:"M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h4", pulse:"M2 12h4l3-8 5 16 3-8h5",
  plus:"M12 4v16M4 12h16",x:"M5 5l14 14M5 19 19 5",edit:"m14 6 4 4M4 20l5-1L21 7l-4-4L5 15Z",
  code:"m7 6-5 6 5 6m10-12 5 6-5 6m-3-15-4 18",video:"M3 5h13v14H3Zm13 5 5-3v10l-5-3Z",
  study:"M2 9 12 4l10 5-10 5Zm4 2v6q6 5 12 0v-6m3 0v6",
  research:"M9 3h6m-5 0v7L4 20h16l-6-10V3M8 14h8", design:"M3 4h8v7H3Zm12 0h6v16h-6ZM3 15h8v5H3Z",
  writing:"M4 3h9M4 8h7M4 13h4m0 7 5-1 9-9-4-4-9 9Z",
  general:"m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5",
  review:"M12 2 4 5v6c0 6 8 11 8 11s8-5 8-11V5Zm-4 9 3 3 5-6",
  data:"M4 6c0-4 16-4 16 0S4 10 4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0",
  test:"M9 4H4v17h16V4h-5M9 2h6v5H9Zm0 11 2 2 4-5",
  sound:"M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4",
  moon:"M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8Z",
  sun:"M12 3v2m0 14v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M3 12h2m14 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4M16 12a4 4 0 11-8 0 4 4 0 018 0Z",
  bookmark:"M6 3h12a1 1 0 011 1v17l-7-4-7 4V4a1 1 0 011-1Z",
  tune:"M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  terminal:"M4 17l6-6-6-6m8 14h8"
};
export const $ = id => document.getElementById(id);
export const el = (tag, text, cls) => {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (cls) out.className = cls;
  return out;
};
export function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns,"svg");
  const p = document.createElementNS(ns,"path");
  p.setAttribute("d", paths[name] || paths.general);
  for (const [k,v] of Object.entries({class:"icon",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"})) svg.setAttribute(k,v);
  svg.append(p);
  return svg;
}
export const btn = (label, action, cls, glyph) => {
  const b = el("button",label,cls);
  if (glyph) b.prepend(icon(glyph));
  b.onclick = action;
  return b;
};
export const taskState = { waiting:"待命",active:"执行中",done:"已交付",failed:"遇阻" };
export const runState = {ready:"待启动",running:"运行中",pausing:"批后暂停",paused:"已暂停",done:"已收齐交付",blocked:"需要处理",stopping:"停止中",stopped:"已停止"};
const memberIcon = (m,t) => {
  if(m.review) return "review";
  for(const [name,match] of Object.entries({data:/数据|资源|统计/,test:/测试|核对|清单/,design:/界面|视觉|分镜|版式/,sound:/音|声/,writing:/文|稿|编剧/,video:/剪辑|动画/,code:/开发|代码|工程/}))
    if(match.test(m.label)) return name;
  return t;
};
function levels(members) {
  const groups = [];
  const orders = new Map();
  const depth = m => {
    if(!orders.has(m.name)) orders.set(m.name,m.dependsOn.length ? 1 + Math.max(...m.dependsOn.map(id => depth(members.find(x=>x.name===id)))) : 0);
    return orders.get(m.name);
  };
  for(const m of members) (groups[depth(m)] ??= []).push(m);
  return groups;
}
let sequence = [];
export function renderGraph({members, writer, template, edit, lead, parallel}) {
  const nodes = $("nodes");
  nodes.replaceChildren();
  sequence = [];
  const hub = btn("",lead,"node lead");
  hub.id = "hub";
  const symbol = el("span",undefined,"avatar");
  symbol.append(icon("graph"));
  const who = el("div",undefined,"who");
  who.append(el("strong","CSwarm 主控"),el("small",members.length+" 名成员 · 并发上限 "+parallel));
  hub.append(symbol,who,el("span",undefined,"grow"),icon("docs"));
  nodes.append(hub);
  const layers = levels(members);
  for(const group of layers) {
    const row = el("div",undefined,"level");
    for(const m of group) {
      const b = btn("",()=>edit(m.name),"node " + (m.status || ""));
      b.id = "agent-" + m.name;
      b.title = m.label + " · " + m.brief;
      const head = el("div",undefined,"row");
      const avatar = el("span",undefined,"avatar " + (m.review ? "review" : m.name === writer ? "writer" : "person"+ (members.indexOf(m)%4)));
      avatar.append(icon(m.name === writer ? "edit" : memberIcon(m,template)));
      const identity = el("div",undefined,"who");
      identity.append(el("strong",m.label,"clamp"),el("small","@"+m.name,"clamp"));
      const end = m.status ? el("span",taskState[m.status],"state "+m.status) : icon("edit");
      if (!m.status) end.classList.add("edit");
      head.append(avatar, identity, end);
      const tags = el("div",undefined,"node-tags");
      if (m.review) tags.append(el("span","独立评审","node-tag review"));
      else if (m.name === writer) tags.append(el("span","唯一可写","node-tag writer"));
      else tags.append(el("span","只读执行","node-tag"));
      if (m.dependsOn.length) tags.append(el("span","依赖 "+m.dependsOn.length,"node-tag"));
      else tags.append(el("span","首轮并行","node-tag"));
      if (m.attempt > 1) tags.append(el("span","第 "+m.attempt+" 轮","node-tag"));
      b.append(head, el("p",m.error || m.brief), tags);
      row.append(b);
      const from = m.dependsOn.length ? m.dependsOn.map(n=>"agent-"+n) : ["hub"];
      for(const id of from) sequence.push([id,b.id,m.status]);
    }
    nodes.append(row);
  }
  $("boardCount").textContent = members.length + " 位成员 · " + layers.length + " 层协作";
  requestAnimationFrame(()=>layout());
}

let fit = true;
$("fit").onclick = () => {
  fit = !fit;
  $("fit").lastChild.textContent = fit ? "适应窗口" : "原始大小";
  layout();
};
export function layout(){
  const map = $("map"), lines = $("edges"), view = $("scroll");
  if(!view.offsetWidth || !$("hub")) return;
  map.style.zoom = 1;
  lines.replaceChildren();
  const base = map.getBoundingClientRect();
  const css = getComputedStyle(document.documentElement);
  const cDone = css.getPropertyValue("--edge-done").trim() || "#14b8a6";
  const cActive = css.getPropertyValue("--edge-active").trim() || "#7c63f8";
  const cIdle = css.getPropertyValue("--edge-idle").trim() || "#b3bdd6";
  const cDot = css.getPropertyValue("--edge-dot").trim() || "#8b75f7";
  for(const [id,to,status] of sequence) {
    const a = $(id).getBoundingClientRect(), b = $(to).getBoundingClientRect();
    const x = a.left+a.width/2-base.left, y = a.bottom-base.top;
    const xx = b.left+b.width/2-base.left, yy = b.top-base.top;
    const path = document.createElementNS(lines.namespaceURI,"path");
    const mid = (y+yy)/2;
    const via = x < base.width/2 ? 3 : base.width-3;
    const d = yy-y < 86 ? " C"+x+" "+mid+" "+xx+" "+mid+" "+xx+" "+yy :
      " V"+(y+10)+" Q"+x+" "+(y+16)+" "+via+" "+(y+16)+" V"+(yy-16)+" Q"+xx+" "+(yy-16)+" "+xx+" "+yy;
    path.setAttribute("d","M"+x+" "+y+d);
    path.setAttribute("stroke",status==="done"?cDone:status==="active"?cActive:cIdle);
    path.setAttribute("stroke-width",status==="active"?"2":"1.6");
    path.setAttribute("fill","none");
    if (status === "active") path.setAttribute("class","flowing");
    lines.append(path);
    for (const [px,py] of [[x,y],[xx,yy]]) {
      const dot = document.createElementNS(lines.namespaceURI,"circle");
      dot.setAttribute("cx",px);dot.setAttribute("cy",py);dot.setAttribute("r","3");
      dot.setAttribute("fill",status==="done"?cDone:status==="active"?cActive:cDot);
      lines.append(dot);
    }
  }
  const style = getComputedStyle(view);
  const max = (view.clientWidth - parseFloat(style.paddingLeft)*2 - 2) / base.width;
  map.style.zoom = fit ? Math.max(.74,Math.min(1, max,(view.clientHeight-24)/base.height)) : 1;
}
new ResizeObserver(layout).observe($("scroll"));
