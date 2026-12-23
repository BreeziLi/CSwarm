import { wires } from "./handoff.js";
import { drawRecap } from "./recap.js";
import { minimumDiagramHeight, stations } from "../handoff-layout.js";
import { tierLabel } from "../routing.js";
import { canMention, displayName, filterPosts, handoffPages, memberStates, messageLabels, orderedPosts, plannedLinks, replayFrame, unreadPosts } from "../pane-data.js";

function profile(m) {
  return [m?.model, m?.effort && ("思考强度 " + m.effort), tierLabel[m?.tier]].filter(Boolean).join(" · ");
}
function status(m) {
  return m?.nativeDone ? "已交付" : memberStates[m?.state] || "";
}

const paths = {
  recap: "M3 20h18M5 16V9m6 7V4m6 12v-5",
  board: "M3 4h18v13H9l-5 4v-4H3Z M7 9h10M7 13h6",
  members: "M2 20q0-6 6-6t6 6M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 4q6 3 0 7m1 3q5 1 5 6",
  graph: "M5 17 11 7m2 0 6 10M8 19h8M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
  follow: "M5 19h14M12 3v12m-5-5 5 5 5-5",
  play: "M6 4v16l14-8Z", pause: "M8 4v16M16 4v16",
  prev: "M16 5 9 12l7 7", next: "m8 5 7 7-7 7",
  reply: "m9 5-6 6 6 6m-6-6h9q8 0 9 8",
  clear: "M6 6l12 12M6 18 18 6",
  critical: "M12 2 22 12 12 22 2 12Z M12 8 16 12 12 16 8 12Z",
  standard: "M12 3 22 8 12 13 2 8Z M2 12l10 5 10-5M2 16l10 5 10-5",
  routine: "M5 9h15l-4-4m4 10H5l4 4",
  review: "M12 2 21 6v6q0 6-9 10-9-4-9-10V6Z M8 12l3 3 5-6",
  worker: "M12 2 21 7v10l-9 5-9-5V7Z M7 12h10M12 7v10",
};
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = "sw-" + cls;
  if (text != null) node.textContent = text;
  return node;
};
const box = (cls, ...nodes) => {
  const out = el("div", cls);
  out.append(...nodes);
  return out;
};
const vector = (tag, attrs) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
};
function glyph(key) {
  const svg = vector("svg", { width:16, height:16, viewBox:"0 0 24 24", "aria-hidden":true });
  svg.append(vector("path", { d:paths[key], stroke:"currentColor", "stroke-linecap":"round", "stroke-linejoin":"round", "stroke-width":1.75, fill:"none" }));
  return svg;
}
function button(cls, text, action, path, title) {
  const out = el("button", cls, text);
  out.type = "button";
  if (path) out.prepend(glyph(path));
  if (title) { out.title = title; out.setAttribute("aria-label", title); }
  out.onclick = action;
  return out;
}
const pressed = (b, state) => b.setAttribute("aria-pressed", String(state));
function search(title, onChange) {
  const input = el("input", "query");
  input.placeholder = title;
  input.setAttribute("aria-label", title);
  input.type = "search";
  input.oninput = onChange;
  return { input, field: box("search", glyph("search"), input) };
}
function stamp(at) {
  const date = new Date(at);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour12:false });
}
function presentation(post) {
  const text = post.text.replace(/^\[brief -> @[^\n]*? for full brief\]\s*/, "");
  // Strip a repeated routing prefix only if all the handles are real recipients.
  const prefix = text.match(/^(?:@[\w-]+\s+)+/)?.[0];
  return prefix && prefix.trim().split(/\s+/).every(h => post.targets.includes(h.slice(1)))
    ? text.slice(prefix.length) || text : text;
}

