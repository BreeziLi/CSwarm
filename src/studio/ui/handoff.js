// Reserve a separate port for the return trip and a third for a planned link.
// Peer traffic runs through the horizontal gap or around the outside of the hub.
function route(a, b, hub, lane) {
  const dx = Math.sign(b.x-a.x), dy = Math.sign(b.y-a.y);
  if (!dy) {
    const x = a.x+dx*(a.w/2+2), end = b.x-dx*(b.w/2+3);
    const y = a.y+lane;
    return `M${x} ${y}H${end}`;
  }
  if (a === hub || b === hub) {
    const peer = a === hub ? b : a;
    const port = hub.x + peer.side * hub.w * .28 + lane;
    const x = a === hub ? port : a.x + lane;
    const end = b === hub ? port : b.x + lane;
    const y = a.y + dy*(a.h/2+2), dest = b.y - dy*(b.h/2+3);
    // Parallel curves separated only along X converge on wide, nearly horizontal
    // stretches. Move their control points in Y as well, normal to that slope.
    const slope = Math.sign(peer.y-hub.y)*peer.side;
    const cy = (dest+y)/2 - slope*lane*.88;
    return `M${x} ${y}C${x} ${cy} ${end} ${cy} ${end} ${dest}`;
  }
  // Find an outside lane even if one of the rows has a single, centred card.
  const side = a.side || b.side;
  const outer = a.side ? a : b;
  const rail = outer.x+side*(outer.w/2+11)+lane*.38;
  const start = a.x+side*(a.w/2+2), end = b.x+side*(b.w/2+3);
  const y = a.y + lane, dest = b.y + lane;
  if (a.side && b.side && a.side !== b.side) {
    const bend = b.y - dy*(b.h/2+13) + lane*.38;
    const port = b.x + b.side*b.w*.29 + lane;
    return `M${start} ${y}Q${rail} ${y} ${rail} ${y+dy*12}V${bend-dy*12}Q${rail} ${bend} ${rail-side*12} ${bend}H${port+side*8}Q${port} ${bend} ${port} ${b.y-dy*(b.h/2+3)}`;
  }
  return `M${start} ${y}Q${rail} ${y} ${rail} ${y+dy*12}V${dest-dy*12}Q${rail} ${dest} ${end} ${dest}`;
}

export function wires(svg, at, links, activeSeq, {vector, label, seekLink, animate}) {
  const hub = at.values().next().value;
  const counts = [];
  for (const edge of links) {
    const a = at.get(edge.from), b = at.get(edge.to);
    if (!a || !b) continue;
    const parallel = links.filter(e => (e.from === edge.from && e.to === edge.to) ||
      (e.from === edge.to && e.to === edge.from));
    const gap = (a === hub || b === hub) && parallel.length===2 ? 26 : 18;
    const lane = (parallel.indexOf(edge) - (parallel.length-1)/2) * gap;
    const active = edge.count && edge.lastSeq === activeSeq;
    const cls = !edge.count ? "plan" : active ? "active" : "past";
    const title = vector("title",{});
    title.textContent = label(edge.from)+" → "+label(edge.to)+" · "+
      (edge.count ? edge.count+" 次，最近 #"+edge.lastSeq : "计划依赖");
    const group = vector("g",{class:"sw-wire sw-"+cls});
    const d = route(a,b,hub,lane);
    const line = vector("path",{d, fill:"none", stroke:"currentColor", "stroke-width":active?2.5:1.6});
    group.append(title,line);
    svg.append(group);
    const length = line.getTotalLength();
    const tip = line.getPointAtLength(length);
    const prior = line.getPointAtLength(length-2);
    const angle = Math.atan2(tip.y-prior.y,tip.x-prior.x)*180/Math.PI;
    group.append(vector("path",{d:"M1 0 -6 3.6 -6 -3.6Z",fill:"currentColor",transform:`translate(${tip.x} ${tip.y}) rotate(${angle})`}));
    if (!edge.count) continue;
    if (active && animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const pulse=vector("circle",{r:3,fill:"currentColor",stroke:"var(--surface)","stroke-width":1});
      pulse.style.offsetPath='path("'+d+'")';
      const motion=pulse.animate([{offsetDistance:"0%"},{offsetDistance:"98%"}],{duration:1250,iterations:2});
      motion.onfinish=()=>pulse.remove();
      group.append(pulse);
    }
    group.append(vector("path",{d,stroke:"transparent","stroke-width":13,fill:"none"}));
    group.onclick = () => seekLink(edge);
    if (edge.count === 1) continue;
    const {x,y} = line.getPointAtLength(length/2);
    const r = edge.count > 9 ? 11 : 8;
    if (x < r+1 || x+r > svg.clientWidth-1 || counts.some(c => Math.hypot(c.x-x,c.y-y)<r+c.r)) continue;
    const text=vector("text",{x,y:y+3.5,"text-anchor":"middle",fill:active?"var(--accent)":"var(--ink-soft)","font-size":10,"font-weight":650});
    text.textContent=edge.count>99?"99+":String(edge.count);
    counts.push({x,y,r});
    group.append(vector("circle",{cx:x,cy:y,r,fill:"var(--surface)",stroke:"currentColor"}),text);
  }
}
