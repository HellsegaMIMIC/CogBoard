import {readFileSync,realpathSync,existsSync} from 'node:fs'
import {connect} from 'node:net'
import {join,isAbsolute,resolve,dirname,relative,sep} from 'node:path'

const app=join(import.meta.dirname,'app')
const version=JSON.parse(readFileSync(join(app,'package.json'),'utf8')).version
const stopFile=join(app,'.runtime','stop.json')
const tokenOK=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)
const candidateRoot=realpathSync(import.meta.dirname)
export const reservedPorts=[4317,4318,4319,4320,4386]
function normalizedPath(path){
 const target=resolve(path)
 if(existsSync(target))return realpathSync(target)
 const parent=dirname(target)
 if(parent===target)return target
 return join(normalizedPath(parent),relative(parent,target))
}
export function launchSettings(env=process.env){
 const promoted=env.MB_DESKTOP_PROMOTED==='1'
 const raw=env.MB_TRIAL_PORT||'4387'
 const port=Number(raw)
 const blocked=promoted?[4317,4318,4319,4386]:reservedPorts
 if(!/^[1-9]\d{3,4}$/.test(raw)||port<1024||port>65535||blocked.includes(port))
  throw Error(promoted?'MB_TRIAL_PORT 应为 1024–65535 的整数，不能占用保留端口 4317–4319 和 4386。':'MB_TRIAL_PORT 应为 1024–65535 的整数，不能占用日用端口 4317–4320 和 4386。')
 const profileInput=env.MB_TRIAL_PROFILE||join(candidateRoot,'.external-preview-profile')
 if(!isAbsolute(profileInput)||/[\u0000-\u001f]/.test(profileInput))
  throw Error('MB_TRIAL_PROFILE 必须是独立浏览器配置路径的绝对路径。')
 const profile=normalizedPath(profileInput)
 if(promoted){
  if(process.platform==='win32'&&env.LOCALAPPDATA){
   const key=s=>normalizedPath(s).replace(/\\/g,'/').toLowerCase()
   const chromeDefault=key(join(env.LOCALAPPDATA,'Google','Chrome','User Data'))
   const requested=key(profile)
   if(requested===chromeDefault||requested.startsWith(chromeDefault+'/')||chromeDefault.startsWith(requested+'/'))
    throw Error('独立浏览器配置不能与 Chrome 日常配置重叠。')
  }
 }else{
  const inside=relative(candidateRoot,profile)
  if(!inside||inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside))
   throw Error('独立浏览器配置必须在候选目录内（不能指向其本身、外部目录或外部符号链接）。')
 }
 if(profile===app||profile.startsWith(app+sep))
  throw Error('独立浏览器配置不能放入应用源码目录。')
 return {app,version,url:'http://127.0.0.1:'+port+'/',port,profile,isolated:!promoted}
}
function localPort(port){
 return new Promise(resolve=>{
  const socket=connect({host:'127.0.0.1',port});const done=v=>{socket.destroy();resolve(v)}
  socket.once('connect',()=>done('open'));socket.once('error',e=>done(e.code==='ECONNREFUSED'?'free':'unknown'));socket.setTimeout(1200,()=>done('unknown'))
 })
}
export async function managedState(){
 const {port,url}=launchSettings()
 let managed=null
 try{managed=JSON.parse(readFileSync(stopFile,'utf8'))}catch(e){if(e.code!=='ENOENT')return 'unknown'}
 async function owns(at){
  if(!managed||managed.port!==at||!tokenOK(managed.token))return false
  const reply=await fetch('http://127.0.0.1:'+at+'/local/managed',{
   method:'POST',headers:{'X-MB-Stop':managed.token},signal:AbortSignal.timeout(1200),redirect:'error'
  }).catch(()=>null)
  return reply?.ok&&(await reply.json().catch(()=>null))?.version===version
 }
 if(Number.isInteger(managed?.port)&&managed.port>=1024&&managed.port<=65535&&managed.port!==port&&await owns(managed.port))return 'differentPort'
 const probe=await localPort(port)
 if(probe!=='open')return probe
 if(await owns(port)){
  const r=await fetch(url,{signal:AbortSignal.timeout(1500),redirect:'error'}).catch(()=>null)
  if(r?.ok&&(await r.text()).includes('name="mathboard-build" content="'+version+'"'))return 'owned'
  return 'unknown'
 }
 return 'foreign'
}
