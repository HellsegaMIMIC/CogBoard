// This host only runs explicitly enabled, fixed, local LTspice. Saved old
// circuit results are display data, never an implicit alternate solver.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,statSync} from 'node:fs';
import {mkdtemp,writeFile,open,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,isAbsolute,join} from 'node:path';

import {ltspiceCircuitTemplates} from './external-assets/ltspice-templates.mjs';
import {parseLtspiceBatch,parseLtspiceLog} from './external-assets/ltspice-ascii.mjs';
import {checkAscSafety} from './external-assets/ltspice-schematic-svg.mjs';

const LIMITS=Object.freeze({workerBytes:65536,nativeBytes:8*1024*1024,logBytes:1024*1024,deckBytes:256*1024,maxSamples:4096,ltMs:18000});
export const providerLimits=LIMITS;
const fault=(code,message)=>Object.assign(new Error(message),{code,publicMessage:message});
const cancel=()=>fault('CANCELLED','仿真已取消；不采用部分结果');
const running=s=>{if(s?.aborted)throw cancel()};
const sha=b=>createHash('sha256').update(b).digest('hex');

function childEnvironment(privateDir,preserveProfile=false){
 const env={LANG:'C'};
 for(const key of ['SystemRoot','WINDIR'])if(process.env[key])env[key]=process.env[key];
 // LTspice 26 on Windows reads its own installed libraries in AppData.
 if(preserveProfile)for(const key of ['APPDATA','LOCALAPPDATA','USERPROFILE','ProgramData'])
  if(process.env[key])env[key]=process.env[key];
 for(const key of ['TEMP','TMP','TMPDIR'])env[key]=privateDir;
 return env;
}

