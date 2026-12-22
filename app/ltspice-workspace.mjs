// Controlled local LTspice .asc workspace manager:
// - Strict path isolation inside MB_CIRCUITS_DIR (or default CogBoard/circuits/)
// - Live .asc + .asy -> SVG rendering (for both built-in cases and workspace .asc files)
// - Explicit user-triggered "Open in LTspice" GUI launch (with built-in fork-to-workspace)
// - Debounced fs.watch SHA-256 change watcher (never auto-runs simulation)
// - Controlled workspace .asc batch simulation (LTspice -netlist + -b -ascii + generic RAW/LOG parser)
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readdirSync,readFileSync,realpathSync,statSync,watch,writeFileSync} from 'node:fs';
import {mkdtemp,open,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,isAbsolute,join,resolve,sep} from 'node:path';
import {templateByCircuitId} from './external-assets/ltspice-templates.mjs';
import {checkAscSafety,renderAscSchematic} from './external-assets/ltspice-schematic-svg.mjs';
import {parseLtspiceGenericBatch,parseLtspiceGenericLog} from './external-assets/ltspice-ascii.mjs';

const LIMITS=Object.freeze({workerBytes:65536,nativeBytes:8*1024*1024,logBytes:1024*1024,deckBytes:256*1024,ltMs:18000});
const SAFE_ASC=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}\.asc$/;
const WINDOWS_EXES=new Set(['ltspice.exe','xviix64.exe','xviix86.exe','ltspicexvii.exe']);
const sha=b=>createHash('sha256').update(b).digest('hex');
const fault=(status,code,message)=>Object.assign(new Error(message),{status,code,publicMessage:message});

const STARTER_RC=`Version 4\r
SHEET 1 800 500\r
WIRE 128 96 128 160\r
WIRE 128 240 128 320\r
WIRE 128 96 240 96\r
WIRE 320 96 448 96\r
WIRE 448 96 448 176\r
WIRE 448 240 448 320\r
FLAG 128 96 in\r
FLAG 128 320 0\r
FLAG 448 96 out\r
FLAG 448 320 0\r
SYMBOL voltage 128 144 R0\r
SYMATTR InstName Vin\r
SYMATTR Value PULSE(0 3.3 0 10n 10n 2.5m 5m)\r
SYMBOL res 224 112 R270\r
WINDOW 0 0 56 VBottom 2\r
WINDOW 3 32 56 VTop 2\r
SYMATTR InstName R1\r
SYMATTR Value 10k\r
SYMBOL cap 432 176 R0\r
SYMATTR InstName C1\r
SYMATTR Value 100n\r
TEXT 32 16 Left 2 ;CogBoard starter RC low-pass circuit (edit in LTspice and press Ctrl+S)\r
TEXT 32 368 Left 2 !.tran 0 15m 0 20u\r
TEXT 32 400 Left 2 !.options plotwinsize=0\r
`;

const STARTER_BLANK=`Version 4\r
SHEET 1 800 500\r
WIRE 128 112 128 160\r
WIRE 128 240 128 320\r
WIRE 128 112 240 112\r
WIRE 320 112 432 112\r
WIRE 432 112 432 176\r
WIRE 432 256 432 320\r
FLAG 128 112 vin\r
FLAG 128 320 0\r
FLAG 432 112 vout\r
FLAG 432 320 0\r
SYMBOL voltage 128 144 R0\r
SYMATTR InstName V1\r
SYMATTR Value PULSE(0 5 0.5m 1u 1u 2m 5m)\r
SYMBOL res 224 128 R270\r
WINDOW 0 0 56 VBottom 2\r
WINDOW 3 32 56 VTop 2\r
SYMATTR InstName R1\r
SYMATTR Value 1k\r
SYMBOL res 416 160 R0\r
SYMATTR InstName R2\r
SYMATTR Value 1k\r
TEXT 32 16 Left 2 ;CogBoard custom LTspice starter schematic\r
TEXT 32 368 Left 2 !.tran 0 5m 0 10u\r
TEXT 32 400 Left 2 !.options plotwinsize=0\r
`;

export function configuredLtspiceExe(){
 if(process.env.MB_EXTERNAL_LTSPICE_ENABLE!=='1')return {reason:'未启用本机 LTspice；仅可查看已保存快照'};
 if(process.platform!=='win32')return {reason:'本机适配尚需 Windows LTspice；仅可查看已保存快照'};
 const exe=process.env.MB_EXTERNAL_LTSPICE_EXE;
 if(typeof exe==='string'&&/^[A-Za-z]:[\\/]/.test(exe)&&isAbsolute(exe)&&WINDOWS_EXES.has(basename(exe).toLowerCase())&&existsSync(exe)){
  try{if(statSync(exe).isFile())return {exe};}catch{}
 }
 return {reason:'未找到管理员配置的 LTspice；仅可查看已保存快照'};
}

