import { $, el, btn, icon, layout } from "./graph.js";
import { createPane } from "./pane.js";
import { planGoal } from "../planner.js";

const statusText = {
  starting:"正在组队", working:"协作中", blocked:"遇到阻塞", attention:"需要跟进",
  ready:"已交付", limit:"回合用完", closed:"已结束"
};
const loginText = { checking:"检查登录",needed:"登录 Codex",pending:"等待登录",ready:"Codex 已登录",unknown:"检查账户" };
const topics = [
  ["code","审查项目","检查这个项目最需要修复的三处问题。分头核对实现、测试和使用体验，给出文件位置和修复顺序。"],
  ["video","策划短片","为这个项目制作 60 秒演示视频的脚本、逐镜分镜、旁白与剪辑时间线，最后核对总时长。"],
  ["study","拆解作业","帮我读懂这次课程作业的要求，拆分知识点、解题步骤和自测样例，检查遗漏。"],
  ["research","复核实验","分析现有实验结果，复核基线、统计分母和失败案例，独立判断哪些结论有数据支持。"]
];
const commands = [
  ["/cswarm", "描述一个新任务"], ["/inspect","本地项目体检 · 不用模型"],
  ["/status","查询团队进度 · 不用模型"], ["/board","切换看板"], ["/help","查看使用说明"]
];
const has = (id, visible) => { $(id).hidden = !visible; };
const p = text => el("p",text,"muted");
const grow = () => el("span",undefined,"grow");
const names = name=>({user:"你",coordinator:"主控",monitor:"进度监控"})[name] || name;
const clock = at=>new Date(at).toLocaleTimeString("zh-CN",{hour12:false});
const available = m=>["working","waiting"].includes(m.state);
const strip = text => text.trim().replace(/^[$/]cswarm(?:\s+|$)/i,"").trim();
const projectName = path => path.split(/[\\/]/).pop() || path;
function mark() {
  const ns="http://www.w3.org/2000/svg";
  const svg=document.createElementNS(ns,"svg");
  svg.setAttribute("viewBox","0 0 320 120");
  function draw(tag,attrs) {
    const node=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
    svg.append(node);return node;
  }
  const purple="var(--accent)",mint="var(--mint)",edge="var(--accent-border)";
  for(const [x,y,r,ink] of [[29,61,5,purple],[80,22,8,purple],[99,101,6,mint],[217,16,6,mint],[242,93,9,purple],[296,47,4,mint]]) {
    const d="M160 58C"+(x>160?213:107)+" 58 "+((x+160)/2)+" "+y+" "+x+" "+y;
    draw("path",{d,stroke:edge,fill:"none","stroke-width":1.4});
    draw("path",{d,stroke:ink,fill:"none","stroke-width":2,"stroke-linecap":"round","stroke-dasharray":"2 42",class:"flow"});
    draw("circle",{cx:x,cy:y,r:r+5,fill:ink,opacity:.08});
    draw("circle",{cx:x,cy:y,r,stroke:ink,"stroke-width":2,fill:"var(--surface)"});
    draw("circle",{cx:x,cy:y,r:r/2,fill:ink});
  }
  draw("circle",{cx:160,cy:58,r:42,fill:"var(--accent-soft)"});
  draw("circle",{cx:160,cy:58,r:35,fill:"var(--surface)",stroke:edge});
  draw("path",{d:"M160 35 180 46v24l-20 11-20-11V46ZM140 46l20 12 20-12m-20 12v23",fill:"none",stroke:purple,"stroke-width":4,"stroke-linejoin":"round"});
  draw("circle",{cx:160,cy:58,r:6,fill:purple});
  draw("circle",{cx:180,cy:46,r:5,fill:mint});
  $("orbit").append(svg);
}