function fixedProcess(exe,args,{signal,cwd,timeoutMs=LIMITS.ltMs,files={},preserveProfile=false}){
 running(signal);
 return new Promise((resolve,reject)=>{
  let child,failure,seen=0,done=false,timer,monitor,checking=false;
  const abort=()=>stop(cancel());
  function stop(err){
   failure??=err;
   if(child?.pid&&!done)try{child.kill('SIGKILL')}catch{}
  }
  function finish(exit){
   if(done)return;
   done=true;clearTimeout(timer);clearInterval(monitor);signal?.removeEventListener('abort',abort);
   if(failure)reject(failure);
   else if(exit!==0)reject(fault('LTSPICE_ENGINE_EXIT','LTspice 未正常退出；未采用部分结果'));
   else resolve();
  }
  try{
   child=spawn(exe,args,{cwd,env:childEnvironment(cwd,preserveProfile),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  }catch{finish(-1);return}
  child.once('error',()=>stop(fault('LTSPICE_NOT_AVAILABLE','本机 LTspice 无法启动')));
  child.once('close',finish);
  for(const out of [child.stdout,child.stderr])out.on('data',b=>{
   seen+=b.byteLength;
   if(seen>LIMITS.workerBytes)stop(fault('LTSPICE_OUTPUT_SIZE','LTspice 进程输出超限'));
  });
  monitor=setInterval(async()=>{
   if(checking||done)return;
   checking=true;
   try{
    for(const [name,limit] of Object.entries(files)){
     const info=await stat(join(cwd,name)).catch(()=>null);
     if(!done&&info&&(!info.isFile()||info.size>limit))stop(fault('LTSPICE_OUTPUT_SIZE','LTspice 文件输出超限'));
    }
   }finally{checking=false}
  },100);
  timer=setTimeout(()=>stop(fault('LTSPICE_TIMEOUT','LTspice 超时；未采用部分结果')),timeoutMs);
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
 });
}
const WINDOWS_EXES=new Set(['ltspice.exe','xviix64.exe','xviix86.exe','ltspicexvii.exe']);
function configuredLtspice(){
 if(process.env.MB_EXTERNAL_LTSPICE_ENABLE!=='1')return {reason:'未启用本机 LTspice；仅可查看已保存快照'};
 if(process.platform!=='win32')return {reason:'本机适配尚需 Windows LTspice；仅可查看已保存快照'};
 const exe=process.env.MB_EXTERNAL_LTSPICE_EXE;
 if(typeof exe==='string'&&/^[A-Za-z]:[\\/]/.test(exe)&&isAbsolute(exe)&&WINDOWS_EXES.has(basename(exe).toLowerCase())&&existsSync(exe)){
  try{if(statSync(exe).isFile())return {exe}}catch{}
 }
 return {reason:'未找到管理员配置的 LTspice；仅可查看已保存快照'};
}

async function boundedFile(path,limit,kind){
 let fd;try{fd=await open(path,'r')}catch{throw fault('LTSPICE_FILE_MISSING','LTspice 未生成完整的 '+kind)}
 try{
  const info=await fd.stat();
  if(!info.isFile()||!info.size||info.size>limit)throw fault('LTSPICE_OUTPUT_SIZE','LTspice '+kind+' 为空或超限');
  const b=Buffer.alloc(info.size);
  let i=0;
  while(i<b.length){
   const {bytesRead}=await fd.read(b,i,b.length-i,i);
   if(!bytesRead)throw fault('LTSPICE_OUTPUT_SIZE','LTspice '+kind+' 尚未完整写入');
   i+=bytesRead;
  }
  if((await fd.stat()).size!==info.size)throw fault('LTSPICE_OUTPUT_SIZE','LTspice '+kind+' 内容仍在变化');
  return b;
 }finally{await fd.close()}
}

function checkedDeck(input){
 const bytes=typeof input==='string'?Buffer.from(input,'utf8'):input;
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMITS.deckBytes)
  throw fault('LTSPICE_TEMPLATE','已登记模板的网表长度无效');
 const s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(/\x00|^\s*\.(?:inc(?:lude)?|lib|load(?:bias)?|shell|exec|write|savebias|wave|hdl|osdi)\b/im.test(s)||
     !/^\s*\.end\s*$/im.test(s))
  throw fault('LTSPICE_TEMPLATE','此登记模板不符合本机批处理限制');
 return bytes;
}
function ltspiceTemplateProvider({exe,reason},tpl){
 // Reading provider metadata does not spawn, create a task or load saved user data.
 const analysis=tpl.analysis??{kind:'transient'},ac=analysis.kind==='ac';
 return Object.freeze({
  meta:Object.freeze({
   id:tpl.id,circuitId:tpl.circuitId??null,title:tpl.title,description:tpl.description,kind:'circuit',available:Boolean(exe),
   availableReason:reason??null,origin:'simulation',engine:'Analog Devices LTspice / ASCII RAW',
   axis:ac?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'},
   timeUnit:ac?'Hz':'s',displayTimeUnit:ac?'MHz':'ms',
   channels:Object.freeze(tpl.channels.map(c=>Object.freeze({...c}))),
   defaultProbes:Object.freeze([...(tpl.defaultProbes??tpl.channels.map(c=>c.id))]),
   topology:tpl.topology??null,updateMode:'after-complete',parameterized:Boolean(Object.keys(tpl.params??{}).length)
  }),
  prepare(params){
   try{return tpl.build(params)}catch(e){
    // Only template validators can opt into detailed, already sanitized messages.
    throw fault('INVALID_PARAMS',typeof e?.publicMessage==='string'?e.publicMessage.slice(0,160):'仿真参数不在此案例允许的范围内');
   }
  },
  async run({emit,signal,params,prepared}){
   running(signal);
   if(!exe)throw fault('LTSPICE_NOT_AVAILABLE',reason);
   const build=prepared??tpl.build(params);
   const expected=build.analysis??tpl.analysis??{kind:'transient',start:0,end:build.duration};
   const dir=await mkdtemp(join(tmpdir(),'cogboard-ltspice-'));
   let parsed,receipt;
   try{
    const base='course', isAsc=build.source?.type==='asc';
    const deckPath=join(dir,base+(isAsc?'.net':'.cir'));
    let templateHash,netlistHash;
    const startedAt=new Date().toISOString();
    if(isAsc){
     const a=join(dir,base+'.asc'),data=typeof build.source.text==='string'?Buffer.from(build.source.text,'utf8'):build.source.text;
     if(!(data instanceof Uint8Array)||!data.length||data.length>LIMITS.deckBytes||sha(data)!==build.source.sha256)
      throw fault('LTSPICE_TEMPLATE','登记原理图与已审源文件不一致');
     checkAscSafety(data);
     templateHash=sha(data);
     await writeFile(a,data,{flag:'wx'});
     // Flags match the supplied original Windows 26.1.1 reference run.
     await fixedProcess(exe,['-netlist',a],{signal,cwd:dir,preserveProfile:true,files:{[base+'.net']:LIMITS.deckBytes}});
     netlistHash=sha(checkedDeck(await boundedFile(deckPath,LIMITS.deckBytes,'生成网表')));
    }else{
     const deck=checkedDeck(build.netlist);
     netlistHash=sha(deck);templateHash=build.source?.sha256??netlistHash;
     await writeFile(deckPath,deck,{flag:'wx'});
    }
    running(signal);
    await fixedProcess(exe,['-b','-ascii',deckPath],{signal,cwd:dir,preserveProfile:true,
     files:{[base+'.raw']:LIMITS.nativeBytes,[base+'.log']:LIMITS.logBytes}});
    running(signal);
    const raw=await boundedFile(join(dir,base+'.raw'),LIMITS.nativeBytes,'ASCII RAW');
    const log=await boundedFile(join(dir,base+'.log'),LIMITS.logBytes,'LOG');
    parsed=parseLtspiceBatch(raw,{channelMap:tpl.channelMap,channels:tpl.channels,analysis:expected,maxPoints:expected.kind==='ac'?LIMITS.maxSamples:1200});
    receipt={...parsed.result,...parseLtspiceLog(log,build.measurements??{}),scenarioId:tpl.circuitId??tpl.id,
     sourceId:tpl.id,templateVersion:String(build.templateVersion??tpl.version??1),startedAt,recordedAt:new Date().toISOString(),
     engineOrigin:'LTspice',templateHash,netlistHash,rawHash:sha(raw),effectiveParams:build.effectiveParams??{},
     ...(build.derivedParams?{derivedParams:build.derivedParams}:{}),analysisSettings:expected};
   }catch(error){
    if(error?.publicMessage)throw error;
    if(error?.code?.startsWith('LTSPICE'))throw fault(error.code,error.message);
    throw fault('LTSPICE_IO','本机仿真文件不可用；未采用部分结果');
   }finally{await rm(dir,{recursive:true,force:true,maxRetries:2,retryDelay:100}).catch(()=>{})}
   // Emit only after complete file, exact endpoints, every channel and log validated.
   running(signal);
   for(const point of parsed.points){running(signal);emit(point)}
   return receipt;
  }
 });
}
const ltspice=configuredLtspice();
export const externalSources=Object.freeze(Object.assign(Object.create(null),
 Object.fromEntries(ltspiceCircuitTemplates.map(tpl=>[tpl.id,ltspiceTemplateProvider(ltspice,tpl)]))));