export function createPane(container, { mention } = {}) {
  let members = [], posts = [], tab = document.body.classList.contains("native-mode")?"graph":"board", lastRead = 0, follow = true;
  let cursor = null, clock, selected = "", cachedPosts = "", cachedMembers = "";
  const label = name => displayName(name, members);
  const member = name => members.find(m => m.name === name);
  const root = box("pane");
  container.append(root);
  const tabs = box("tabs");
  tabs.setAttribute("role","group");
  tabs.setAttribute("aria-label","团队面板");
  const pages = { board:box("board"), members:box("members"), graph:box("graph"), recap:box("recap") };
  const selectors = {};
  const badge = el("span","badge");
  const size = el("span","size");
  for (const [key,title] of Object.entries({board:"看板", members:"成员", graph:"关系图", recap:"复盘"})) {
    const b = button("tab",title,()=>select(key),key);
    b.dataset.pane = key;
    selectors[key] = b;
    tabs.append(b);
  }
  selectors.board.append(badge);
  selectors.members.append(size);
  root.append(tabs,...Object.values(pages));
  const latest = () => posts.at(-1)?.seq || 0;
  function avatar(name) {
    const a = el("span","avatar",Array.from(label(name))[0]?.toUpperCase());
    a.dataset.tone = (name === "coordinator" || name === "root") ? "lead" : name === "user" ? "user" :
      member(name)?.review ? "review" : String(Math.max(0,members.findIndex(m=>m.name===name)) % 4);
    a.setAttribute("aria-hidden",true);
    return a;
  }
  function invite(m, compact=false) {
    const b = button("mention", compact ? "" : "@", ()=>mention(m.name), compact ? "reply" : null, "在对话中提及 @" + m.name);
    b.hidden = !mention || !canMention(m);
    return b;
  }

  // Keep search fields mounted while new posts arrive. A paused board never
  // advances the read cursor on account of a server refresh or an active filter.
  const q = search("搜索消息或 #序号", filter);
  const who = el("select","who");
  who.setAttribute("aria-label","按成员筛选");
  who.onchange = filter;
  const direction = el("select","direction");
  direction.setAttribute("aria-label","发言或接收");
  direction.append(new Option("往来","both"), new Option("发出","from"), new Option("收到","to"));
  direction.onchange = filter;
  const following = button("follow","跟随",()=>setFollow(!follow),"follow","自动跟随最新消息");
  const log = box("log");
  log.tabIndex = 0;
  log.setAttribute("aria-label","团队消息记录");
  const jump = button("jump","",()=>setFollow(true),"follow");
  pages.board.append(box("controls",q.field,who,direction,following),log,jump);
  const filtering = () => !!(who.value || q.input.value.trim());
  function filter() {
    if (!who.value) direction.value = "both";
    drawBoard(true);
  }
  function byMember(name) {
    q.input.value = "";
    who.value = name;
    direction.value = "both";
    select("board");
  }
  function setFollow(value) {
    follow = value;
    if (follow) {
      q.input.value = who.value = "";
      direction.value = "both";
      lastRead = latest();
    }
    drawBoard(follow);
  }
  function syncUnread() {
    const n = unreadPosts(posts, lastRead).length;
    badge.hidden = !n;
    badge.textContent = String(n);
    jump.hidden = !n;
    if(n) jump.replaceChildren(glyph("follow"), n + " 条新消息");
    pressed(following, follow);
  }
  log.onscroll = () => {
    if (tab !== "board" || filtering() || !log.clientHeight) return;
    if (follow && log.scrollHeight-log.scrollTop-log.clientHeight > 36) {
      follow=false;
      pressed(following,false);
    }
  };
  function buildPost(post) {
    const sender = button("from", label(post.name), ()=>byMember(post.name));
    sender.title = "筛选 @" + post.name + " 的往来";
    const kind = el("span","kind",messageLabels[post.kind] || post.kind);
    kind.dataset.kind=post.kind;
    const time=el("time", "time", "#"+post.seq+"  "+stamp(post.at));
    const head = box("line",sender,kind,time);
    if (canMention(member(post.name))) head.append(invite(member(post.name),true));
    const body = box("main",head);
    if (post.targets.length) {
      const people = box("to", "→");
      for (const dest of post.targets) people.append(button("recipient", "@"+dest, ()=>byMember(dest)));
      body.append(people);
    }
    const text = presentation(post);
    const copy = el("div","body",text);
    body.append(copy);
    if (text.length > 500 || text.split("\n").length > 8) {
      copy.classList.add("sw-fold");
      const expand = button("expand", "展开全文", () => {
        const folded = copy.classList.toggle("sw-fold");
        expand.textContent = folded ? "展开全文" : "收起";
        expand.setAttribute("aria-expanded", String(!folded));
      });
      expand.setAttribute("aria-expanded","false");
      body.append(expand);
    }
    const item = box("post",avatar(post.name),body);
    item.dataset.seq=String(post.seq);
    return item;
  }
  const rows = new Map();
  function drawBoard(reset=false) {
    const offset=log.scrollTop;
    const list = filterPosts(posts,members,q.input.value,who.value,direction.value);
    const fragment = document.createDocumentFragment();
    let divider;
    direction.hidden=!who.value;
    if(!list.length) {
      const empty = box("empty",glyph("board"), el("strong","",filtering()?"没有匹配的消息":members.length?"等待第一条消息":"等待组队"));
      if(filtering()) empty.append(button("expand","清除筛选",()=>byMember("")));
      else if(members.length) {
        const team = box("preview");
        for(const m of members) team.append(box("previewName",avatar(m.name),m.label));
        empty.append(team);
      }
      fragment.append(empty);
    }
    for(const post of list) {
      if(post.seq>lastRead && !divider) {
        divider=box("unread","以下为新消息");
        fragment.append(divider);
      }
      if(!rows.has(post.seq))rows.set(post.seq,buildPost(post));
      fragment.append(rows.get(post.seq));
    }
    log.replaceChildren(fragment);
    log.scrollTop = follow && !filtering() && !divider ? log.scrollHeight :
      reset ? (divider ? divider.offsetTop : 0) : offset;
    syncUnread();
  }
  const mq = search("查找成员、模型或分工",drawMembers);
  const roster = box("list");
  pages.members.append(box("controls",mq.field),roster);
  function drawMembers() {
    const items = [];
    const query = mq.input.value.toLowerCase().trim();
    for(const state of ["working","done","waiting","pending","stopped","killed"]) {
      const group = members.filter(m=>(m.nativeDone?"done":m.state)===state && [m.label,"@"+m.name,profile(m),m.brief].join(" ").toLowerCase().includes(query));
      if(!group.length)continue;
      const heading = box("group",(state==="done"?"已交付":memberStates[state])+" · "+group.length);
      heading.dataset.state=state;
      items.push(heading);
      for(const m of group) {
        const last=posts.findLast(post=>post.name===m.name);
        const name=el("strong","name",m.label);
        const title=box("line",name, el("span","handle","@"+m.name));
        if(last)title.append(el("span","latest","#"+last.seq));
        const description = el("div","brief",m.brief);
        description.title = m.brief;
        const main=box("main",title, description);
        if(profile(m))main.append(el("div","profile",profile(m)));
        if(m.error)main.append(el("div","error",m.error));
        const entry=button("person","",()=>byMember(m.name),null,"查看 "+m.label+" 的往来消息");
        entry.append(avatar(m.name),main);
        items.push(box("member",entry,invite(m)));
      }
    }
    roster.replaceChildren(...(items.length?items:[box("empty",glyph("members"),members.length?"没有匹配的成员":"尚未组队")]));
  }
  const backward = button("step","",()=>seek(index()-1),"prev","上一条");
  const forward = button("step","",()=>seek(index()+1),"next","下一条");
  const play = button("play","",togglePlay,"play","播放回放");
  const slider = el("input","slider");
  slider.type = "range"; slider.min = "0"; slider.step = "1";
  slider.setAttribute("aria-label","按消息回放");
  slider.oninput = ()=>seek(Number(slider.value));
  const position = el("span","pos");
  const live = button("live",document.getElementById("cswarm-archive")?"最后":"实时",()=>seek(null));
  let page = 0, showPlan = true, showSent = true;
  const stage = box("stage");
  const canvas = box("canvas");
  stage.append(canvas);
  const detail = box("detail");
  const sent = button("sent","",()=>{showSent=!showSent;if(!showSent)showPlan=true;page=0;drawGraph();});
  const plan = button("plan","",()=>{showPlan=!showPlan;if(!showPlan)showSent=true;page=0;drawGraph();});
  sent.title="实线从发送者指向接收者，点击切换投递记录";
  plan.title="虚线从上游指向下游，点击切换计划依赖";
  const prevPage = button("step","",()=>{page--;drawGraph();},"prev","上一组成员");
  const nextPage = button("step","",()=>{page++;drawGraph();},"next","下一组成员");
  const pageNumber = el("span","pos");
  const pager = box("pager",prevPage,pageNumber,nextPage);
  pages.graph.append(box("controls",backward,play,forward,slider,position,live),
    box("legendBar",sent,plan,pager),stage,detail);
  function index() {
    return cursor==null ? posts.length-1 : posts.findIndex(p=>p.seq===cursor);
  }
  function pause() {
    clearInterval(clock);
    clock=undefined;
    play.replaceChildren(glyph("play"));
    play.title="播放回放";
    play.setAttribute("aria-label",play.title);
  }
  function seek(n) {
    pause();
    page=0;
    pages.graph.scrollTop=0;
    detail.scrollTop=0;
    cursor=n==null?null:posts[n]?.seq??null;
    drawGraph();
  }
  function togglePlay() {
    if(clock){ pause(); return; }
    page=0;
    pages.graph.scrollTop=0;
    detail.scrollTop=0;
    if(index()>=posts.length-1)cursor=posts[0]?.seq??null;
    play.replaceChildren(glyph("pause"));
    play.title="暂停回放";
    play.setAttribute("aria-label",play.title);
    clock=setInterval(()=>{
      cursor=posts[index()+1]?.seq??null;
      if(index()>=posts.length-1)pause();
      drawGraph();
    },1050);
    drawGraph();
  }
  function seekLink(edge) {
    seek(posts.findIndex(p=>p.seq===edge.lastSeq));
  }
  function focusPerson(name) {
    pause();
    selected=selected===name?"":name;
    page=0;
    drawGraph();
    pages.graph.scrollTop=0;
    detail.scrollTop=0;
    stage.scrollTop=0;
  }
  function caption(post, heading) {
    const b=button("caption","",()=>{
      who.value="";
      direction.value="both";
      q.input.value="#"+post.seq;
      select("board");
    });
    const kind=el("span","kind",messageLabels[post.kind]||post.kind);
    kind.dataset.kind=post.kind;
    const head=box("line",el("strong","headline",heading),kind,el("time","time","#"+post.seq+"   "+stamp(post.at)),glyph("next"));
    const route=label(post.name)+(post.targets.length?"  →  "+post.targets.map(label).join("、"):"");
    const names=el("strong","route",route);
    names.title=route;
    b.append(head,names,el("span","summary",presentation(post)));
    b.title="在看板中查看 #"+post.seq+" 全文";
    return b;
  }
  function station(name, current) {
    const m=member(name);
    const lead=name==="root"||name==="coordinator";
    const meta=profile(m);
    // A snapshot reports current state only. A replay must not attribute it
    // or a future model configuration to an earlier message.
    const state=cursor==null?status(m):"";
    const title=[label(name)+" @"+name,state,cursor==null?meta:"",cursor==null?m?.brief:""].filter(Boolean).join("\n");
    const b=button("station","",()=>focusPerson(name),null,"筛选 "+label(name)+" 的关系");
    b.title=title;
    b.setAttribute("aria-label","筛选 "+title.replaceAll("\n","，")+" 的关系");
    b.dataset.person=name;
    b.dataset.lead=String(lead);
    b.dataset.activity=name===current?.name?"source":current?.targets.includes(name)?"target":"";
    pressed(b,selected===name);
    const nameRow=box("line",el("strong","name",label(name)));
    const tier=cursor==null && Object.hasOwn(tierLabel,m?.tier) ? m.tier : "";
    const role=tier || (cursor==null && m?.review?"review":"worker");
    const mark=el("span","role");
    mark.dataset.role=role;
    mark.title=tierLabel[tier]||label(name);
    mark.append(glyph(lead?"graph":role));
    nameRow.prepend(mark);
    const second=box("line",el("span","handle","@"+name));
    if(state) {
      const badge=el("span","state",state);
      badge.dataset.state=m.nativeDone?"done":m.state;
      second.append(badge);
    }
    b.append(nameRow,second);
    if((m?.model || m?.effort) && cursor==null)b.append(el("span","model",[m.model,m.effort].filter(Boolean).join(" · ")));
    return b;
  }
  let diagram;
  function layoutDiagram({width,height}) {
    if(!diagram || !width || !height || tab!=="graph")return;
    if(diagram.width===width && diagram.height===height)return;
    const {names,detailed,buttons,svg,links,seq}=diagram;
    const positions=stations(names,width,height,detailed);
    for(const [name,node] of positions) {
      const b=buttons.get(name);
      b.style.left=(node.x-node.w/2)+"px";
      b.style.top=(node.y-node.h/2)+"px";
      b.style.width=node.w+"px";
      b.style.height=node.h+"px";
    }
    svg.replaceChildren();
    wires(svg,positions,links,seq,{vector,label,seekLink,animate:!diagram.width});
    diagram.width=width;
    diagram.height=height;
  }
  function drawGraph() {
    if(cursor!=null && index()===-1)cursor=posts[0]?.seq??null;
    const frame=replayFrame(posts,cursor);
    const {current,edges}=frame;
    const at=frame.index;
    const people=cursor==null ? [...new Set([...members.map(m=>m.name),...frame.people])] : frame.people;
    if(!people.includes(selected))selected="";
    pressed(live,cursor==null);
    slider.max=String(Math.max(posts.length-1,0));
    slider.value=String(Math.max(at,0));
    position.textContent=at+1+" / "+posts.length;
    slider.disabled=play.disabled=posts.length<2;
    backward.disabled=at<=0;
    forward.disabled=at>=posts.length-1;
    const involves=e=>!selected || e.from===selected || e.to===selected;
    const deliveries=edges.filter(involves);
    const planned=cursor==null?plannedLinks(members).filter(involves):[];
    const total=deliveries.reduce((n,e)=>n+e.count,0);
    const includeSent=showSent || !planned.length;
    const includePlan=showPlan || !deliveries.length;
    sent.textContent="投递 "+total+" 次";
    plan.textContent="计划依赖 "+planned.length;
    sent.disabled=plan.disabled=!deliveries.length || !planned.length;
    plan.hidden=cursor!=null;
    pressed(sent,includeSent);
    pressed(plan,includePlan);
    const links=[...(includeSent?deliveries:[]),...(includePlan?planned:[])];
    const groups=handoffPages(people,selected,links);
    page=Math.max(0,Math.min(page,groups.length-1));
    pager.hidden=groups.length<2;
    pageNumber.textContent=(page+1)+"/"+groups.length;
    prevPage.disabled=!page;
    nextPage.disabled=page>=groups.length-1;
    const focused=document.activeElement?.dataset.person;
    const names=groups[page]||[];
    const detailed=cursor==null && members.some(m=>m.model||m.effort);
    stage.style.setProperty("--sw-min",minimumDiagramHeight(names.length,detailed)+"px");
    stage.dataset.tall=String(names.length>3 && detailed);
    if(!names.length) {
      diagram=undefined;
      canvas.replaceChildren(box("empty",glyph("graph"),"暂无协作记录"));
    } else {
      const svg=vector("svg",{"aria-hidden":true});
      const seq=cursor==null?deliveries[0]?.lastSeq:current?.seq;
      const buttons=new Map(names.map(name=>[name,station(name,current)]));
      diagram={names,detailed,buttons,svg,links:links.slice().reverse(),seq};
      canvas.replaceChildren(svg,...buttons.values());
      layoutDiagram(canvas.getBoundingClientRect());
      buttons.get(focused)?.focus({preventScroll:true});
    }
    const pairs=box("pairs");
    if(selected) {
      const m=member(selected);
      const full=el("strong","identity",label(selected)+" @"+selected);
      const clear=button("expand","显示全部",()=>focusPerson(selected),"clear");
      pairs.append(box("line",full,clear));
      if(cursor==null && profile(m))pairs.append(el("div","profile",profile(m)));
      if(cursor==null && m?.brief)pairs.append(el("div","brief",m.brief));
      pairs.append(button("expand","查看往来消息",()=>byMember(selected),"board"));
    }
    const recent=posts.find(p=>p.seq===deliveries[0]?.lastSeq);
    if(current && (!selected || current.name===selected || current.targets.includes(selected))) {
      pairs.append(caption(current,cursor!=null?"回放消息":current.targets.length?"最近交接":"最新动态"));
    }
    if(recent && recent!==current)pairs.append(caption(recent,cursor!=null?"此前交接":"最近交接"));
    const range = posts[0]?.seq > 1 && current ? " · #"+posts[0].seq+"–#"+current.seq : "";
    if(includeSent) {
      pairs.append(box("group",(deliveries.length?"投递记录 · "+total+" 次":"暂无投递记录")+range));
      for(const e of deliveries) {
        const route=label(e.from)+" → "+label(e.to);
        const b=button("pair","",()=>seekLink(e),null,route+" · "+e.count+" 次，定位最近一条 #"+e.lastSeq);
        b.append(el("span","",route),el("span","handle","#"+e.lastSeq),el("strong","",e.count+" 次"),glyph("next"));
        pairs.append(b);
      }
    }
    if(includePlan && planned.length){
      pairs.append(box("group","计划依赖 · "+planned.length+" 条"));
      for(const e of planned){
        const b=button("pair","",()=>focusPerson(e.to));
        const route=label(e.from)+" → "+label(e.to);
        b.title=route+" · 上游 → 下游";
        b.append(el("span","",route),el("strong","", "依赖"),glyph("next"));
        pairs.append(b);
      }
    }
    detail.replaceChildren(pairs);
  }

  function select(next) {
    if(!Object.hasOwn(pages,next))return;
    tab=next;
    if(tab!=="graph")pause();
    for(const [key,panel] of Object.entries(pages)){
      panel.hidden=tab!==key;
      pressed(selectors[key],key===tab);
    }
    render(true);
  }
  function render(reset=false) {
    size.textContent=String(members.length);
    syncUnread();
    if(tab==="board")drawBoard(reset);
    else if(tab==="members")drawMembers();
    else if(tab==="recap") {
      if(cursor!=null && index()===-1)cursor=posts[0]?.seq??null;
      drawRecap(pages.recap, posts, members, cursor, { label, el, button, box, glyph, stamp,
        follow:()=>{cursor=null;render();},
        jump:seq=>{cursor=seq;page=0;selected="";detail.scrollTop=0;pages.graph.scrollTop=0;select("graph");}
      });
    }
    else drawGraph();
  }
  function update(view) {
    const incoming=orderedPosts(view.messages);
    const nextPosts=JSON.stringify(incoming);
    const nextMembers=JSON.stringify(view.members);
    if(cachedMembers===nextMembers && cachedPosts===nextPosts)return;
    if(nextMembers!==cachedMembers)rows.clear();
    const oldMap=new Map(posts.map(p=>[p.seq,p]));
    const incomingSeq=new Set(incoming.map(p=>p.seq));
    for(const seq of rows.keys())if(!incomingSeq.has(seq))rows.delete(seq);
    for(const p of incoming)if(rows.has(p.seq) && JSON.stringify(oldMap.get(p.seq))!==JSON.stringify(p))rows.delete(p.seq);
    const caughtUp=lastRead===latest();
    if(!cachedPosts && document.body.classList.contains("native-mode"))lastRead=incoming.at(-1)?.seq||0;
    posts=incoming; members=view.members;
    cachedPosts=nextPosts; cachedMembers=nextMembers;
    if(tab==="board" && follow && !filtering() && caughtUp && log.clientHeight)lastRead=latest();
    const previous=who.value;
    const names = new Set([...members.map(m=>m.name),...posts.flatMap(p=>[p.name,...p.targets])]);
    who.replaceChildren(new Option("所有成员",""),...[...names].map(name=>new Option(label(name),name)));
    if(names.has(previous))who.value=previous;
    else direction.value="both";
    render();
  }
  // Never feed rounded client sizes back into a scrollable ancestor. At fractional
  // DPI that can alternately create and remove both scrollbars on every frame.
  const resize = new ResizeObserver(([entry])=>layoutDiagram(entry.contentRect));
  resize.observe(canvas,{box:"border-box"});
  select(tab);
  return { update, select, byMember, destroy(){pause();resize.disconnect();root.remove();} };
}