export function createChat({ getHost,api,act,dialog,notice,copyText,download,transfer,routing }) {
  const chat=$("talk"), input=$("chatText");
  let current, pane, entries=[], activeId="", signature="", pending=false, menuIndex=0;
  let menus=[], previousList="", request=0, reading=false, wantedLogin=false;
  const drafts=new Map(), small=()=>matchMedia("(max-width:800px)").matches;
  const storeCurrent=id=>{ try {sessionStorage.setItem("swarm.current",id);}catch{} };
  let restore;
  try {restore=sessionStorage.getItem("swarm.current");} catch{}
  const cancel=()=>btn("取消",()=>$("modal").close());
  const message=e=>notice(e?.message || "没有收到本机服务的回复。");
  const toggleRail=()=>chat.classList.toggle("rail-open");
  const mini=btn("会话",toggleRail,"railMini quiet","general");
  chat.prepend(mini);
  $("railToggle").onclick=toggleRail;
  $("threadBody").addEventListener("pointerdown",()=>chat.classList.remove("rail-open"));
  $("collaboration").addEventListener("pointerdown",()=>chat.classList.remove("rail-open"));
  function showPlan(selected) {
    has("talk",!selected);has("plannerMode",selected);
    document.body.classList.toggle("talk-mode",!selected);
    $("toPlan").classList.toggle("picked",selected);
    $("toTalk").classList.toggle("picked",!selected);
    $("toTalk").setAttribute("aria-pressed",!selected);
    $("toPlan").setAttribute("aria-pressed",selected);
    if(selected)requestAnimationFrame(layout);
    else requestAnimationFrame(()=>{input.focus();resize();});
    const cwd=(!selected && current?.cwd) || getHost()?.cwd;
    if(cwd){$("directory").textContent=projectName(cwd);$("project").title=cwd;}
  }
  $("toTalk").onclick=()=>showPlan(false);
  $("toPlan").onclick=()=>showPlan(true);

  function account(){
    const state=getHost();
    if(!state)return help();
    const status=state.login;
    const details=[
      p("独立配置目录  "+state.profile),
      p(status==="ready"?"Codex 登录检查已通过。实际模型和额度取决于当前账户。":
        status==="pending"?"请在 Codex 打开的登录页面完成登录，完成后本页会更新。":
        "网页登录仅用于此独立配置。请在 Codex 打开的官方页面操作，无需把密码或令牌填入工作台。"),
      p("也可双击 CSwarm-Login.cmd，完成后点「重新检查」。")
    ];
    const buttons=[btn("重新检查",()=>{ $("modal").close();void act("check-login"); })];
    if(!["pending","ready","checking"].includes(status))buttons.push(btn("打开 Codex 登录",async()=>{
      $("modal").close();wantedLogin=true;
      await act("login",{confirm:true});
    },"primary"));
    dialog(loginText[status]||"独立账户",details,buttons);
  }
  $("account").onclick=account;
  function help(){
    dialog("CSwarm 对话",[
      p("在项目目录双击 CSwarm.cmd。左上角切换项目，直接输入目标或使用 /cswarm。回车发送，Shift + Enter 换行。"),
      p("对话模式只读。@名字 会把请求交给指定成员，@all 会通知已入组成员。未点名时由协作主控接手。所有消息对本队公开。"),
      p("同一服务内可保留三支在线团队。Alt + N 新会话，Alt + S 切换侧栏。收齐交付后可以单独授权「按此修改项目」，也可转到「手动编排」设置成员和依赖。"),
      p("看板中的关联图仅统计实际投递。关闭服务前导出需要的内容。已结束的队伍不再消耗新回合。"),
      p("没有登录也能运行 /inspect，或复制分工到当前 Codex。")
    ],[btn("知道了",()=>$("modal").close(),"primary")]);
  }
  $("talkHelp").onclick=help;
  function transferGoal(copy=false) {
    const goal=strip(input.value);
    if(!goal)return notice("先写一条想完成的任务。");
    if(!copy)showPlan(true);
    transfer(goal,copy);
  }
  function offlineOptions() {
    const state=getHost();
    const ready=!!state;
    const buttons=[btn("复制协作指令",()=>{ $("modal").close();transferGoal(true); })];
    if(ready)buttons.push(btn("登录 Codex",account,"primary"));
    else buttons.push(btn("打开手动编排",()=>{ $("modal").close();transferGoal(); },"primary"));
    dialog(ready?"先登录独立 Codex":"当前为离线页面",[
      p(ready?"本机服务已连接，独立配置还没完成登录。登录后可直接在这里派工，当前目标会保留。":
        "在项目文件夹双击 CSwarm.cmd，即可进入有实时看板的本机工作台。也可以把目标项目文件夹拖到启动器上。"),
      p("已有 Codex 对话时，可复制整队分工到项目会话中执行。外部会话的进度不会同步到这个页面。")
    ],buttons);
  }

  function threadList(rows) {
    entries=rows;
    const key=JSON.stringify([rows,activeId]);
    if(previousList===key)return;
    previousList=key;
    const list=$("threadList");
    if(!rows.length){
      list.replaceChildren(el("p","发起的任务会留在这里，可以切换项目继续跟进。"));return;
    }
    list.replaceChildren(...rows.map(r=>{
      const b=btn("",()=>open(r.id), r.id===activeId?"active":"");
      b.title=r.cwd+" · "+r.goal;
      const meta=el("small"),dot=el("b");
      dot.dataset.s=r.status;
      meta.append(dot,el("span",projectName(r.cwd)+" · "+statusText[r.status]));
      b.append(el("span",r.goal),meta);
      return b;
    }));
  }
  function sync(host){
    if(!host)return;
    const title=loginText[host.login]||"独立账户";
    $("account").querySelector("span").textContent=title;
    $("account").classList.toggle("connected",host.login==="ready");
    if(wantedLogin && host.login==="ready"){wantedLogin=false;notice("已登录，可以发送当前任务。");}
    if(current && !chat.hidden) {
      $("directory").textContent=projectName(current.cwd);
      $("project").title=current.cwd;
    }
    if(!pending)threadList(host.rooms || []);
    if(current && !pending && !entries.some(r=>r.id===activeId))fresh();
    if(restore){
      const id=restore;restore=null;
      if(entries.some(r=>r.id===id)) void open(id);
    }
    if(!current)composerNote();
  }
  function openPane(open) {
    chat.classList.toggle("condensed",!open);
    $("paneToggle").setAttribute("aria-pressed",String(open));
    $("paneToggle").querySelector("span").textContent=open?"隐藏看板":"打开看板";
    $("paneToggle").title=(open?"隐藏看板":"打开看板")+" (Alt+S)";
  }
  $("paneToggle").onclick=()=>openPane(chat.classList.contains("condensed"));
  function change(id) {
    if(activeId===id)return;
    drafts.set(activeId,input.value);
    activeId=id;storeCurrent(id);signature="";
    current=undefined;pane?.destroy();pane=undefined;
    input.value=drafts.get(id)||"";
    $("transcript").replaceChildren();
    openPane(id==="native" || !small());
    chat.classList.remove("rail-open");
    chat.classList.toggle("conversation",!!id);
    for(const x of ["welcome","suggestions","strategy","budget","commandTag"])has(x,!id);
    for(const x of ["roomBar","transcript","collaboration","roomHint","mention"])has(x,!!id);
    input.maxLength=id?2000:4008;
    input.rows=id?2:3;
    input.placeholder=id?"追问主控，或 @成员 继续…":"想做什么？输入任务，或用 / 查看命令";
    threadList(entries);
    resize();
    menus=[];has("completion",false);
    if(id)pane=createPane($("collaboration"),{mention:document.body.classList.contains("native-mode")?undefined:mention});
  }
  function fresh(){
    if(pending)return;
    request++;restore=null;
    change("");
    chat.classList.remove("rail-open");
    if(getHost()) {
      $("directory").textContent=projectName(getHost().cwd);
      $("project").title=getHost().cwd;
    }
    has("composer",true);input.disabled=false;
    composerNote();resize();input.focus();
  }
  $("newRoom").onclick=$("nextRoom").onclick=fresh;
  async function open(id){
    if(pending)return;
    const generation=++request;
    chat.classList.remove("rail-open");
    try{
      const result=await api("room-view",{id});
      if(generation===request)render(result);
    }catch(e){message(e);}
  }
  async function refresh(){
    if(reading || pending || !current || chat.hidden || current.strategy==="native" || current.status==="closed")return;
    const generation=request;
    reading=true;
    try{
      const result=await api("room-view",{id:activeId});
      if(request===generation && !pending)render(result);
    }catch(e){
      if(getHost()&&!entries.some(r=>r.id===activeId))fresh();
      else if(!document.hidden)$("roomHint").textContent="连接中断，正在重连…";
    }finally{reading=false;}
  }
  setInterval(refresh,1100);
  async function perform(action,details={}) {
    if(pending)return;
    pending=true;request++;resize();
    try{
      const response=await api("room-"+action,{id:activeId,...details});
    if((action==="start" && details.strategy!=="inspect") || action==="post"){input.value="";drafts.delete(activeId);}
      if(response.room)render(response);
      else {threadList(response.rooms);pending=false;fresh();}
      input.focus();
    }catch(e){message(e);}
    finally{pending=false;resize();}
  }
  function mention(name) {
    if(!current?.canPost)return;
    if(small())openPane(false);
    input.value="@"+name+" "+input.value.replace(/^@[\w-]+\s*/,"");
    input.focus();resize();hideMenu();
  }
  $("mention").onclick=()=>{input.value+=" @";input.focus();input.setSelectionRange(input.value.length,input.value.length);suggest();};
  function inspect(){
    if(!getHost())return help();
    if(pending)return;
    void perform("start",{strategy:"inspect",text:"本地项目体检",maxTurns:8});
  }
  $("quickCheck").onclick=inspect;
  function start(text){
    if(!text || text.length>4000)return notice("请填写 1 到 4000 字的目标。");
    const host=getHost();
    if(!host||["needed","checking","pending"].includes(host.login))return offlineOptions();
    const strategy=$("strategy").value;
    const maxTurns=Number($("budget").value);
    const location=host.cwd;
    const team=planGoal(text);
    const detail=strategy==="smart"
      ?"主控先读取相关资料，再根据项目安排 3–7 人分工。确认后自动派工和复核。"
      :"按本地规则分工，"+team.members.map(m=>m.label).join("、")+"。";
    dialog("启动只读 CSwarm",[
      p(location),p(text),p(detail),
      p(strategy==="smart"?routing.explain([{name:"planner",label:"主控",brief:"制定计划",review:true}]):routing.explain(team.members)),
      p("授权本次会话最多 "+maxTurns+" 个模型回合，包含主控拆解、成员交接和后续追问。回合数不等于请求数或费用上限。"),
      p("成员可读取本机资料，使用的内容会发往模型服务。请确认项目可信且允许共享。")
    ],[cancel(),btn("确认并启动",()=>{
      $("modal").close();
      void perform("start",{strategy,text,maxTurns,cwd:location,confirm:true,routing:routing.value()});
    },"primary")]);
  }
  $("exportRoom").onclick=()=>{
    if(!current)return;
    download("cswarm-"+current.id.slice(0,8)+".json",JSON.stringify(current,null,2),"application/json");
    notice("已导出本次会话可见记录。明文文件请妥善保管。");
  };
  $("endRoom").onclick=()=>{
    if(!current)return;
    const remove=current.status==="closed",id=current.id;
    dialog(remove?"移除这次记录？":"结束本次会话？",[
      p(remove?"将从本机服务内存移除这条会话。已导出的文件不会受影响。":"成员停止接单，原线程不能再唤醒。本机服务关闭前可以查看和导出当前记录。")
    ],[cancel(),btn(remove?"移除记录":"结束会话",()=>{
      $("modal").close();
      if(id===activeId)void perform(remove?"drop":"close",{confirm:true});
    },"danger")]);
  };

  function composerNote() {
    const note=$("composerNote");
    if(current){
      note.textContent=current.strategy==="native"?(document.getElementById("cswarm-archive")?"本地会话回放 · 在关系图里逐条查看交接":"由主控同步进度 · 在旁边的 Codex 对话中继续指挥"):
        current.status==="closed"?"已结束 · 本机服务关闭前可以导出记录":
        current.strategy==="inspect"?"仅查看文件名和大小，未读取正文或调用模型。":
        current.canPost?"按 Enter 发送 · 公开消息 · Shift + Enter 换行":"";
      return;
    }
    note.replaceChildren();
    const h=getHost();
    note.append(h?"默认只读 · 可单独确认写入 · 模型调用消耗额度":"离线组队 · 双击 CSwarm.cmd 可直接派工");
    const goal=strip(input.value);
    if(goal)note.append(" · ",btn("复制到已有 Codex",()=>transferGoal(true),"link"),btn("手动调整分工",()=>transferGoal(false),"link"));
  }
  function applyPost(post){
    const {id,cwd}=current;
    const scope=el("textarea");
    scope.id="writeScope";scope.maxLength=2000;
    scope.placeholder="例如，只把选中的分镜整理到 shots.csv，保留现有文件。";
    scope.setAttribute("aria-label","本次允许执行的修改");
    const source=el("details");
    source.append(el("summary","查看选中的交付 #"+post.seq+" · @"+post.name),el("pre",post.text));
    dialog("按这份交付修改项目",[
      p(cwd),source,scope,
      p("将单独启动一位有项目写权限的执行者，额外使用 1 个模型回合。范围说明用于指导执行，沙箱允许修改整个项目。请先备份重要文件。"),
      p("执行后对比文件名、大小和修改时间。变化也可能来自其他程序，仍需核验内容。")
    ],[cancel(),btn("授权本次写入",()=>{
      const text=scope.value.trim();
      if(!text)return notice("请先说明允许修改的文件和内容。");
      if(id!==activeId)return notice("当前会话已切换，请重新选择。");
      $("modal").close();
      void perform("apply",{id,cwd,seq:post.seq,text,confirm:true,allowWriter:"delivery-owner"});
    },"primary")]);
    scope.focus();
  }
  function render(data) {
    if(data.room.id!==activeId)change(data.room.id);
    current=data.room;
    threadList(data.rooms);
    const r=current,active=r.members.filter(m=>m.state==="working").length;
    const key=JSON.stringify([r.id,r.status,r.turns,r.members.map(m=>[m.name,m.state,m.error]),r.messages.at(-1)?.seq,r.quiet,r.issue,r.canPost,r.actions]);
    if(key===signature)return;
    signature=key;
    $("roomTitle").textContent=r.goal;
    $("roomTitle").title=r.goal;
    $("directory").textContent=projectName(r.cwd);
    $("project").title=r.cwd;
    $("endRoom").textContent=r.status==="closed"?"移除记录":"结束会话";
    $("collaboration").classList.toggle("is-preview",!r.canPost);
    pane.update(r);
    const stamp=el("b",undefined,"indicator");stamp.dataset.s=r.status;
    const hint=$("roomHint");
    hint.replaceChildren(stamp,el("span",r.actions.at(-1)?.state==="running"?"正在执行修改":statusText[r.status]));
    if(r.members.length)hint.append(el("span", active+" / "+r.members.length+" 执行中"));
    hint.append(grow(),el("span",r.strategy==="native"?"更新于 "+clock(r.stamp):r.strategy==="inspect"?"本地工具":r.turns+" / "+r.maxTurns+" 回合","turns"));
    const needs=r.members.filter(m=>r.messages.findLast(post=>post.name===m.name &&
      ["question","done","blocker"].includes(post.kind))?.kind!=="done");
    const reminder=r.status==="attention" && needs.length ? "还在等 "+needs.map(m=>m.label).join("、")+" 交付。可点名跟进。" : "";
    const problem=r.issue || r.members.find(m=>m.error)?.error || reminder || (r.quiet?"看板已有 90 秒没有新消息，可以点名询问当前进度。":"");
    if(problem)hint.append(el("div",problem,"hint-text"));
    has("composer",r.canPost);
    if(r.strategy!=="native" && !r.canPost && !["starting","working"].includes(r.status))hint.append(btn("新会话",fresh,"link","plus"));
    input.disabled=!r.canPost;
    composerNote();resize();
    const list=$("transcript");
    const wasBottom=list.scrollHeight-list.clientHeight-list.scrollTop<65;
    const body=el("div");
    body.append(el("div",r.goal,"question"));
    const summary=el("div",undefined,"utterance");
    const head=el("div",undefined,"byline");
    const pic=el("span",undefined,"senderIcon");pic.append(icon("graph"));
    head.append(pic,el("b","CSwarm 主控"),el("small",clock(r.since)));
    const blurb=r.strategy==="native"?r.context:
      r.strategy==="inspect"?"两个本地线程独立检查清单和资源占用，再交叉核对。":
      r.members.length?"已安排 "+r.members.length+" 位成员。点成员查看任务和对话。":
      (r.issue || (r.status==="closed"?"已停止组队。":"正在读取项目并安排分工…"));
    summary.append(head,el("div",blurb,"briefLine"));
    const badges=el("div",undefined,"joiners");
    for(const m of r.members) {
      const jump=btn(m.label,()=>{openPane(true);pane.byMember(m.name);});
      jump.title=m.brief;
      jump.append(el("small","@"+m.name));
      badges.append(jump);
    }
    summary.append(badges);body.append(summary);
    const label=n=>r.members.find(m=>m.name===n)?.label || names(n);
    for(const post of r.messages) {
      if(post.name==="user"){body.append(el("div",post.text,"question"));continue;}
      if(!["question","done","blocker","review","decision"].includes(post.kind) && !(r.strategy==="native" && post.kind==="update"))continue;
      const warn=post.kind==="blocker";
      const line=el("div",undefined,"utterance"+(warn?" warn":""));
      const by=el("div",undefined,"byline");
      const avatar=el("span",undefined,"senderIcon"+(post.kind==="done"?" ok":""));
      avatar.append(icon(r.members.find(m=>m.name===post.name)?.review?"review":"team"));
      by.append(avatar,el("b",label(post.name)),el("small","#"+post.seq+" · "+clock(post.at)));
      if(warn)by.append(el("span","需要处理"));
      const text=el("div",post.text,"bodyText");
      const tools=el("div",undefined,"row msgTools");
      if(r.canPost && r.members.some(m=>m.name===post.name && available(m)))
        tools.append(btn("追问",()=>mention(post.name),"quiet","send"));
      tools.append(btn("复制",()=>copyText(post.text,"已复制回复。"),"quiet","copy"),
        btn("下载",()=>download(post.name+"-"+post.seq+".txt",post.text),"quiet","save"));
      if(!["inspect","native"].includes(r.strategy) && ["ready","limit"].includes(r.status) && post.kind==="done" &&
         r.messages.findLast(m=>m.name===post.name && m.kind==="done")===post)
        tools.append(btn("按此修改项目",()=>applyPost(post),"quiet","edit"));
      line.append(by,text,tools);
      body.append(line);
    }
    for(const action of r.actions){
      const block=el("div",undefined,"utterance");
      block.append(el("div",action.scope,"question"));
      const title=action.state==="running"?"正在执行":action.state==="failed"?"执行受阻":"已收到执行回复";
      block.append(el("b",title+" · 交付 #"+action.seq),el("div",action.report,"bodyText"));
      if(action.state!=="running"){
        block.append(el("div",action.observed.length?"观察到的文件变化\n"+action.observed.join("\n"):"未观察到文件变化，不能确认已写入。","bodyText caution"));
        if(!action.complete)block.append(p("文件检查范围有限，列表可能不完整。"));
        if(action.warning)block.append(p(action.warning));
      }
      body.append(block);
    }
    list.replaceChildren(body);
    if(wasBottom)list.scrollTop=list.scrollHeight;
  }

  function send() {
    const raw=input.value.trim();
    if(!raw||pending)return;
    hideMenu();
    if(raw==="/status"){
      notice(!current?"还没有开始会话。":statusText[current.status]+" · "+
        current.members.filter(m=>m.state==="working").length+" 人工作中 · "+
        current.members.filter(m=>m.state==="waiting").length+" 人待命 · "+current.turns+" 回合已用");
      input.value="";resize();return;
    }
    if(raw==="/board"){if(current)openPane(true);else notice("启动会话后即可打开实时看板。");input.value="";resize();return;}
    if(raw==="/help"){input.value="";resize();help();return;}
    if(raw==="/inspect"){input.value="";resize();inspect();return;}
    if(/^[$/]cswarm(?:\s|$)/i.test(raw) && current){fresh();input.value=raw;resize();}
    if(current) {
      if(!current.canPost)return notice("请等待会话就绪，或新建任务。");
      void perform("post",{text:raw});return;
    }
    start(strip(raw));
  }

  function resize(){
    input.style.height="auto";
    input.style.height=Math.min(168,Math.max(current?52:80,input.scrollHeight))+"px";
    $("submitChat").disabled=pending || !input.value.trim() || input.disabled;
    if(!current)composerNote();
  }
  function hideMenu(){menus=[];has("completion",false);}
  function select(item) {
    if(!item)return;
    const [key]=item;
    input.value=key[0]==="@"?input.value.replace(/@[a-z0-9_-]*$/i,key+" "):key+" ";
    hideMenu();resize();input.focus();
    if(key[0]==="/" && key!=="/cswarm")send();
  }
  function drawMenu(){
    $("completion").replaceChildren(...menus.map((m,i)=>{
      const b=btn(m[0],()=>select(m),i===menuIndex?"selected":"");
      b.append(el("small",m[1]));return b;
    }));
    has("completion",menus.length>0);
    $("completion").children[menuIndex]?.scrollIntoView({block:"nearest"});
  }
  function suggest(){
    const text=input.value;
    hideMenu();menuIndex=0;
    const suffix=text.match(/(?:^|[\s，。])@([\w-]*)$/);
    if(current?.canPost && suffix)menus=[
      ...current.members.filter(available).map(m=>["@"+m.name,m.label]),["@all","通知所有已入组成员"]
    ].filter(m=>m[0].startsWith("@"+suffix[1].toLowerCase()));
    if(/^\/[a-z]*$/i.test(text))menus=commands.filter(m=>m[0].startsWith(text.toLowerCase()));
    if(menus.length)drawMenu();
  }
  input.oninput=()=>{resize();suggest();};
  input.onkeydown=e=>{
    if(e.isComposing || e.keyCode===229)return;
    if(menus.length){
      if(e.key==="Escape"){e.preventDefault();hideMenu();return;}
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        e.preventDefault();menuIndex=(menuIndex+(e.key==="ArrowDown"?1:-1)+menus.length)%menus.length;drawMenu();return;
      }
      if(e.key==="Tab" || (e.key==="Enter"&&!e.shiftKey)){e.preventDefault();select(menus[menuIndex]);return;}
    }
    if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();}
  };
  $("submitChat").onclick=send;
  document.addEventListener("keydown",e=>{
    if(chat.hidden || $("modal").open || e.isComposing)return;
    if(e.altKey && e.code==="KeyS" && current){e.preventDefault();$("paneToggle").click();}
    if(e.altKey && e.code==="KeyN" && current?.strategy!=="native"){e.preventDefault();fresh();}
    if(e.key==="Escape")chat.classList.remove("rail-open");
  });
  document.addEventListener("pointerdown",e=>{if(!$("composer").contains(e.target))hideMenu();});
  function useExample(text){input.value=text;input.focus();resize();}
  for(const [type,label,text] of topics){
    const b=btn(label,()=>useExample(text),"",type);b.title=text;$("suggestions").append(b);
  }
  const check=btn("体检当前项目",inspect,"","scan");
  check.title="检查文件名、类型与大小，不调用模型";$("suggestions").append(check);
  mark();showPlan(false);resize();
  return {sync,account,renderNative:render,viewing:()=>!chat.hidden && !!current,toNewProject:()=>{if(!chat.hidden&&current)fresh();}};
}