function childEnvironment(privateDir){
 const env={LANG:'C'};
 for(const key of ['SystemRoot','WINDIR','APPDATA','LOCALAPPDATA','USERPROFILE','ProgramData']){
  if(process.env[key])env[key]=process.env[key];
 }
 if(privateDir)for(const key of ['TEMP','TMP','TMPDIR'])env[key]=privateDir;
 return env;
}

function checkedNetlist(bytes){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMITS.deckBytes)
  throw fault(400,'LTSPICE_TEMPLATE','生成网表长度无效');
 const s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(/\x00|^\s*\.(?:inc(?:lude)?|lib|load(?:bias)?|shell|exec|write|savebias|wave|hdl|osdi)\b/im.test(s)||!/^\s*\.end\s*$/im.test(s))
  throw fault(400,'LTSPICE_UNSAFE_ASC','网表包含受限 SPICE 指令或缺少 .end');
 return bytes;
}

function runProcess(exe,args,{signal,cwd,timeoutMs=LIMITS.ltMs,files={}}){
 if(signal?.aborted)throw fault(499,'CANCELLED','仿真已取消');
 return new Promise((resolveDone,reject)=>{
  let child,failure,seen=0,done=false,timer,monitor,checking=false;
  const stop=err=>{failure??=err;if(child?.pid&&!done)try{child.kill('SIGKILL')}catch{}};
  const abort=()=>stop(fault(499,'CANCELLED','仿真已取消；不采用部分结果'));
  const finish=exit=>{
   if(done)return;
   done=true;clearTimeout(timer);clearInterval(monitor);signal?.removeEventListener('abort',abort);
   if(failure)reject(failure);
   else if(exit!==0)reject(fault(500,'LTSPICE_ENGINE_EXIT','LTspice 未正常退出；未采用部分结果'));
   else resolveDone();
  };
  try{
   child=spawn(exe,args,{cwd,env:childEnvironment(cwd),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  }catch{finish(-1);return;}
  child.once('error',()=>stop(fault(503,'LTSPICE_NOT_AVAILABLE','本机 LTspice 无法启动')));
  child.once('close',finish);
  for(const out of [child.stdout,child.stderr])out.on('data',b=>{
   seen+=b.byteLength;
   if(seen>LIMITS.workerBytes)stop(fault(500,'LTSPICE_OUTPUT_SIZE','LTspice 进程输出超限'));
  });
  monitor=setInterval(async()=>{
   if(checking||done)return;checking=true;
   try{
    for(const [name,limit] of Object.entries(files)){
     const info=await stat(join(cwd,name)).catch(()=>null);
     if(!done&&info&&(!info.isFile()||info.size>limit))stop(fault(500,'LTSPICE_OUTPUT_SIZE','LTspice 文件输出超限'));
    }
   }finally{checking=false;}
  },100);
  timer=setTimeout(()=>stop(fault(504,'LTSPICE_TIMEOUT','LTspice 超时；未采用部分结果')),timeoutMs);
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
 });
}

async function boundedFile(path,limit,kind){
 let fd;try{fd=await open(path,'r');}catch{throw fault(500,'LTSPICE_FILE_MISSING','LTspice 未生成完整的 '+kind);}
 try{
  const info=await fd.stat();
  if(!info.isFile()||!info.size||info.size>limit)throw fault(500,'LTSPICE_OUTPUT_SIZE','LTspice '+kind+' 为空或超限');
  const b=Buffer.alloc(info.size);
  let i=0;
  while(i<b.length){
   const {bytesRead}=await fd.read(b,i,b.length-i,i);
   if(!bytesRead)throw fault(500,'LTSPICE_OUTPUT_SIZE','LTspice '+kind+' 未完整写入');
   i+=bytesRead;
  }
  if((await fd.stat()).size!==info.size)throw fault(500,'LTSPICE_OUTPUT_SIZE','LTspice '+kind+' 内容仍在变化');
  return b;
 }finally{await fd.close();}
}

export function createLtspiceWorkspace(workspaceDir){
 const root=resolve(workspaceDir);
 function ensureDir(seedStarter=true){
  mkdirSync(root,{recursive:true});
  if(seedStarter){
   const existing=readdirSync(root).filter(f=>SAFE_ASC.test(f));
   if(!existing.length){
    try{writeFileSync(join(root,'rc-starter.asc'),STARTER_RC,{flag:'wx'});}catch{}
   }
  }
  return realpathSync(root);
 }
 function assertSafeFilename(name){
  if(typeof name!=='string'||!SAFE_ASC.test(name)||name.includes('..'))
   throw fault(400,'INVALID_ASC_FILE','无效的 .asc 文件名（仅允许英文数字及 _ . - 且以 .asc 结尾）');
  return name;
 }
 function resolveExistingAsc(name){
  const safe=assertSafeFilename(name);
  const realRoot=ensureDir(false);
  const full=resolve(realRoot,safe);
  if(!full.startsWith(realRoot+sep)||!existsSync(full))
   throw fault(404,'ASC_NOT_FOUND','受控工程目录中未找到 '+safe);
  const realFile=realpathSync(full);
  if(!realFile.startsWith(realRoot+sep))throw fault(403,'ASC_ESCAPE','文件超出受控电路工程目录');
  const st=statSync(realFile);
  if(!st.isFile()||st.size>LIMITS.deckBytes)throw fault(400,'ASC_SIZE','原理图文件为空或超出 256 KiB 上限');
  return {file:safe,absPath:realFile,realRoot,stat:st};
 }
 function readSiblingPlt(absAsc,realRoot){
  const pltPath=absAsc.replace(/\.asc$/i,'.plt');
  try{
   if(!existsSync(pltPath))return null;
   const realPlt=realpathSync(pltPath);
   if(!realPlt.startsWith(realRoot+sep))return null;
   const st=statSync(realPlt);
   if(!st.isFile()||st.size>65536)return null;
   return readFileSync(realPlt);
  }catch{return null;}
 }

 function listFiles(){
  const realRoot=ensureDir(true);
  const files=[];
  for(const name of readdirSync(realRoot).sort()){
   if(!SAFE_ASC.test(name))continue;
   try{
    const full=join(realRoot,name),realFile=realpathSync(full);
    if(!realFile.startsWith(realRoot+sep))continue;
    const st=statSync(realFile);
    if(!st.isFile()||st.size>LIMITS.deckBytes)continue;
    const bytes=readFileSync(realFile);
    files.push({file:name,size:st.size,mtimeMs:Math.round(st.mtimeMs),sha256:sha(bytes)});
   }catch{}
  }
  const lt=configuredLtspiceExe();
  return {workspaceDir:realRoot,ltspiceAvailable:Boolean(lt.exe),ltspiceReason:lt.reason??null,files};
 }

 function readWorkspaceSchematic(name){
  const {file,absPath,realRoot,stat:st}=resolveExistingAsc(name);
  const bytes=readFileSync(absPath);
  const text=checkAscSafety(bytes);
  const pltText=readSiblingPlt(absPath,realRoot);
  const rendered=renderAscSchematic(text,{extraSymDirs:[realRoot],pltText,title:file,sourceHash:sha(bytes)});
  return {file,mtimeMs:Math.round(st.mtimeMs),readonly:false,...rendered};
 }

 function readBuiltinSchematic(caseId,params={}){
  const tpl=templateByCircuitId(caseId);
  if(!tpl)throw fault(404,'UNKNOWN_CASE','未登记的电路案例');
  let build;
  try{build=tpl.build(params);}catch(e){throw fault(400,'INVALID_PARAMS',e?.publicMessage||'电路参数无效');}
  const rendered=renderAscSchematic(build.source.text,{title:tpl.title,sourceHash:build.source.sha256});
  return {caseId:tpl.circuitId,sourceId:tpl.id,effectiveParams:build.effectiveParams,readonly:true,...rendered};
 }

 async function createFile(rawName,template='rc'){
  const baseName=String(rawName||'').trim().replace(/\.asc$/i,'');
  const file=assertSafeFilename(baseName+'.asc');
  const realRoot=ensureDir(false);
  const target=resolve(realRoot,file);
  if(!target.startsWith(realRoot+sep))throw fault(403,'ASC_ESCAPE','非法路径');
  if(existsSync(target))throw fault(409,'ASC_EXISTS','已存在同名原理图：'+file);
  const content=template==='blank'?STARTER_BLANK:STARTER_RC;
  await writeFile(target,content,{flag:'wx'});
  return {file,schematic:readWorkspaceSchematic(file)};
 }

 async function forkBuiltin(caseId,params={},preferredName=''){
  const tpl=templateByCircuitId(caseId);
  if(!tpl)throw fault(404,'UNKNOWN_CASE','未登记的电路案例');
  let build;
  try{build=tpl.build(params);}catch(e){throw fault(400,'INVALID_PARAMS',e?.publicMessage||'电路参数无效');}
  const realRoot=ensureDir(false);
  const stem=(preferredName?String(preferredName).replace(/\.asc$/i,''):`${tpl.circuitId}-edit`).replace(/[^A-Za-z0-9_-]/g,'-').slice(0,48)||'circuit-edit';
  let file=`${stem}.asc`;
  let target=resolve(realRoot,file);
  let k=2;
  while(existsSync(target)&&k<200){
   file=`${stem}-${k++}.asc`;
   target=resolve(realRoot,file);
  }
  assertSafeFilename(file);
  if(!target.startsWith(realRoot+sep))throw fault(403,'ASC_ESCAPE','非法路径');
  await writeFile(target,build.source.text,{flag:'wx'});
  return {file,absPath:realpathSync(target),schematic:readWorkspaceSchematic(file)};
 }

 async function openInLtspice({file,caseId,params,preferredName}={}){
  const lt=configuredLtspiceExe();
  if(!lt.exe)throw fault(409,'LTSPICE_NOT_AVAILABLE',lt.reason);
  let targetFile,absPath,forked=false,schematic;
  if(file){
   const info=resolveExistingAsc(file);
   targetFile=info.file;absPath=info.absPath;
   schematic=readWorkspaceSchematic(targetFile);
  }else if(caseId){
   const copy=await forkBuiltin(caseId,params||{},preferredName);
   targetFile=copy.file;absPath=copy.absPath;forked=true;schematic=copy.schematic;
  }else{
   throw fault(400,'INVALID_ACTION','请指定要打开的 .asc 文件或案例');
  }
  const child=spawn(lt.exe,[absPath],{
   cwd:dirnameSafe(absPath),
   env:childEnvironment(null),
   detached:true,
   windowsHide:false,
   shell:false,
   stdio:'ignore'
  });
  child.unref();
  return {file:targetFile,forked,opened:true,schematic};
 }

 function dirnameSafe(p){return resolve(p,'..');}

 function watchFile(name,onChange){
  const {file,absPath,realRoot}=resolveExistingAsc(name);
  let lastHash=sha(readFileSync(absPath));
  let timer=null,closed=false;
  const check=()=>{
   if(closed)return;
   try{
    if(!existsSync(absPath))return;
    const bytes=readFileSync(absPath);
    const nextHash=sha(bytes);
    if(nextHash===lastHash)return;
    lastHash=nextHash;
    onChange(readWorkspaceSchematic(file));
   }catch{}
  };
  let watcher=null;
  try{
   watcher=watch(realRoot,{persistent:false},(_ev,changedName)=>{
    if(closed)return;
    const base=changedName?String(changedName).toLowerCase():'';
    if(base&&base!==file.toLowerCase()&&base!==file.replace(/\.asc$/i,'.plt').toLowerCase())return;
    clearTimeout(timer);
    timer=setTimeout(check,220);
   });
  }catch{}
  const poll=setInterval(check,1500);
  poll.unref();
  return ()=>{
   closed=true;clearTimeout(timer);clearInterval(poll);
   try{watcher?.close();}catch{}
  };
 }

 function makeProvider(){
  const lt=configuredLtspiceExe();
  return Object.freeze({
   meta:Object.freeze({
    id:'ltspice-workspace',
    circuitId:'custom',
    title:'本机 LTspice .asc 工程',
    description:'运行受控工程目录内用户或 AI 编辑的 LTspice .asc 原理图，自动返回拓扑与全部测点波形。',
    kind:'circuit',
    available:Boolean(lt.exe),
    availableReason:lt.reason??null,
    origin:'simulation',
    engine:'Analog Devices LTspice / Workspace ASC',
    axis:{kind:'time',unit:'s'},
    timeUnit:'s',
    displayTimeUnit:'ms',
    channels:Object.freeze([{id:'v',label:'测点',unit:'V'}]),
    dynamicChannels:true,
    updateMode:'after-complete',
    parameterized:true
   }),
   prepare(params){
    if(!params||typeof params.file!=='string')throw fault(400,'INVALID_PARAMS','请先指定要仿真的 .asc 文件');
    const info=resolveExistingAsc(params.file);
    const bytes=readFileSync(info.absPath);
    checkAscSafety(bytes);
    const pltText=readSiblingPlt(info.absPath,info.realRoot);
    const rendered=renderAscSchematic(bytes,{extraSymDirs:[info.realRoot],pltText,title:info.file,sourceHash:sha(bytes)});
    return {file:info.file,absPath:info.absPath,realRoot:info.realRoot,ascBytes:bytes,ascHash:sha(bytes),
     defaultProbes:rendered.defaultProbes,nets:rendered.nets};
   },
   async run({emit,setMetadata,signal,prepared}){
    const liveLt=configuredLtspiceExe();
    if(!liveLt.exe)throw fault(409,'LTSPICE_NOT_AVAILABLE',liveLt.reason);
    const dir=await mkdtemp(join(tmpdir(),'cogboard-ltws-'));
    let parsed,receipt;
    try{
     const base='workspace',ascPath=join(dir,base+'.asc'),netPath=join(dir,base+'.net');
     const startedAt=new Date().toISOString();
     await writeFile(ascPath,prepared.ascBytes,{flag:'wx'});
     // Copy any safe sibling .asy files from controlled directory (never escape)
     for(const f of readdirSync(prepared.realRoot)){
      if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}\.asy$/i.test(f))continue;
      const src=realpathSync(join(prepared.realRoot,f));
      if(src.startsWith(prepared.realRoot+sep)&&statSync(src).size<=LIMITS.deckBytes){
       await writeFile(join(dir,f),await readFile(src),{flag:'wx'}).catch(()=>{});
      }
     }
     await runProcess(liveLt.exe,['-netlist',ascPath],{signal,cwd:dir,files:{[base+'.net']:LIMITS.deckBytes}});
     const netBytes=checkedNetlist(await boundedFile(netPath,LIMITS.deckBytes,'生成网表'));
     await runProcess(liveLt.exe,['-b','-ascii',netPath],{signal,cwd:dir,
      files:{[base+'.raw']:LIMITS.nativeBytes,[base+'.log']:LIMITS.logBytes}});
     const rawBytes=await boundedFile(join(dir,base+'.raw'),LIMITS.nativeBytes,'ASCII RAW');
     const logBytes=await boundedFile(join(dir,base+'.log'),LIMITS.logBytes,'LOG');
     parsed=parseLtspiceGenericBatch(rawBytes,{maxPoints:1200,maxChannels:16});
     const logged=parseLtspiceGenericLog(logBytes,netBytes);
     // Map default probes (.plt or .save) to parsed channel IDs
     const bySpice=new Map(parsed.channels.map(c=>[c.spice.toLowerCase(),c.id]));
     let defaultProbes=(prepared.defaultProbes??[]).map(p=>bySpice.get(p.toLowerCase())).filter(Boolean);
     if(!defaultProbes.length){
      const voltChs=parsed.channels.filter(c=>c.unit==='V').slice(0,3).map(c=>c.id);
      defaultProbes=voltChs.length?voltChs:parsed.channels.slice(0,2).map(c=>c.id);
     }
     setMetadata?.({channels:parsed.channels,axis:parsed.result.axis,defaultProbes});
     receipt={...parsed.result,...logged,scenarioId:'custom',sourceId:'ltspice-workspace',
      templateVersion:'workspace-asc-1',startedAt,recordedAt:new Date().toISOString(),
      engineOrigin:'LTspice',templateHash:prepared.ascHash,netlistHash:sha(netBytes),rawHash:sha(rawBytes),
      effectiveParams:{file:prepared.file},channels:parsed.channels,defaultProbes,
      analysisSettings:{kind:parsed.result.analysis,start:parsed.result.start,end:parsed.result.end}};
    }catch(error){
     if(error?.publicMessage)throw error;
     if(error?.code?.startsWith('LTSPICE'))throw fault(500,error.code,error.message);
     throw fault(500,'LTSPICE_IO','本机 .asc 仿真失败；未采用部分结果');
    }finally{
     await rm(dir,{recursive:true,force:true,maxRetries:2,retryDelay:100}).catch(()=>{});
    }
    for(const point of parsed.points){
     if(signal?.aborted)throw fault(499,'CANCELLED','仿真已取消');
     emit(point);
    }
    return receipt;
   }
  });
 }

 return Object.freeze({
  root,
  listFiles,
  readWorkspaceSchematic,
  readBuiltinSchematic,
  createFile,
  forkBuiltin,
  openInLtspice,
  watchFile,
  makeProvider
 });
}
