import { $, btn, el, icon } from "./graph.js";
import { routingSchema, routingProblem, tiers, tierLabel, classify, modeLabel, effortDefaults, routeMembers } from "../routing.js";
const modes={
 balanced:"同一模型按任务难度分配思考强度。关键任务优先使用本轮标记的高能力模型。",
 economy:"优先把重复工作交给轻量模型，普通任务降低强度，关键决策保留高强度。",
 quality:"优先保证复核与复杂推理的质量，重复工作也保留中等强度。",
 inherit:"不额外指定模型或强度，交给现有执行环境处理。"
};
const levels={none:"无",minimal:"极低",low:"低",medium:"中",high:"高",xhigh:"极高"};
const box=(cls,...kids)=>{const b=el("div",undefined,cls);b.append(...kids);return b};
function pick(title,list,chosen=""){
 const s=el("select");s.setAttribute("aria-label",title);
 for(const [value,label] of Object.entries(list))s.append(new Option(label,value));
 s.value=chosen;return s;
}
const shortId=id=>id?.replace(/^gpt-/,"") || "会话模型";
const storage="cswarm.routing.studio.v1";
export function createRouting({notice,getRoster,getWriter}){
 const launcher=$("modelStrategy"), dlg=el("dialog",undefined,"route-dialog");
 dlg.id="routeDialog";dlg.setAttribute("aria-labelledby","routeTitle");
 document.body.append(dlg);
 let config={mode:"balanced"},native=false,archive=false,roster=[],models=[],problem="",nativeWriter;
 try{
   const saved=routingSchema.safeParse(JSON.parse(localStorage.getItem(storage)));
   if(saved.success)config=saved.data;
 }catch{}
 function badge(){
   launcher.replaceChildren(icon("tune"),el("span","模型策略"),el("b",modeLabel[config.mode]));
   launcher.title="模型与思考强度 · "+modeLabel[config.mode];launcher.setAttribute("aria-label",launcher.title);
 }
 badge();
 function update(packet,members,readonly){
   native=true;archive=readonly;roster=members;models=packet.models||[];problem=packet.issue||"";nativeWriter=packet.writer;
   launcher.hidden=archive;
   if(packet.routing && JSON.stringify(config)!==JSON.stringify(packet.routing)){config=packet.routing;badge()}
 }
 function open(){
   if(archive)return;
   const group=(native?roster:getRoster()).filter(m=>!native||m.name!=="root");
   let work=value();
   const heading=el("h2","模型与思考强度");heading.id="routeTitle";
   const close=btn("",()=>dlg.close(),"quiet icon-btn","x");close.setAttribute("aria-label","关闭设置");
   const tabs=box("rt-modes"),description=el("p",undefined,"rt-description"),body=box("rt-body");
   tabs.setAttribute("role","group");tabs.setAttribute("aria-label","分工策略");
   const table=box("rt-grid"),details=el("details"),summary=el("summary","单独指定成员");
   const custom=box("rt-custom");
   const persist=el("input");persist.type="checkbox";persist.id="persistPolicy";
   const label=el("label","将这三档保存为以后的默认策略");label.prepend(persist);
   const error=el("div",problem,"rt-error");error.setAttribute("role","alert");
   const title=el("p",native?"仅影响之后新派出的成员。当前对话和已启动线程保持不变。":"用于下次启动和新建团队。留空时使用独立配置的模型。","rt-note");
   const apply=btn(native?"应用到本队":"应用策略",save,"primary");
   function modelField(aria,value,placeholder){
     if(native&&models.length){
       const choices={"":placeholder};
       for(const m of models)choices[m.id]=m.id+(m.best?" · 高能力":m.fast?" · 轻量":"");
       if(value&&!Object.hasOwn(choices,value))choices[value]=value+" · 本轮不可用";
       return pick(aria,choices,value||"");
     }
     const i=el("input");i.placeholder=placeholder;i.value=value||"";i.maxLength=100;i.autocomplete="off";i.spellcheck=false;i.setAttribute("aria-label",aria);return i
   }
   function fields(what,slot,placeholder,level,changed){
     const model=modelField(what+"模型",slot.model,placeholder);
     const effort=pick(what+"思考强度",{"":level,...levels},slot.effort||"");
     const sync=()=>{
       const id=model.value.trim();
       if(id)slot.model=id;else delete slot.model;
       if(effort.value)slot.effort=effort.value;else delete slot.effort;
       const caps=models.find(m=>m.id===id)?.efforts??(models.length?models.flatMap(m=>m.efforts):null);
       for(const opt of effort.options)opt.disabled=!!(opt.value&&caps&&!caps.includes(opt.value));
       changed?.()
     };
     model.oninput=effort.onchange=sync;sync();
     return [model,effort];
   }
   const clean=o=>{for(const t of tiers)if(o[t]&&!Object.keys(o[t]).length)delete o[t];
      for(const [k,v] of Object.entries(o.overrides||{}))if(!Object.keys(v).length)delete o.overrides[k];
      if(!Object.keys(o.overrides||{}).length)delete o.overrides;return o};
   function render(){
     const mode=work.mode,flat=mode==="inherit";
     for(const [key,b] of Object.entries(tabButtons))b.setAttribute("aria-pressed",String(key===mode));
     description.textContent=mode==="economy"&&!native?"重复工作与常规执行使用低强度。可在下方为重复工作指定便宜的模型 ID。":
        mode==="balanced"&&!native?"关键任务高强度，常规执行中强度，重复工作低强度。":modes[mode];
     table.hidden=flat;details.hidden=flat||!group.length;
     table.replaceChildren(...["任务等级","模型","思考强度"].map(t=>el("small",t)));
     const defaults=effortDefaults[mode];
     if(!flat) for(const t of tiers){
       const name=tierLabel[t], role=el("b",name);role.dataset.tier=t;
       const auto=native && (t==="critical"||mode==="quality")?models.find(m=>m.best):
         native && mode==="economy"&&t==="routine"?models.find(m=>m.fast):null;
       table.append(role,...fields(name,work[t]??={},auto?"自动 · "+shortId(auto.id):"沿用模型","自动 · "+levels[defaults[t]]));
     }
     custom.replaceChildren();
     if(!flat)for(const m of group){
       const auto=classify(m,native?nativeWriter:getWriter()).tier;
       work.overrides??={};
       const item=work.overrides[m.name]??={};
       const rank=pick(m.label+"任务等级",{"":"自动 · "+tierLabel[auto],...tierLabel},item.tier||"");
       rank.onchange=()=>{if(rank.value)item.tier=rank.value;else delete item.tier};
       custom.append(box("rt-person",box("rt-name",el("b",m.label),el("small","@"+m.name)),rank,...fields(m.label,item,"按分档","按分档")));
     }
   }
   const tabButtons={};
   for(const [id,text] of Object.entries(modeLabel)){
     const tab=btn(text,()=>{if(work.mode===id)return;work={mode:id};error.textContent="";render()});
     tab.dataset.mode=id;tabButtons[id]=tab;tabs.append(tab)
   }
   details.append(summary,custom);
   const reset=btn("恢复均衡",()=>{work={mode:"balanced"};render()},"link");
   const note=el("p",native?"本队设置会在主控下次派工时读取。指定模型不可用时会提示调整。":"填写独立账户支持的模型 ID。请求的思考强度需在对应模型的支持范围内。","rt-note");
   body.append(title,tabs,description,table,details,note);
   if(native)body.append(label);
   async function save(){
     const result=routingSchema.safeParse(clean(structuredClone(work)));
     if(!result.success){error.textContent="请检查模型 ID、思考强度和成员代号。";return}
     const value=result.data;
     const issue=routingProblem(value,models,group,native?nativeWriter:getWriter());
     if(issue){error.textContent=issue;return}
     apply.disabled=true;
     try{
       if(native){
         const res=await fetch("routing",{method:"POST",headers:{"content-type":"application/json","X-CSwarm-Settings":"1"},
           body:JSON.stringify({scope:persist.checked?"default":"team",value})});
         if(!res.ok)throw Error();
       }else{
         try{const {overrides,...base}=value;localStorage.setItem(storage,JSON.stringify(base))}catch{}
       }
       config=value;badge();dlg.close();
       notice(native?(persist.checked?"已应用到本队，分档已保存为默认。":"已保存，主控下次派工时读取。"):"已应用，下次启动时使用。")
     }catch{error.textContent="设置未能保存。请确认本机工作台仍已连接。"}
     finally{apply.disabled=false}
   }
   dlg.replaceChildren(box("rt-heading",heading,close),body,box("rt-sticky",error,box("rt-footer",reset,btn("取消",()=>dlg.close()),apply)));
   render();dlg.showModal();
 }
 launcher.onclick=open;
 const value=()=>{
   const copy=structuredClone(config);
   if(!native&&!getRoster().length)delete copy.overrides;
   return copy;
 };
 function resetMembers(name){
   if(native)return;
   if(name&&config.overrides)delete config.overrides[name];
   else delete config.overrides;
 }
 function explain(members,writer){
   if(config.mode==="inherit")return "按原执行环境分工";
   return modeLabel[config.mode]+" · "+routeMembers(members,value(),writer).map(m=>m.label+" "+(m.model?m.model+" / ":"")+(levels[m.effort]||"默认")).join("、");
 }
 return {value,update,explain,open,resetMembers}
}
