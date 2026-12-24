'use strict';
// Read-only localhost panel for a coordinator-owned, intentionally small status file.
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const {loadRouting,saveRouting,localFilePath,studioFilePath,readStudioFile}=require('../../../src/studio/preferences.ts');
const {z}=require('zod');
const {catalogSchema,routingProblem,routingSchema}=require('../../../src/studio/routing.ts');
const {claimPanel,panelStatus}=require('../../../src/studio/native-panel.ts');
const token = require('node:crypto').randomBytes(18).toString('hex');
const [file, ...args] = process.argv.slice(2);
const archive = args[0] === '--export';
const automatic = args[0] === '--auto';
const reopen = args[0] === '--reopen';
const inspect = args[0] === '--panel-status';
if (automatic || reopen || archive || inspect) args.shift();
const waitVisible = automatic && args[0] === '--wait-visible';
if (waitVisible) args.shift();
const [preview] = args;
if (!file?.endsWith('.json') || args.length > 1 || (inspect && args.length) ||
    (archive && !preview) || (args.length && !/\.html$/i.test(preview)))
  throw new Error('Usage: node board.cjs status.json [--auto [--wait-visible] [preview.html] | --reopen [preview.html] | --panel-status | --export output.html | preview.html]');
if (inspect) {
  console.log(panelStatus(file));
  process.exit(0);
}
// Only copy fields used by the viewer. Coordinator metadata is private.
const optionalText=z.string().nullish();
const snapshotSchema=z.object({
  title:optionalText, goal:optionalText, completed:z.boolean().optional(), writer:optionalText,
  members:z.array(z.object({
    id:z.string(),role:optionalText,task:optionalText,status:optionalText,output:optionalText,
    review:z.boolean().optional(),dependsOn:z.array(z.string()).nullish(),
    model:optionalText,effort:optionalText,tier:optionalText
  })),
  events:z.array(z.object({
    by:z.string(),to:z.array(z.string()).nullish(),text:z.string(),kind:optionalText,at:z.number().nullish(),
    // Preserve an invalid reference as unusable evidence without copying arbitrary input.
    basedOn:z.array(z.number()).optional().catch([0]),reviewOf:z.number().nullish().catch(0),
    verdict:z.string().regex(/^(accept|revise)$/).nullish().catch('invalid')
  }))
});
const previewFile=!archive && preview && localFilePath(preview);
const previewLimit=32*1024*1024;
function hasPreview() {
  if(!previewFile)return false;
  try {
    const stat=fs.lstatSync(studioFilePath(previewFile));
    return stat.isFile() && stat.nlink===1 && stat.size<=previewLimit;
  } catch { return false; }
}
function read() {
  const {data,stamp}=readStudioFile(file,256000);
  const raw=JSON.parse(data.toString('utf8'));
  const {title,goal,members,events,completed,writer}=snapshotSchema.parse(raw);
  let routing, issue;
  if (!archive) {
    try { routing=loadRouting(file); }
    catch(error) { issue=error.message; }
  }
  return JSON.stringify({title,goal,members,events,completed,routing,issue,writer:archive?undefined:writer,
    models:archive?undefined:catalogSchema.parse(raw.models??[]),stamp,preview:hasPreview()});
}
const initial = read();
if(archive){
 const output=preview;
 const data = JSON.stringify({...JSON.parse(initial),preview:false}).replaceAll('<','\\u003c');
 const page=fs.readFileSync(path.join(__dirname,'studio.html'),'utf8')
   .replace("connect-src 'self';frame-src 'self'", "connect-src 'none';frame-src 'none'");
 const result=page.replace('<body class="talk-mode">',tag=>tag+'<script type="application/json" id="cswarm-archive">'+data+'</script>');
 if(page===result)throw Error('Missing Studio template');
 fs.writeFileSync(studioFilePath(output),result,{flag:'wx',mode:0o600});
 process.exit(0);
}
const template=path.join(__dirname,'studio.html');
const html=fs.readFileSync(template);
if(!html.length)throw Error('Empty Studio template');
let last=Date.now(), origin, record;
const server=http.createServer(async (req,res)=>{
 const send=(code,type='text/plain',body='',isolated=false)=>{
  const policy="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; "+
    (isolated ? "sandbox allow-scripts; connect-src 'none'; frame-src 'none'; frame-ancestors "+origin
              : "connect-src 'self'; frame-src 'self'; frame-ancestors 'self'");
  res.writeHead(code,{'content-type':type+'; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','content-security-policy':policy});
  res.end(body);
 };
 if(!origin||'http://'+req.headers.host!==origin||(req.headers.origin!==undefined && req.headers.origin!==origin)||!req.url.startsWith('/'+token+'/'))return send(404);
 try{
  const route=req.url.slice(token.length+2);
  const site=req.headers['sec-fetch-site'];
  if(site && site!=='same-origin' && !(route==='native' && site==='none'))return send(403);
  if((route==='panel/loaded'||route==='panel/visible') && req.method==='POST'){
   if(req.headers.origin!==origin || req.headers['x-cswarm-panel']!=='1')return send(403);
   record?.(route==='panel/visible'?'visible':'loaded');
   return send(204);
  }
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
  if(route==='native'){
   last=Date.now();
   send(200,'text/html',html);
   try { record?.('connected'); } catch { /* Receipts must not interrupt display. */ }
   return;
  }
  if(route==='data'){last=Date.now();return send(200,'application/json',read())}
  if(route==='preview' && hasPreview()){
   if(req.headers['sec-fetch-dest'] && req.headers['sec-fetch-dest']!=='iframe')return send(403);
   return send(200,'text/html',readStudioFile(previewFile,previewLimit).data,true);
  }
  return send(404);
 }catch{return send(503)}
});
const {listenInBrowser}=require('../../../src/studio/listen.ts');
async function start(){
 if(automatic && fs.lstatSync(studioFilePath(file+'.panel'),{throwIfNoEntry:false})){
  console.log('suppressed');
  return;
 }
 if(waitVisible)await require('../../../src/studio/desktop-window.ts').waitForDesktop();
 origin=await listenInBrowser(server);
 // Explicit opens also consume a still-pending automatic launch. The bare
 // server command stays read-only for standalone use.
 if(automatic || reopen){
  record=claimPanel(file);
  if(automatic && !record){
   server.close();
   console.log('suppressed');
   return;
  }
 }
 console.log(origin+'/'+token+'/native');
}
start().catch(error=>{
 server.close();
 console.error(error.message);
 process.exitCode=1;
});
const started=Date.now();
setInterval(()=>{if(Date.now()-last>45*60000||Date.now()-started>8*3600000)process.exit(0)},60000).unref();
