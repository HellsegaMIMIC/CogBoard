import {backupScene,backupVault,readDoc} from './docs.js'

// Disk copies run separately from IndexedDB commits. They never acknowledge a save.
export function mountBackups({db,current,saveCurrent,restore,download}){
 const $=id=>document.getElementById(id)
 const dialog=$('backups'),warn=$('backupWarning'),note=$('backupNote'),list=$('backupList')
 const enabled=globalThis.mathboardRuntimeSettings?.backups
 const unavailable=!db?'浏览器资料库不可用，请先导出 JSON。':enabled===false?'本次隔离会话未启用磁盘备份。':
   enabled===undefined?'本机服务还在运行旧版。请先导出 JSON，下次重启电脑并打开白板后会自动备份。':''
 const failures=new Map(),waiting=new Set(),saved=new Map()
 let vault,timer,retryTimer,writing=false,restoring=false,epoch=0,items=[]
 const describe=err=>err.name==='TimeoutError'?'备份服务超时，请稍后再试。':err.message
 function warning(){
  warn.hidden=(!unavailable||enabled===false)&&!failures.size
  warn.textContent=enabled===undefined?'备份待重启':'备份异常'
  warn.title=unavailable||failures.values().next().value||''
  if(failures.size&&!unavailable){
   retryTimer??=setTimeout(()=>{retryTimer=null;scan()},60000)
  }else{clearTimeout(retryTimer);retryTimer=null}
 }
 function message(text,bad=false){
  note.textContent=text
  note.dataset.error=String(bad)
 }
 async function request(action,data){
  if(unavailable)throw Error(unavailable)
  vault??=await backupVault(db)
  const response=await fetch('/backups/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json','X-MathBoard-Client':'1','X-CogBoard-Vault':vault},
   body:JSON.stringify(data),signal:AbortSignal.timeout(30000)})
  const result=await response.json()
  if(!response.ok||!result.ok)throw Error(result.error||'备份服务不可用')
  return result
 }
 async function copy(id,manual=false){
  const scene=await backupScene(db,id)
  if(!scene)throw Error('未找到已保存的白板')
  if(!manual&&scene.title==='无标题白板'&&!scene.nodes.length&&!scene.edges.length&&!scene.ink?.strokes?.length&&!scene.study){
   failures.delete(id);warning();return
  }
  const result=await request(manual?'pin':'save',scene)
  saved.set(id,scene.revision)
  failures.delete(id)
  warning()
  return result
 }
 async function drain(){
  if(writing)return
  clearTimeout(timer);timer=null;writing=true
  try{
   // Take each committed board once. Group later edits into the next pass.
   const ids=[...waiting];waiting.clear()
   for(const id of ids){
    try{await copy(id)}catch(err){failures.set(id,describe(err));warning()}
   }
  }finally{
   writing=false
   if(dialog.open&&!restoring)refresh()
  }
 }
 function schedule(){
  timer??=setTimeout(()=>{timer=null;if(writing)schedule();else drain()},2000)
 }
 function queue(id,revision){
  if(revision!==undefined&&saved.get(id)===revision&&!failures.has(id))return
  waiting.add(id)
  schedule()
 }
 async function scan(){
  try{
   for(const row of await readDoc(db))queue(row.docId,row.revision)
   failures.delete('scan')
  }catch(err){failures.set('scan',describe(err))}
  warning()
 }
 function render(){
  const all=$('backupAll').checked
  list.replaceChildren()
  for(const item of items){
   if(!all&&!item.current)continue
   const row=document.createElement('li'),label=document.createElement('div')
   const title=document.createElement('strong'),detail=document.createElement('small'),btn=document.createElement('button')
   title.textContent=item.title
   detail.textContent=new Date(item.time).toLocaleString('zh-CN',{hour12:false})+(item.manual?'  ·  手动':'  ·  自动')
   btn.textContent='恢复为副本';btn.dataset.version=item.key
   btn.onclick=async()=>{
    const ticket=++epoch
    try{
     restoring=true;btn.disabled=true
     const {scene}=await request('restore',{key:item.key})
     if(!dialog.open||ticket!==epoch)return
     dialog.close()
     await restore(new Blob([JSON.stringify(scene)],{type:'application/json'}))
    }catch(err){message(describe(err),true)}
    finally{restoring=false;btn.disabled=false}
   }
   label.append(title,detail);row.append(label,btn);list.append(row)
  }
  if(!list.childElementCount)list.textContent=all?'暂无备份，可以从 JSON 文件恢复。':'暂无当前白板的备份。'
 }
 async function refresh(success=''){
  const ticket=++epoch
  try{
   const data=await request('list',{docId:current().docId})
   if(ticket!==epoch||!dialog.open)return
   items=data.items;render()
   $('backupFolder').textContent=data.folder
   const failed=failures.get(current().docId)||failures.values().next().value
   message(failed?'有白板未完成备份。'+failed:success||'每张白板保留最近 '+data.keep+' 份自动备份，手动备份长期保留。',!!failed)
  }catch(err){if(ticket===epoch)message(describe(err),true)}
 }
 $('backupAll').onchange=render
 $('backupClose').onclick=()=>dialog.close()
 $('backupExport').onclick=download
 $('backupFile').onchange=ev=>{
  const file=ev.target.files[0];ev.target.value=''
  if(file){dialog.close();restore(file)}
 }
 $('backupPin').onclick=async()=>{
  const btn=$('backupPin')
  try{
   btn.disabled=true
   const id=current().docId
   if(!await saveCurrent()||current().docId!==id)throw Error('请先完成当前白板的保存')
   await copy(id,true)
   if(failures.size)await scan()
   await refresh('已备份到本机，将长期保留。')
  }catch(err){message(describe(err),true)}
  finally{btn.disabled=false}
 }
 $('backupPin').disabled=!!unavailable
 warning()
 if(!unavailable){
  window.addEventListener('mathboard:committed',({detail})=>queue(detail.docId,detail.revision))
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&waiting.size)drain()})
  scan()
 }
 return {open(){
  $('backupAll').checked=false
  items=[];list.replaceChildren()
  message(unavailable||'正在查找本机备份…',!!unavailable)
  dialog.showModal()
  if(!unavailable){refresh();if(failures.size)scan()}
 }}
}
