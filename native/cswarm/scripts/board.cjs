'use strict';
// Read-only localhost panel for a coordinator-owned, intentionally small status file.
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const {loadRouting,saveRouting}=require('../../../src/studio/preferences.ts');
const {catalogSchema,routingProblem,routingSchema}=require('../../../src/studio/routing.ts');
const token = require('node:crypto').randomBytes(18).toString('hex');
const [file, preview, output] = process.argv.slice(2);
const archive = preview === '--export';
if (!file || !file.endsWith('.json') || (archive ? !output || !/\.html$/i.test(output) : preview && !/\.html$/i.test(preview)))
  throw new Error('Usage: node board.cjs status.json [preview.html]');
function read() {
  const st=fs.statSync(file);
  if (!st.isFile() || st.size>256000) throw Error('Invalid status file');
  const {title,goal,members,events,completed,models=[],writer}=JSON.parse(fs.readFileSync(file,'utf8'));
  if (!Array.isArray(members) || !Array.isArray(events)) throw Error('Invalid roster');
  let routing, issue;
  if (!archive) {
    try { routing=loadRouting(file); }
    catch(error) { issue=error.message; }
  }
  return JSON.stringify({title,goal,members,events,completed,routing,issue,writer,
    models:archive?undefined:catalogSchema.parse(models),stamp:st.mtimeMs,preview:!!(preview&&fs.existsSync(preview))});
}
const initial = read();
if(archive){
 const data = JSON.stringify({...JSON.parse(initial),preview:false}).replaceAll('<','\\u003c');
 const page=fs.readFileSync(path.join(__dirname,'studio.html'),'utf8');
 const result=page.replace('<body class="talk-mode">',tag=>tag+'<script type="application/json" id="cswarm-archive">'+data+'</script>');
 if(page===result)throw Error('Missing Studio template');
 fs.writeFileSync(output,result,{flag:'wx'});
 process.exit(0);
}
let last=Date.now(), origin;
const server=http.createServer(async (req,res)=>{
 const send=(code,type='text/plain',body='',isolated=false)=>{
  const policy="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; "+
    (isolated ? "sandbox allow-scripts; connect-src 'none'; frame-src 'none'; frame-ancestors "+origin
              : "connect-src 'self'; frame-src 'self'; frame-ancestors 'self'");
  res.writeHead(code,{'content-type':type+'; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','content-security-policy':policy});
  res.end(body);
 };
 if(!origin||'http://'+req.headers.host!==origin||(req.headers.origin && req.headers.origin!==origin)||!req.url.startsWith('/'+token+'/'))return send(404);
 try{
  const route=req.url.slice(token.length+2);
  if(route==='routing' && req.method==='POST'){
   if(req.headers.origin!==origin || req.headers['content-type']!=='application/json'||req.headers['x-cswarm-settings']!=='1')return send(403);
   const chunks=[];let length=0;
   for await (const part of req){length+=part.length;if(length>65536)return send(413);chunks.push(part)}
   try {
    const {scope,value}=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!['team','default'].includes(scope))return send(400);
    const snapshot=JSON.parse(read());
    const team=snapshot.members.map(m=>({name:m.id,label:m.role,brief:m.task,review:!!m.review}));
    const policy=routingSchema.parse(value);
    if(routingProblem(policy,snapshot.models,team,snapshot.writer))return send(400);
    const saved=saveRouting(policy,file);
    if(scope==='default'){
      const {overrides,...defaults}=saved;
      saveRouting(defaults);
    }
    return send(200,'application/json',JSON.stringify(saved));
   }catch{return send(400)}
  }
  if(req.method!=='GET')return send(404);
  if(route==='native'){last=Date.now();return send(200,'text/html',fs.readFileSync(path.join(__dirname,'studio.html')))}
  if(route==='data'){last=Date.now();return send(200,'application/json',read())}
  if(route==='preview'&&preview&&fs.existsSync(preview))return send(200,'text/html',fs.readFileSync(preview),true);
  return send(404);
 }catch{return send(503)}
});
const {listenInBrowser}=require('../../../src/studio/listen.ts');
listenInBrowser(server).then(address=>{
 origin=address;
 console.log(origin+'/'+token+'/native');
});
const started=Date.now();
setInterval(()=>{if(Date.now()-last>45*60000||Date.now()-started>8*3600000)process.exit(0)},60000).unref();
