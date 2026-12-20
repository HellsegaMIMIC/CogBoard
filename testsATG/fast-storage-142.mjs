import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sandbox} from './ready142.mjs'
const out=process.argv[2]||join(import.meta.dirname,'..','evidence142','storage')
await mkdir(out,{recursive:true})
const {browser,url,close}=await sandbox()
const report={browser:browser.version(),origin:url,committedThenReload:[],rapidReload:[],switchThenCommit:[],errors:[],dialogEvents:[]}
try{
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 page.on('pageerror',e=>report.errors.push(e.message))
 // A real unsaved warning is accepted only for the dedicated reload test.
 page.on('dialog',async d=>{report.dialogEvents.push(d.type());await d.accept()})
 await page.goto(url)
 const read=()=>page.evaluate(()=>mathboard.read())
 const ready=()=>page.waitForFunction(()=>!!window.mathboard?.read && document.getElementById('status').dataset.state==='ok')
 const persisted=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
   const r=indexedDB.open('mathboard-local-atg-v2',1)
   r.onerror=()=>reject(r.error)
   r.onsuccess=()=>{
    const t=r.result.transaction(['session','boards'])
    const last=t.objectStore('session').get('last')
    last.onsuccess=()=>{
     const row=t.objectStore('boards').get(last.result.boardId)
     row.onsuccess=()=>resolve({pointer:last.result,board:row.result.scene})
    }
    t.oncomplete=()=>r.result.close()
   }
 }))
 const docMenu=async sel=>{await page.locator('#docs').click();await page.locator('#pop '+sel).click()}
 const rename=async value=>{const title=page.locator('#title');await title.fill(value);await title.press('Enter')}
 const waitDoc=async id=>{await page.waitForFunction(x=>window.mathboard?.read().docId===x,id);await ready()}
 await ready()
 await rename('保存核验 A');await ready();const a=(await read()).docId
 await docMenu('#new')
 await page.waitForFunction(id=>window.mathboard.read().docId!==id,a)
 await ready()
 await rename('保存核验 B');await ready();const b=(await read()).docId
 const switchViaMenu=async id=>{await docMenu('#openBoards');await page.locator('#pop [data-doc="'+id+'"]').click()}
 for(let i=0;i<20;i++){
  const title='操作后提交 '+i
  const start=(await read()).revision
  await rename(title)
  await page.waitForFunction(v=>mathboard.read().revision>v && document.getElementById('status').dataset.state==='ok',start)
  const before=await persisted();assert.equal(before.board.title,title)
  await page.reload();await ready()
  const after=await read()
  assert.equal(after.docId,b);assert.equal(after.title,title);assert.equal(after.revision,before.pointer.revision)
  report.committedThenReload.push({i,doc:after.docId,revision:after.revision})
 }
 for(let i=0;i<20;i++){
  const old=(await read()).docId,target=old===a?b:a
  await switchViaMenu(target)
  // No sleeps or storage assumptions: reload even if transaction isn't done yet.
  await page.reload();await ready()
  const live=await read(),persist=await persisted()
  assert.ok([old,target].includes(live.docId))
  assert.equal(live.docId,persist.pointer.boardId)
  assert.equal(live.title,persist.board.title)
  assert.equal(live.revision,persist.pointer.revision)
  report.rapidReload.push({i,target,reopened:live.docId,revision:live.revision})
 }
 for(let i=0;i<20;i++){
  const target=(await read()).docId===a?b:a
  await page.evaluate(()=>{window.commitTrace=[];window.addEventListener('mathboard:committed',e=>window.commitTrace.push(e.detail),{once:true})})
  await switchViaMenu(target);await waitDoc(target)
  const after=await read(),persist=await persisted(), trace=await page.evaluate(()=>window.commitTrace)
  assert.ok(trace.some(x=>x.docId===target&&x.revision===after.revision))
  assert.equal(persist.pointer.boardId,target)
  report.switchThenCommit.push({i,after:after.docId,trace})
 }
 assert.deepEqual(report.errors,[])
 await page.screenshot({path:join(out,'reopened.png')})
}finally{await writeFile(join(out,'results.json'),JSON.stringify(report,null,2));await close()}
console.log('20 committed reloads + 20 immediate refreshes + 20 sequential switches; no pointer to partial board.')
