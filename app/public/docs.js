// 1.4: copy on first write. Old versions cannot validate new nodes.
// Never put an ATG row in either older database, or
// advance its last-opened pointer. No server, downloaded copy, or token here.
export const serial = scene => JSON.stringify(scene)
const stores = ['boards', 'recent']
function open(name, names) {
  return new Promise((resolve,reject) => {
    const request=indexedDB.open(name,1)
    request.onupgradeneeded=()=>{
      for(const key of names) request.result.createObjectStore(key,{keyPath:'docId'})
    }
    request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(Error('资料库正被其他窗口占用。请导出当前白板并关闭其他窗口后重试'))
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>db.close()
      resolve(db)
    }
  })
}
export async function database() {
  const [old,ink,atg,atg2,current]=await Promise.all([
    open('mathboard-local-v12',stores),
    open('mathboard-local-ink-v1',[...stores,'legacy']),
    open('mathboard-local-atg-v1',[...stores,'legacy']),
    open('mathboard-local-atg-v2',[...stores,'legacy','session']),
    open('mathboard-local-arch-v1',[...stores,'legacy','session'])
  ])
  return {old,ink,atg,atg2,current,pending:new Map(),seen:new Map(),writer:crypto.randomUUID()}
}
function get(db,store,key){
  return new Promise((resolve,reject)=>{
    const table=db.transaction(store,'readonly').objectStore(store)
    const request=key===undefined?table.getAll():table.get(key)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function readDoc(db,key) {
  if(!db) throw Error('本机资料库不可用。请导出 JSON，再检查浏览器储存权限')
  if(!key) {
    const lists=await Promise.all([get(db.old,'recent'),get(db.ink,'recent'),get(db.atg,'recent'),get(db.atg2,'recent'),get(db.current,'recent')])
    return [...new Map(lists.flat().map(row=>[row.docId,row])).values()]
  }
  const ink=await get(db.current,'boards',key)
  if(ink) {
    db.seen.set(key,ink.scene.revision)
    return ink
  }
  const legacy=await get(db.atg2,'boards',key)??await get(db.atg,'boards',key)??await get(db.ink,'boards',key)??await get(db.old,'boards',key)
  if(legacy) {
    // Capture the exact pre-migration row, before validation can normalize it.
    // If backup + first write fail together, leave it staged for retry.
    db.pending.set(key,structuredClone(legacy))
  }
  return legacy?{...legacy,fromPreviousStore:true}:legacy
}
// Read-only study index; never advances a tab's conflict markers.
export async function readLastDoc(db) {
  const row=await get(db.current,'session','last')
  return row?.boardId??(await get(db.atg2,'session','last'))?.boardId??localStorage.getItem('mathboard.atg.v1.last')??localStorage.getItem('mathboard.ink.v1.last')??localStorage.getItem('mathboard.v12.last')
}
// Backup scans must never advance readDoc's conflict markers, stage migrations
// or expose the AI receipt cache. Use only the last committed scene.
export async function backupScene(db,docId){
  for(const source of [db.current,db.atg2,db.atg,db.ink,db.old]){
    const row=await get(source,'boards',docId)
    if(row)return row.scene
  }
}
export function backupVault(db){
  // Initialization is serialized by IndexedDB across all tabs for this origin.
  return new Promise((resolve,reject)=>{
    const tx=db.current.transaction('session','readwrite')
    const store=tx.objectStore('session'),req=store.get('backupVault')
    let key
    req.onsuccess=()=>{
      key=req.result?.key
      if(!key){
        key=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
        store.put({docId:'backupVault',key})
      }
    }
    tx.oncomplete=()=>resolve(key)
    tx.onabort=()=>reject(tx.error||Error('无法读取备份标识'))
  })
}
export async function readStudy(db){
  if(!db)return []
  const list=await readDoc(db)
  return list.filter(r=>r.study&&r.docId==='course-'+r.study.key)
    .sort((a,b)=>(b.time||0)-(a.time||0)).map(r=>r.study)
}
export function writeDoc(db,scene,receipts) {
  if(!db) throw Error('浏览器不支持本地资料库')
  const {docId,title,revision}=scene
  const base=db.seen.get(docId)
  let conflict=null
  const legacy=db.pending.get(docId)
  const tx=db.current.transaction(legacy?[...stores,'legacy','session']:[...stores,'session'],'readwrite',{durability:'strict'})
  return new Promise((resolve,reject)=>{
    tx.oncomplete=()=>{
      db.seen.set(docId,revision)
      if(legacy && db.pending.get(docId)===legacy) db.pending.delete(docId)
      resolve()
    }
    tx.onabort=()=>reject(conflict || tx.error || Error('事务未提交，已保留上次存档'))
    try {
      // The read and writes are ordered within one serializable transaction.
      // Queue all requests now: IDB captures the scene before another gesture.
      // A delayed save in THIS tab may follow another of its pending saves.
      // A different tab may only write against a revision that it has seen.
      const index=tx.objectStore('recent')
      const check=index.get(docId)
      check.onsuccess=()=>{
        const previous=check.result
        if(previous && previous.writer!==db.writer &&
           previous.revision!==undefined && previous.revision!==base) {
          conflict=Object.assign(Error('另一窗口已更新此白板，本次未覆盖。请先导出 JSON，再重新打开此页，将导出的文件导入为独立副本。'),{name:'BoardConflictError'})
          tx.abort()
        }
      }
      if(legacy) {
        // Two saves may overlap. add (not put) makes the original immutable.
        const add=tx.objectStore('legacy').add(legacy)
        add.onerror=event=>{
          if(add.error?.name==='ConstraintError') {
            event.preventDefault()
            event.stopPropagation()
          }
        }
      }
      // IDB takes the snapshot synchronously here; no per-sample writes.
      tx.objectStore('boards').put({docId,scene,receipts:[...receipts]})
      index.put({docId,title,time:Date.now(),count:scene.nodes.length,revision,writer:db.writer,...(scene.study?{study:scene.study}:{})})
      tx.objectStore('session').put({docId:'last',boardId:docId,revision})
    } catch(error) {
      try { tx.abort() } catch {}
      reject(error)
    }
  })
}
export async function downloadLegacy(db,docId){
  const row=await get(db.current,'legacy',docId) || db.pending.get(docId)
  if(!row) return false
  // Old scene only, never the MCP receipt cache. Reimport creates a new docId.
  download(new Blob([serial(row.scene)],{type:'application/json'}),row.scene.title+'-升级前原稿.json')
  return true
}
export async function deleteDoc(db,docId){
  if(!db||!docId) return false
  const removeFrom=(storeDb,storeNames)=>new Promise((resolve,reject)=>{
    const names=storeNames.filter(n=>storeDb.objectStoreNames.contains(n))
    if(!names.length) return resolve()
    const tx=storeDb.transaction(names,'readwrite')
    for(const n of names){
      const st=tx.objectStore(n)
      if(n==='session'){
        const req=st.get('last')
        req.onsuccess=()=>{ if(req.result?.boardId===docId) st.delete('last') }
      }else{
        st.delete(docId)
      }
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error||Error('删除失败'))
  })
  await Promise.all([
    removeFrom(db.current,['boards','recent','legacy','session']),
    removeFrom(db.atg2,['boards','recent','legacy','session']),
    removeFrom(db.atg,['boards','recent','legacy']),
    removeFrom(db.ink,['boards','recent','legacy']),
    removeFrom(db.old,['boards','recent'])
  ])
  db.seen.delete(docId)
  db.pending.delete(docId)
  return true
}
export function download(blob,name){
 const a=document.createElement('a')
 a.download=name.replace(/[<>:"/\\|?*]/g,'_')
 a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000)
}
