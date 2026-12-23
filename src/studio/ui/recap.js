import { receipts } from "../receipts.js";

const names = {accepted:"已通过", pending:"未见结论", revise:"需修订", stale:"上游有变", incomplete:"引用不全"};
function duration(ms) {
  if (ms == null) return "—";
  if (ms < 1000) return ms+"ms";
  const secs=Math.floor(ms/1000);
  if(secs<60)return secs+" 秒";
  if(secs<3600)return Math.floor(secs/60)+" 分 "+secs%60+" 秒";
  return Math.floor(secs/3600)+" 时 "+Math.floor(secs%3600/60)+" 分";
}
function save(summary) {
  const link=document.createElement("a");
  link.download="cswarm-metrics.json";
  link.href=URL.createObjectURL(new Blob([JSON.stringify(summary,null,2)],{type:"application/json"}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}

export function drawRecap(panel, posts, members, cursor, { label, el, button, box, glyph, stamp, follow, jump }) {
  const visible = cursor==null ? posts : posts.filter(p=>p.seq<=cursor);
  if(!visible.length) {
    panel.replaceChildren(box("empty",glyph("recap"),"收到第一条记录后可查看复盘"));
    return;
  }
  const {rows, summary:s}=receipts(visible,members);
  const head=box("recap-head",el("strong","",cursor==null?"交付复盘":"回放至 #"+cursor));
  if(cursor!=null)head.append(button("expand","回到最新",follow));
  const download=button("metrics","导出统计",()=>save(s),"follow");
  download.title="保存序号、状态、计数与时间间隔，不含消息正文和成员名称";
  head.append(download);
  const metric=(text,value)=>box("metric",el("span","",text),el("strong","",value));
  const metrics=box("metrics-grid",metric("记录跨度",duration(s.spanMs)),
    metric("定向投递",s.deliveries+" 次"),metric("通过 / 当前",s.accepted+" / "+rows.length));
  const content=box("recap-body",head,metrics);
  const bars=box("spark");
  const buckets=Array.from({length:Math.min(32,visible.length)},()=>[]);
  visible.forEach((p,i)=>buckets[Math.floor(i*buckets.length/visible.length)].push(p));
  for(const bucket of buckets) {
    const p=bucket.findLast(m=>m.kind==="blocker" || m.verdict==="revise") ??
      bucket.findLast(m=>m.kind==="review" || m.kind==="done") ?? bucket.at(-1);
    const bar=button("tick","",()=>jump(p.seq),null,"回放 #"+p.seq+" · "+label(p.name)+" "+stamp(p.at));
    bar.dataset.kind=p.verdict==="revise"?"blocker":p.kind;
    bars.append(bar);
  }
  const start=visible[0], end=visible.at(-1);
  const serial=p=>"#"+p.seq+"  "+stamp(p.at);
  const times=box("axis",el("span","",serial(start)),el("span","",s.events+" 条记录"),el("span","",serial(end)));
  content.append(bars,times,box("recap-head",el("strong","","每位成员的最新交付"),
    el("span","recap-meta",s.revisions+" 版 · 退回 "+s.returns+" 次")));
  const ref=(p,hint)=>button("ref","#"+p.seq+" "+hint,()=>jump(p.seq),"play","回放 #"+p.seq+" "+hint);
  const priority={revise:0,stale:1,incomplete:2,pending:3,accepted:4};
  for (const [i,row] of [...rows.entries()].sort((a,b)=>priority[a[1].state]-priority[b[1].state])) {
    const {delivery:d,state,review,cause}=row;
    const title=box("line",el("strong","name",label(d.name)),el("span","result",names[state]));
    const body=el("div","recap-copy",d.text);
    const links=box("refs",ref(d,"交付"));
    if(review)links.append(ref(review,"复核 · "+duration(s.current[i].reviewDelayMs)));
    if(cause)links.append(ref(cause,"检查上游"));
    const card=box("receipt",title,body,links);
    card.dataset.state=state;
    content.append(card);
  }
  if(!rows.length)content.append(el("p","recap-meta","暂无交付记录。只有明确标为交付的事件才计入。"));
  if(s.ignored)content.append(el("p","recap-meta",s.ignored+" 条交付或复核标注无效，已跳过。"));
  content.append(el("p","recap-meta","点击色条或序号回放。色条按消息顺序排列，时间取自可见记录，不代表模型工时。按本队固定名册和显式引用核对，每版至少一条通过且无退回才算通过。"));
  const y=panel.scrollTop;
  panel.replaceChildren(content);
  panel.scrollTop=y;
}
