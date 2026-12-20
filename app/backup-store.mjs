// Local, portable board copies only. Never archive IndexedDB rows, AI receipts or session keys.
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readdir,open,rename,unlink,lstat,readFile} from 'node:fs/promises'
import {join,isAbsolute} from 'node:path'

export const backupLimit=30_000_000
const keep=10
const digest=data=>createHash('sha256').update(data).digest('hex')
const tag=id=>digest(id).slice(0,24)
const filename=/^(\d{13})_([a-f0-9]{24})_([AM])_([a-f0-9]{64})_(.+)\.json$/u
const fields=new Set(['schemaVersion','docId','title','revision','nodes','edges','selection','viewport','ink','study'])
const error=(message,status=400)=>Object.assign(Error(message),{status})
const plainTitle=s=>Array.from(s.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_')).slice(0,32).join('')||'未命名'
function sceneData(s){
 if(!s||![1,2].includes(s.schemaVersion)||typeof s.docId!=='string'||!/^[\w-]{1,70}$/.test(s.docId)||
   typeof s.title!=='string'||s.title.length>100||!Array.isArray(s.nodes)||!Array.isArray(s.edges)||
   !Number.isSafeInteger(s.revision)||s.revision<0||Object.keys(s).some(k=>!fields.has(k)))throw error('白板数据格式不完整')
 const body=JSON.stringify(s)
 if(Buffer.byteLength(body)>backupLimit)throw error('单张白板超过 30 MB，请单独导出',413)
 return body
}
async function inventory(folder){
 const entries=await readdir(folder,{withFileTypes:true})
 return entries.flatMap(file=>{
  const match=file.isFile()&&filename.exec(file.name)
  if(!match)return []
  const [,stamp,board,kind,hash,title]=match
  return [{key:stamp+'-'+hash,time:Number(stamp),board,manual:kind==='M',hash,title,file:file.name}]
 }).sort((a,b)=>b.time-a.time)
}
async function verified(folder,item){
 const path=join(folder,item.file)
 const stat=await lstat(path)
 if(!stat.isFile()||stat.size>backupLimit)throw error('备份文件无效',409)
 const raw=await readFile(path)
 if(digest(raw)!==item.hash)throw error('备份文件已更改或损坏，请选择其他版本',409)
 return raw
}
export function createBackupStore(root){
 if(!isAbsolute(root))throw Error('备份目录须为绝对路径')
 // Serialize across tabs. Client supplies only an opaque vault key and a version ID, never a path.
 let pending=Promise.resolve()
 async function handle(vault,action,data){
  if(typeof vault!=='string'||!/^[a-f0-9]{64}$/.test(vault))throw error('资料库标识无效',403)
  const folder=join(root,tag(vault))
  await mkdir(folder,{recursive:true,mode:0o700})
  if(!(await lstat(folder)).isDirectory())throw error('无法访问备份目录',503)
  const rows=await inventory(folder)
  if(action==='list'){
   if(typeof data?.docId!=='string')throw error('未指定白板')
   const current=tag(data.docId)
   return {folder,keep,items:rows.map(({key,time,manual,title,board})=>({key,time,manual,title,current:current===board}))}
  }
  if(action==='restore'){
   const item=rows.find(r=>r.key===data?.key)
   if(!item)throw error('此版本已不在目录中',404)
   return {scene:JSON.parse((await verified(folder,item)).toString('utf8'))}
  }
  if(action!=='save'&&action!=='pin')throw error('未知备份操作',404)
  const raw=sceneData(data),hash=digest(raw),board=tag(data.docId),manual=action==='pin'
  const existing=rows.filter(r=>r.board===board)
  const latest=existing[0]
  if(latest?.hash===hash&&(!manual||latest.manual)){
   try{await verified(folder,latest);return {time:latest.time,unchanged:true}}
   catch(e){if(e.status!==409)throw e} // keep damaged copy for inspection
  }
  const time=Math.max(Date.now(),(rows[0]?.time??0)+1)
  const target=join(folder,[time,board,manual?'M':'A',hash,plainTitle(data.title)].join('_')+'.json')
  const tmp=join(folder,'.'+randomUUID()+'.tmp')
  const f=await open(tmp,'wx',0o600)
  try{
   try{await f.writeFile(raw);await f.sync()}finally{await f.close()}
   await rename(tmp,target)
  }catch(e){await unlink(tmp).catch(()=>{});throw e}
  // Rotate only intact automatic files of this document, after the replacement is durable.
  if(!manual)for(const old of existing.filter(r=>!r.manual).slice(keep-1)){
   try{await verified(folder,old);await unlink(join(folder,old.file))}
   catch{/* Preserve changed, inaccessible and foreign files. */}
  }
  return {time,unchanged:false}
 }
 return (vault,action,data)=>{
  const job=pending.then(()=>handle(vault,action,data))
  pending=job.catch(()=>{})
  return job
 }
}
