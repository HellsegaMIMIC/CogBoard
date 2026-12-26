import {aiToolSchema} from './public/tool-manifest.js';
// MathBoard: read/write requests come from an HMAC-signed local process and
// run against a single browser-held document lease. No outbound model calls.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync,readFileSync,mkdirSync,writeFileSync,unlinkSync} from 'node:fs';
import {createUpdater} from './updater.mjs';
import {runScience,scienceStatus,stopScience} from './science-service.mjs';
import {createExternalRuntime,ExternalError} from './external-live.mjs';
import {thermalProvider} from './external-thermal.mjs';
import {createLtspiceWorkspace} from './ltspice-workspace.mjs';
import {extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {random, grant, revoke, same, signature} from './local-channel.mjs';
import {backupLimit,createBackupStore} from './backup-store.mjs';

const base = fileURLToPath(new URL('./',import.meta.url));
// Fixed local provider registry + controlled .asc workspace directory.
const providerModule=await import('./external-providers.mjs').catch(e=>{
 if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url===new URL('./external-providers.mjs',import.meta.url).href)return {};
 throw e;
});
const circuitsRoot=process.env.MB_CIRCUITS_DIR||(
 process.env.MB_DESKTOP_PROMOTED==='1'&&process.env.LOCALAPPDATA?
  join(process.env.LOCALAPPDATA,'CogBoard','Circuits'):join(base,'..','circuits'));
const ltspiceWorkspace=createLtspiceWorkspace(circuitsRoot);
const external=createExternalRuntime({...providerModule.externalSources,'ltspice-workspace':ltspiceWorkspace.makeProvider(),'thermal-live':thermalProvider});
const activeCircuitWatchers=new Set();
const buildVersion=JSON.parse(readFileSync(join(base,'package.json'),'utf8')).version;
const updater=createUpdater({appDir:base,getPort:()=>port,onBeforeRestart:()=>shutdown()});
const host = '127.0.0.1';
const portSetting = process.env.PORT || '4387';
// Dedicated per-user files survive removal of browser site data. A random-port
// regression server never writes backups unless given an explicit test folder.
const backupRoot=process.env.MB_BACKUP_DIR||(portSetting==='0'?null:
  process.env.MB_DESKTOP_PROMOTED==='1'&&process.env.LOCALAPPDATA?
    join(process.env.LOCALAPPDATA,'CogBoard','Backups'):join(base,'.backups',portSetting));
const backups=backupRoot?createBackupStore(backupRoot):null;
const managed=process.env.MB_MANAGED==='1';
const stopFile=join(base,'.runtime','stop.json');
const stopToken=managed?random():null;
let stopReady=false;
function cleanStopFile(){
 if(!stopReady)return;
 try{if(same(JSON.parse(readFileSync(stopFile,'utf8')).token,stopToken))unlinkSync(stopFile)}catch{}
}
function registerStop(){
 mkdirSync(join(base,'.runtime'),{recursive:true,mode:0o700});
 try{
  const old=JSON.parse(readFileSync(stopFile,'utf8'));
  if(!Number.isSafeInteger(old.pid)||old.pid<=0) throw Error('无效的上次退出记录');
  try{process.kill(old.pid,0);throw Error('已有同目录的实例记录，请先退出原实例。')}
  catch(e){if(e.code!=='ESRCH')throw e;unlinkSync(stopFile)}
 }catch(e){if(e.code!=='ENOENT')throw e}
 writeFileSync(stopFile,JSON.stringify({port,token:stopToken,pid:process.pid}),{flag:'wx',mode:0o600});
 stopReady=true;
}
if (!/^\d{1,5}$/.test(portSetting) || Number(portSetting)>65535) throw Error('PORT 应为 0 至 65535 的整数');
const reservedServerPorts = process.env.MB_DESKTOP_PROMOTED === '1' ? [4317,4318,4319,4386] : [4317,4318,4319,4320,4386];
if (reservedServerPorts.includes(Number(portSetting))) throw Error('4317–4320 和 4386 保留给旧版；候选版请用独立端口。');
const aiDisabled=process.env.MB_DISABLE_AI==='1';
const dshEmbed=process.env.MB_DSH_EMBED==='1';
let dshParentOrigin=null;
if(process.env.MB_DSH_PARENT_ORIGIN){
 try{
  const parsed=new URL(process.env.MB_DSH_PARENT_ORIGIN);
  if(parsed.protocol!=='http:'||!['127.0.0.1','localhost'].includes(parsed.hostname)||parsed.pathname!=='/'||parsed.search||parsed.hash)throw Error();
  dshParentOrigin=parsed.origin;
 }catch{throw Error('MB_DSH_PARENT_ORIGIN 必须是本机 HTTP 来源');}
}
// DSH Desktop renders its UI under a custom scheme, separate from its HTTP listener.
const dshFrameAncestors=dshParentOrigin ? dshParentOrigin+' dsh-app://app' : "'none'";
const supportedTypes=new Set(aiToolSchema().types);
const types = {'.pdf':'application/pdf','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.json':'application/json; charset=utf-8','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf'};
const headers = {
  'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
  // DSH 桌面端在独立回环端口的主面板 iframe 中运行 CogBoard。仅该显式模式
  // 放开回环父页面嵌入；普通启动仍用 DENY / frame-ancestors 'none'。
  ...(dshEmbed?{}:{'X-Frame-Options':'DENY'}),
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors "+(dshEmbed?dshFrameAncestors:"'none'")+"; form-action 'none'",
  'Referrer-Policy':'no-referrer', 'Cross-Origin-Resource-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
};
const id = /^[A-Za-z0-9_-]{1,70}$/;
const externalActions=new Set(['external_start','external_stop']);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const only = (obj, allowed) => record(obj) && Object.keys(obj).every(k=>allowed.includes(k));
const validId = x => typeof x === 'string' && id.test(x);
const bodyLimit = 256*1024;
const failure = (error, code='REJECTED') => ({ok:false,code,error});
function send(res, status, data) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
const reject = (res, status, error, code) => send(res, status, failure(error,code));
let origin, port, cookieName, active;
const sessions = new Set();
function cookie(req) {
  for (const s of (req.headers.cookie || '').split(';')) {
    const [name,value]=s.trim().split('=');
    if (name===cookieName && sessions.has(value)) return value;
  }
}
function indexSession(req,res) {
  if (cookie(req)) return;
  const s=random();
  if (sessions.size>=128) {
    for(const old of sessions) if(old!==active?.session) {sessions.delete(old); break;}
  }
  sessions.add(s);
  // The desktop iframe is cross-site. Keep its session scoped to the embedding site.
  const policy=dshEmbed && dshParentOrigin ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Strict';
  res.setHeader('Set-Cookie',cookieName+'='+s+'; HttpOnly; '+policy+'; Path=/');
}
async function serve(req,res,path) {
  if (!['GET','HEAD'].includes(req.method)) return reject(res,405,'请求方法错误');
  if(path==='/runtime-settings.js'){
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});
    const up=updater.snapshot();
    return res.end(req.method==='HEAD'?undefined:'globalThis.mathboardRuntimeSettings=Object.freeze('+JSON.stringify({aiDisabled,backups:!!backups,autoUpdate:up.autoCheck,releaseVersion:up.currentVersion,canApplyUpdate:up.canApply})+');');
  }
  if (path==='/') path='/index.html';
  // Exact whitelist for vendored assets; disallow dot segments, symlinks to
  // private locations by design (the immutable shipped assets contain none).
  let file;
  const pickVendor=(nmRel,pubRel)=>{const a=join(base,nmRel);return existsSync(a)?a:join(base,pubRel);};
  if (/^\/vendor\/katex\/(?:katex\.min\.(?:js|css)|fonts\/[a-zA-Z0-9_-]+\.(?:woff2?|ttf))$/.test(path)) {
    const sub=path.slice('/vendor/katex/'.length);
    file=pickVendor(join('node_modules/katex/dist',sub),join('public/vendor/katex',sub));
  } else if (path==='/courses/atg/paper.pdf') {
    const flatPaper=join(base,'..','paper','paper.pdf');
    file=existsSync(flatPaper)?flatPaper:join(base,'..','..','..','paper','paper.pdf');
  } else if (path==='/vendor/mathjs.js') {
    file=pickVendor('node_modules/mathjs/lib/browser/math.js','public/vendor/mathjs.js');
  } else if (path==='/vendor/lucide.js') {
    file=pickVendor('node_modules/lucide/dist/umd/lucide.min.js','public/vendor/lucide.js');
  } else if (path==='/vendor/three.min.js') {
    file=join(base,'public/vendor/three.min.js');
  } else if (/^\/examples\/(linear|rc)\.json$/.test(path)) {
    file=fileURLToPath(new URL('..'+path,import.meta.url));
  } else if (/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)+$/.test(path)) {
    file=join(base,'public',path.slice(1));
  }
  const mime=types[extname(path)];
  if(!file || !mime) return reject(res,404,'没有该资源');
  let bytes;
  try {bytes=await readFile(file);} catch {return reject(res,404,'没有该资源');}
  if(path==='/index.html') {
    indexSession(req,res);
    // Keep normal CogBoard byte-for-byte unchanged. In the DSH embedding mode
    // only, add the small handshake script that posts ready/theme messages to
    // the parent; all serving stays on this isolated loopback origin.
    if(dshEmbed){
     const parentMeta=dshParentOrigin?'<meta name="cogboard-dsh-parent" content="'+dshParentOrigin+'">':'';
     bytes=Buffer.from(bytes.toString('utf8').replace('</head>',parentMeta+'<script src="/dsh-embed.js" defer></script></head>'));
    }
  }
  res.writeHead(200,{'Content-Type':mime,'Content-Length':bytes.length});
  res.end(req.method==='HEAD'?undefined:bytes);
}
function read(req,max) {
  return new Promise((resolve,rejectBody)=>{
    let chunks=[],length=0;
    req.on('data',c=>{
      if((length+=c.length)>max) { chunks.length=0; rejectBody(Error('请求过大')); return; }
      chunks.push(c);
    });
    req.once('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
    req.once('error',()=>rejectBody(Error('读取失败')));
    req.once('aborted',()=>rejectBody(Error('请求已中断')));
  });
}
function close(reason) {
  const a=active;
  if(!a) return;
  active=null;
  revoke(a.key);
  if(a.poll) {clearTimeout(a.poll.timer); reject(a.poll.res,410,reason,'OFFLINE');}
  for (const job of a.jobs.values()) {
    clearTimeout(job.timer);
    reject(job.res,409,job.sent?reason+'；结果未确认，请重读画布。':reason,'OFFLINE');
  }
}
function dispatch(a) {
  if(a!==active || !a.poll || a.poll.res.destroyed) return;
  for(const [ticket,job] of a.jobs) {
    if(job.sent) continue;
    clearTimeout(a.poll.timer);
    const res=a.poll.res;
    a.poll=null; job.sent=true;
    send(res,200,{ticket,docId:a.docId,deadline:job.deadline,...job.msg});
    return;
  }
}
function enqueue(a, res, msg) {
  if(a.jobs.size>=8) return reject(res,429,'工具忙，请稍后重试','BUSY');
  const ticket=random();
  const asks=externalActions.has(msg.tool)||(msg.tool==='apply_ops' && msg.args.ops.some(o=>o?.op==='delete'||o?.op==='disconnect'||(o?.op==='update'&&(Array.isArray(o.changes?.rows)||Array.isArray(o.changes?.values)))));
  const timeout=asks?90000:18000;
  const job={msg,res,sent:false,asks,deadline:Date.now()+timeout};
  job.timer=setTimeout(()=>{
    a.jobs.delete(ticket);
    reject(res,504,job.sent?'未收到画布确认，写入可能已完成，请先重新读取':'画布未接收，请检查浏览器连接','TIMEOUT');
  },timeout);
  a.jobs.set(ticket,job);
  res.on('close',()=>{clearTimeout(job.timer); a.jobs.delete(ticket);});
  dispatch(a);
}
function verifySigned(req,a,raw) {
  const nonce=req.headers['x-mb-nonce'], sig=req.headers['x-mb-signature'];
  if(!a || typeof nonce!=='string' || !/^\d{13}:[A-Za-z0-9_-]{43}$/.test(nonce) ||
    Math.abs(Number(nonce.slice(0,13))-Date.now())>15000 || a.seen.has(nonce) ||
    !same(signature(a.key,nonce,raw),sig)) return false;
  for(const [old,t] of a.seen) if(t<Date.now()-31000) a.seen.delete(old);
  if(a.seen.size>=1024) return false;
  a.seen.set(nonce,Date.now());
  return true;
}
function tool(req,res,raw) {
  const a=active;
  if (!verifySigned(req,a,raw)) return reject(res,403,'工具未授权或签名已失效，请在白板重新连接','UNAUTHORIZED');
  const msg=JSON.parse(raw);
  if(!only(msg,['tool','args','client']) || !record(msg.args) ||
     (msg.client!==undefined && (typeof msg.client!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(msg.client)))) return reject(res,400,'工具参数不合法');
  const args=msg.args;
  if(msg.tool==='get_state') {
    if(!only(args,['ids','docId']) || (args.ids!==undefined && !(Array.isArray(args.ids) && args.ids.length<=80 && args.ids.every(validId)))) {
      return reject(res,400,'get_state 只接受 docId 或最多 80 个对象 ids');
    }
  } else if(msg.tool==='get_context'){
    if(!only(args,['docId']))return reject(res,400,'仅接受 docId');
  } else if(msg.tool==='get_notes'){
    if(!only(args,['docId','offset','limit']) || (args.offset!==undefined&&(!Number.isInteger(args.offset)||args.offset<0||args.offset>4096)) ||
       (args.limit!==undefined&&(!Number.isInteger(args.limit)||args.limit<1||args.limit>128)))
      return reject(res,400,'笔记页参数无效：offset 0–4096，limit 1–128');
  } else if(msg.tool==='apply_ops') {
    if(!only(args,['docId','baseRevision','requestId','ops']) || !validId(args.docId) || !validId(args.requestId) ||
      !Number.isSafeInteger(args.baseRevision) || args.baseRevision<0 || !Array.isArray(args.ops) || !args.ops.length || args.ops.length>256) {
      return reject(res,400,'需要 docId、非负整数 baseRevision、唯一 requestId 和 1 至 256 项 ops');
    }
    if(!args.ops.every(o=>record(o)&&['create','setCell','update','move','connect','disconnect','delete','select','focus','annotate_ink'].includes(o.op)&&
        (o.op==='create'?supportedTypes.has(o.type):o.type===undefined)))
      return reject(res,400,'未知、不受信或本机只读的创建类型','UNKNOWN_TOOL');
    // Strict field, numerical, shape, lock and transaction checks happen in
    // the same browser command handler used by the editor, before commit.
  } else if(msg.tool==='external_status'||externalActions.has(msg.tool)){
    if(!only(args,['docId','objectId'])||!validId(args.docId)||!validId(args.objectId))
      return reject(res,400,'外部对象命令必须指向当前 docId 与 objectId。','INVALID_EXTERNAL');
  } else if(msg.tool==='get_ink_selection'){
    const integer=(x,min,max)=>x===undefined||Number.isSafeInteger(x)&&x>=min&&x<=max;
    if(!msg.client || !only(args,['docId','selectionId','offset','limit','strokeId','pointOffset','pointLimit']) ||
      !integer(args.offset,0,20000)||!integer(args.limit,1,256)||
      !integer(args.pointOffset,0,40000)||!integer(args.pointLimit,1,4096)||
      (args.selectionId!==undefined&&!validId(args.selectionId))||
      (args.strokeId!==undefined&&(!validId(args.strokeId)||!validId(args.selectionId)))||
      (args.strokeId===undefined&&(args.pointOffset!==undefined||args.pointLimit!==undefined))) {
      return reject(res,400,'选区读取参数无效；原始点列须带 selectionId 和 strokeId','INVALID_SELECTION_QUERY');
    }
  } else if(msg.tool==='render_selection'){
    if(!msg.client || !only(args,['docId','selectionId','maxSize']) || !validId(args.docId)||!validId(args.selectionId) ||
        (args.maxSize!==undefined&&(!Number.isInteger(args.maxSize)||args.maxSize<128||args.maxSize>1536)))
      return reject(res,400,'需要 docId、selectionId，maxSize 为 128–1536','INVALID_RENDER');
  } else if(msg.tool==='propose_transcription'){
    if(!msg.client||!only(args,['docId','selectionId','requestId','baseRevision','type','rows','values','orientation','latex'])||
       !validId(args.docId)||!validId(args.requestId)||!validId(args.selectionId)||!Number.isSafeInteger(args.baseRevision)||args.baseRevision<0||
       !['matrix','vector','formula','latex'].includes(args.type))return reject(res,400,'请提供选区、修订号、唯一请求号与候选；仅允许用户在板上确认','INVALID_PROPOSAL');
  } else return reject(res,400,'未知工具','UNKNOWN_TOOL');
  if(args.docId!==undefined && args.docId!==a.docId) return reject(res,409,'文档不匹配；当前授权只适用于当前白板','WRONG_DOCUMENT');
  enqueue(a,res,msg);
}
function browser(req,res,path,session,raw) {
  const obj=JSON.parse(raw);
  if(path==='/bridge/bind') {
    if(!only(obj,['docId','follow']) || !validId(obj.docId) || (obj.follow!==undefined&&typeof obj.follow!=='boolean'))
      return reject(res,400,'文档 ID 或会话参数不正确');
    if(active){
      // An active tab may follow a focus change within this browser session.
      // Another browser/profile cannot take over a currently authorized tab.
      if(!obj.follow||active.session!==session)
        return reject(res,409,'另一个浏览器会话正在连接；请先在那边暂停，或等待旧会话退出','BUSY');
      close('已转到本浏览器当前白板');
    }
    let key;
    try {key=grant(port);} catch(e) {return reject(res,409,e.message.startsWith('另一张')?e.message:'无法建立本机授权，请检查临时目录权限或其他白板实例','BUSY');}
    active={key,session,docId:obj.docId,channel:random(),last:Date.now(),jobs:new Map(),seen:new Map(),poll:null};
    return send(res,200,{ok:true,channel:active.channel});
  }
  const a=active;
  if(!a || session!==a.session || !same(a.channel,req.headers['x-mb-channel'])) return reject(res,403,'当前标签页未授权，请重新连接','OFFLINE');
  a.last=Date.now();
  if(path==='/bridge/unbind') {
    close('已断开授权'); return send(res,200,{ok:true});
  }
  if(path==='/bridge/poll') {
    if(a.poll) return reject(res,409,'通道重复读取','BUSY');
    const p=a.poll={res,timer:setTimeout(()=>{
      if(a.poll===p) {a.poll=null; send(res,200,{ok:true});}
    },8000)};
    res.on('close',()=>{
      clearTimeout(p.timer);
      if(a===active&&a.poll===p){
        a.poll=null;
        // Closing a page can cancel both the long poll and its last keepalive
        // unbind. The cancelled poll is itself a revocation signal.
        if(!res.writableFinished)close('浏览器连接已关闭');
      }
    });
    return dispatch(a);
  }
  if(path==='/bridge/verify') {
    const job=a.jobs.get(obj?.ticket);
    if(!only(obj,['ticket'])||!job?.sent||(job.msg.tool!=='apply_ops'&&!externalActions.has(job.msg.tool))||Date.now()>=job.deadline)
      return reject(res,409,'这次写入已过期，或白板已经切换','EXPIRED');
    return send(res,200,{ok:true});
  }
  if(path==='/bridge/ack') {
    const ticket=obj?.ticket;
    const job=a.jobs.get(ticket);
    if(!job?.sent || !record(obj.result)) return reject(res,400,'工具回执已失效，请重新读取白板','EXPIRED');
    a.jobs.delete(ticket); clearTimeout(job.timer);
    send(job.res,200,obj.result);
    return send(res,200,{ok:true});
  }
  return reject(res,404,'请求路径不正确');
}

const server=createServer(async (req,res)=>{
  for(const [k,v] of Object.entries(headers)) res.setHeader(k,v);
  try {
    if(req.headers.host!==host+':'+port || req.socket.remoteAddress!==host || !req.url.startsWith('/'))
      return reject(res,403,'仅允许本机回环地址','FORBIDDEN');
    const path=req.url.split('?')[0];
    if(path==='/local/stop'||path==='/local/managed'){
      if(!managed||req.method!=='POST'||req.url!==path||req.headers.origin||req.headers['sec-fetch-site']||!same(req.headers['x-mb-stop'],stopToken))return reject(res,403,'启动目录或停止令牌不匹配');
      if(path==='/local/managed')return send(res,200,{ok:true,version:buildVersion});
      send(res,200,{ok:true});setImmediate(shutdown);return;
    }
    if(path.startsWith('/api/circuits/')){
      const owner=cookie(req);
      const isEvents=req.method==='GET'&&path==='/api/circuits/events';
      if(!owner||(!isEvents&&req.headers['x-mathboard-client']!=='1')||
        (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')||
        (req.headers.origin!==undefined&&req.headers.origin!==origin)||
        (req.method==='POST'&&req.headers.origin!==origin))
        return reject(res,403,'电路工程接口仅允许当前本机白板会话。','UNAUTHORIZED');
      try{
        if(req.method==='GET'){
          if(path==='/api/circuits/files')return send(res,200,{ok:true,...ltspiceWorkspace.listFiles()});
          if(path==='/api/circuits/schematic'){
            const q=new URL(req.url,origin).searchParams;
            const file=q.get('file'),caseId=q.get('caseId'),rawParams=q.get('params');
            if(file)return send(res,200,{ok:true,...ltspiceWorkspace.readWorkspaceSchematic(file)});
            if(caseId){
              const params=rawParams?JSON.parse(rawParams):{};
              return send(res,200,{ok:true,...ltspiceWorkspace.readBuiltinSchematic(caseId,params)});
            }
            return reject(res,400,'请指定 caseId 或 file。','INVALID_QUERY');
          }
          if(isEvents){
            const q=new URL(req.url,origin).searchParams;
            const file=q.get('file');
            if(!file)return reject(res,400,'请指定监听的 .asc 文件。','INVALID_QUERY');
            const initial=ltspiceWorkspace.readWorkspaceSchematic(file);
            res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','Connection':'keep-alive'});
            res.write('event: ready\ndata: '+JSON.stringify({file,sha256:initial.sha256,mtimeMs:initial.mtimeMs})+'\n\n');
            const stopWatch=ltspiceWorkspace.watchFile(file,updated=>{
              if(res.writableEnded||res.destroyed)return;
              res.write('event: changed\ndata: '+JSON.stringify({file,sha256:updated.sha256,mtimeMs:updated.mtimeMs,svg:updated.svg,nets:updated.nets,parts:updated.parts,directives:updated.directives,defaultProbes:updated.defaultProbes})+'\n\n');
            });
            const keep=setInterval(()=>{if(!res.writableEnded&&!res.destroyed)res.write(': ping\n\n');},15000);
            keep.unref();
            const cleanup=()=>{clearInterval(keep);stopWatch();activeCircuitWatchers.delete(cleanup);if(!res.writableEnded&&!res.destroyed)res.end();};
            activeCircuitWatchers.add(cleanup);
            req.once('close',cleanup);
            return;
          }
        }
        if(req.method==='POST'&&req.url===path&&req.headers['content-type']?.split(';')[0].trim()==='application/json'){
          const arg=JSON.parse(await read(req,4096));
          if(path==='/api/circuits/create'&&only(arg,['name','template']))
            return send(res,200,{ok:true,...await ltspiceWorkspace.createFile(arg.name,arg.template)});
          if(path==='/api/circuits/open-in-ltspice'&&only(arg,['file','caseId','params','preferredName']))
            return send(res,200,{ok:true,...await ltspiceWorkspace.openInLtspice(arg)});
        }
        return reject(res,400,'电路工程接口操作或参数不正确。','INVALID_ACTION');
      }catch(err){
        if(err?.status)return reject(res,err.status,err.publicMessage||err.message,err.code);
        throw err;
      }
    }
    if(path.startsWith('/api/external/')){
      const owner=cookie(req);
      if(!owner||req.headers['x-mathboard-client']!=='1'||
        (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')||
        (req.headers.origin!==undefined&&req.headers.origin!==origin)||
        (req.method==='POST'&&req.headers.origin!==origin))
        return reject(res,403,'外部连接仅允许当前本机白板会话。','UNAUTHORIZED');
      try{
        if(req.method==='GET'){
          if(path==='/api/external/sources')return send(res,200,{ok:true,sources:external.sourcesForClient()});
          if(path==='/api/external/job'){
            const params=new URL(req.url,origin).searchParams;
            const a=params.get('after')??'0';
            if(!/^\d{1,5}$/.test(a)||[...params.keys()].some(k=>!['jobId','after'].includes(k))||params.getAll('jobId').length!==1||params.getAll('after').length>1)
              return reject(res,400,'采样查询格式不正确。','INVALID_QUERY');
            return send(res,200,{ok:true,...external.poll(owner,params.get('jobId'),Number(a))});
          }
        }
        if(req.method==='POST'&&req.url===path&&req.headers['content-type']?.split(';')[0].trim()==='application/json'){
          const arg=JSON.parse(await read(req,2048));
          if(path==='/api/external/start'&&(only(arg,['sourceId'])||only(arg,['sourceId','params'])))
            return send(res,200,{ok:true,...external.start(owner,arg.sourceId,arg.params)});
          if(path==='/api/external/stop'&&only(arg,['jobId']))
            return send(res,200,{ok:true,...external.stop(owner,arg.jobId)});
        }
        return reject(res,400,'外部连接操作或参数不正确。','INVALID_ACTION');
      }catch(err){
        if(err instanceof ExternalError)return reject(res,err.status,err.message,err.code);
        throw err;
      }
    }
    if(path.startsWith('/api/update/')){
      if(path==='/api/update/status'&&req.method==='GET'){
        if((req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')||(req.headers.origin!==undefined&&req.headers.origin!==origin))
          return reject(res,403,'仅限当前本机白板会话','UNAUTHORIZED');
        return send(res,200,{ok:true,...updater.snapshot()});
      }
      if(req.method!=='POST'||req.url!==path||req.headers.origin!==origin||!cookie(req)||
         req.headers['x-mathboard-client']!=='1'||
         (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))
        return reject(res,403,'仅限当前本机白板会话','UNAUTHORIZED');
      const action=path.slice('/api/update/'.length);
      try{
        if(action==='check')return send(res,200,{ok:true,...await updater.check()});
        if(action==='download'){
          // Start download asynchronously so frontend can poll progress cleanly
          updater.download().catch(()=>{});
          return send(res,202,{ok:true,...updater.snapshot()});
        }
        if(action==='apply')return send(res,200,updater.applyAndRestart());
        return reject(res,404,'未知更新操作');
      }catch(err){
        return reject(res,400,err?.message||'更新操作失败');
      }
    }
    if(path.startsWith('/backups/')){
      if(!backups)return reject(res,503,'本次隔离会话未启用磁盘备份');
      if(req.method!=='POST'||req.url!==path||req.headers.origin!==origin||!cookie(req)||
         req.headers['x-mathboard-client']!=='1'||req.headers['content-type']?.split(';')[0]!=='application/json'||
         (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))
        return reject(res,403,'仅限当前本机白板会话','UNAUTHORIZED');
      const action=path.slice('/backups/'.length);
      const body=JSON.parse(await read(req,['save','pin'].includes(action)?backupLimit:1024));
      try{
        const result=await backups(req.headers['x-cogboard-vault'],action,body);
        return send(res,200,{ok:true,...result});
      }catch(error){
        return reject(res,error.status||503,error.status?error.message:'磁盘备份不可用，请检查空间与文件夹权限');
      }
    }
    const science=path==='/science/compute'||path==='/science/status';
    if(!path.startsWith('/bridge/')&&!science) return await serve(req,res,path);
    if(req.method!=='POST' || req.url!==path || req.headers['content-type']?.split(';')[0].trim()!=='application/json')
      return reject(res,405,'桥接需要 JSON POST');
    if(aiDisabled&&path.startsWith('/bridge/'))return reject(res,403,'候选版已禁用本机 AI','UNAUTHORIZED');
    if(path==='/bridge/tool') {
      if(req.headers.origin!==undefined || req.headers['sec-fetch-site']!==undefined) return reject(res,403,'工具仅供本机进程使用');
      return tool(req,res,await read(req,bodyLimit));
    }
    const s=cookie(req);
    if(req.headers.origin!==origin || req.headers['x-mathboard-client']!=='1' ||
       (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin') || !s) {
      return reject(res,403,'浏览器来源或会话校验失败，请刷新后重试','UNAUTHORIZED');
    }
    if(science){
      const data=JSON.parse(await read(req,64*1024));
      if(path==='/science/status')return send(res,200,await scienceStatus());
      const ctrl=new AbortController();
      res.once('close',()=>{if(!res.writableFinished)ctrl.abort();});
      return send(res,200,await runScience(data,{signal:ctrl.signal}));
    }
    return browser(req,res,path,s,await read(req,path==='/bridge/ack'?2*1024*1024:8192));
  } catch(e) {
    reject(res,e.message==='请求过大'?413:400,e.message==='请求过大'?'请求过大':'请求格式不正确');
  }
});
server.requestTimeout=25000;
server.headersTimeout=12000;
setInterval(()=>{
  if(!active)return;
  const sent=[...active.jobs.values()].filter(j=>j.sent);
  const grace=active.poll||sent.length?28000:5000;
  if(Date.now()-active.last>grace&&!sent.some(j=>j.asks)) close('浏览器已离线，旧授权已撤回');
},1500).unref();
server.on('error',err=>{
  console.error(err.code==='EADDRINUSE'?'端口已占用。请关闭本版旧实例或显式设定 PORT；不会占用 1.1 的 4318 端口。':'本机服务无法启动，请检查系统网络权限。');
  process.exitCode=1;
});
server.on('listening',()=>{
  port=server.address().port; origin='http://'+host+':'+port; cookieName='mb_session_'+port;
  if(managed){
    try{registerStop()}catch(err){console.error('无法写入停止记录：'+err.message);process.exitCode=1;shutdown();return;}
  }
  console.log('AI白板（CogBoard） '+buildVersion+'  '+origin+'/');
  console.log('仅本机可用。AI 连接默认跟随当前白板，可在界面随时暂停。按 Ctrl+C 退出，或运行 Stop-MathBoard.cmd。');
});
let stopping=false;
function shutdown(){
 if(stopping)return;
 stopping=true;for(const fn of [...activeCircuitWatchers])try{fn()}catch{}
 external.shutdown();stopScience();close('本机服务已退出');
 cleanStopFile();server.close();server.closeAllConnections();
}
const embedParentPid=Number(process.env.MB_DSH_PARENT_PID);
if(process.env.MB_DSH_EMBED==='1'&&Number.isSafeInteger(embedParentPid)&&embedParentPid>0){
 // The DSH host owns this short-lived isolated service. If the host exits
 // without disposing the plugin, do not leave an orphan listener behind.
 const parentWatch=setInterval(()=>{
  try{process.kill(embedParentPid,0)}catch(error){if(error.code==='ESRCH')shutdown()}
 },3000);
 parentWatch.unref();
}
process.on('exit',()=>{revoke(active?.key);cleanStopFile()});
for(const sig of ['SIGINT','SIGTERM']) process.once(sig,shutdown);
server.listen(Number(portSetting),host);
