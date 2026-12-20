// Visible UI, ordinary mouse and keyboard, no injected document writes.
import {suite,rect,center,sha,root} from '../testsInk/gesture-kit.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
process.env.MB_INK_QA_OUT=process.env.MB_ATG_QA_OUT||join(root,'evidenceATG')
const qa=await suite('cross-modal')
const {click,open,key,read,state,shot,pen,mouse,lasso,saved,box,out}=qa
const status=async(id)=>{const node=(await state()).nodes.find(n=>n.id===id);assert(node,id);return node.value}
const dom=id=>'.node[data-id="'+id+'"]'
const item=(id,sel)=>qa.use().locator(dom(id)+' '+sel)
async function setDomain(id,value){
 const input=item(id,'[data-atg=domain]')
 await input.fill(String(value));await input.press('Enter')
 await saved()
}
let original,candidate,exported,snap,strokeHash
const answer='先猜：改变档数不该挪动三个点。'
try{
 await qa.run('B04-attach-independent',async()=>{
  const p=await open({width:1920,height:1080,persistent:'learner-a',hasTouch:false})
  // Replay the exact historical source board from the handoff, not a
  // synthetic conversion; the default course now has native teaching objects.
  await click('#docs')
  const chooser=p.waitForEvent('filechooser')
  await click('#pop #import')
  await (await chooser).setFiles(join(root,'testsATG','fixtures','atg05-v141.json'))
  await p.waitForFunction(()=>window.mathboard.read().study?.key==='ATG-05')
  await saved()
  await click('#atg-nav [data-action=toggle]')
  await p.locator('[data-answer=initial]').fill(answer)
  await click('#atg-study [data-action=hint]')
  await click('#atg-study .st-steps [data-step="1"]')
  assert.equal((await read()).study.initial,answer)
  await click('#atg-study [data-action=experiment]')
  const b=await box(dom('scratch'))
  const x=b.x+b.width*.18,y=b.y+b.height*.5
  await pen()
  // A hand-drawn "?" and dot, then lasso and attach to the constraint.
  await mouse([[x-14,y-6],[x-10,y-12],[x,y-13],[x+7,y-6],[x+5,y-1],[x-2,y+4],[x-3,y+9]],5)
  await mouse([[x-3,y+15],[x-3,y+16]],1)
  await lasso(rect(x-24,y-21,48,44))
  assert.equal((await state()).ink.selectionCount,2)
  await click('#ink-attach')
  await p.mouse.click(...center(await box(dom('sw')+' .node-title')))
  await click('#ink-exit');await saved()
  original=await read()
  assert.equal(original.ink.strokes.length,2)
  assert(original.ink.strokes.every(s=>s.attachment?.targetId==='sw'))
  strokeHash=sha(original.ink.strokes.map(s=>s.points))
  await shot('01-two-strokes-and-prediction')
  await item('table','[data-atg=candidate]').click()
  candidate=(await read()).nodes.at(-1)
  assert.match(candidate.name,/独立候选/);assert.equal(candidate.tool,'T1')
  assert.equal((await status(candidate.id)).nonzero,2)
  assert(!(await read()).edges.some(e=>e.to.startsWith(candidate.id+'.')))
  await click('#fit')
  await setDomain('sw',4)
  assert.equal((await status('table')).nonzero,4)
  assert.equal((await status(candidate.id)).nonzero,2)
  assert.equal((await status('plot')).cost,3)
  const current=await read()
  assert.equal(sha(current.ink.strokes.map(s=>s.points)),strokeHash)
  assert(current.ink.strokes.every(s=>s.attachment.review))
  assert.equal(current.study.initial,answer)
  await p.locator('#toast').waitFor({state:'hidden'})
  await shot('02-live-four-candidate-two')
  return {initialStrokeHash:strokeHash,after:sha(current.ink.strokes.map(s=>s.points)),review:current.ink.strokes.map(s=>s.attachment.review),live:4,independent:2,answer:current.study.initial}
 })
 await qa.run('B04-duplicate-and-png',async()=>{
  const p=qa.use()
  // Park the independent candidate beside the main row before duplicating.
  const [cx,cy]=center(await box(dom(candidate.id)+' .node-title'))
  const [sx,sy]=center(await box(dom('plot')+' .node-title'))
  const width=(await box(dom('plot'))).width
  await mouse([[cx,cy],[Math.min(1890,sx+width+55),sy]],7)
  await click('#fit')
  await item('sw','.node-title').click()
  for(const id of ['table','plot'])await item(id,'.node-title').click({modifiers:['Shift']})
  assert.deepEqual(new Set((await read()).selection),new Set(['sw','table','plot']))
  await key('Control+d')
  const dup=await read(),selection=dup.selection
  assert.equal(selection.length,3)
  const copied=tool=>dup.nodes.find(n=>selection.includes(n.id)&&n.tool===tool).id
  const sw=copied('T2'),table=copied('T1'),plot=copied('T4')
  assert.equal(dup.edges.filter(e=>e.from.startsWith(sw+'.')&&[table,plot].includes(e.to.split('.')[0])).length,2)
  assert.equal(dup.ink.strokes.filter(s=>s.attachment?.targetId===sw).length,2)
  // Move the copied set aside via keyboard while it is still selected.
  for(let i=0;i<50;i++)await key('Shift+ArrowDown')
  await click('#fit')
  await setDomain(sw,3)
  const readings=[]
  for(const id of ['table',table,candidate.id])readings.push((await status(id)).nonzero)
  assert.deepEqual(readings,[4,3,2])
  assert.equal((await status('plot')).cost,3)
  assert(Math.abs((await status(plot)).cost-1.5*Math.log2(3))<1e-10)
  assert.equal(sha((await read()).ink.strokes.slice(0,2).map(s=>s.points)),strokeHash)
  await p.locator('#toast').waitFor({state:'hidden'})
  await shot('03-independent-duplicate')
  await click('#docs')
  const [png]=await Promise.all([p.waitForEvent('download'),click('#pop #pngSelection')])
  const buf=await readFile(await png.path())
  assert.equal(buf.subarray(1,4).toString(),'PNG')
  assert(buf.length>4000)
  await writeFile(join(out,'04-selected-tool-and-ink.png'),buf)
  await click('#docs')
  const [json]=await Promise.all([p.waitForEvent('download'),click('#pop #export')])
  exported=JSON.parse(await readFile(await json.path(),'utf-8'))
  snap=await state()
  assert.deepEqual(exported,await read())
  await saved()
  return {liveCopySnapshot:readings,edgeCount:dup.edges.length,strokes:dup.ink.strokes.length,
   selection:exported.selection,png:{bytes:buf.length,width:buf.readUInt32BE(16),height:buf.readUInt32BE(20),sha256:sha(buf)}}
 })
 await qa.run('B02-second-profile',async()=>{
  const p=await open({width:1920,height:1080,persistent:'learner-b',hasTouch:false})
  assert.equal((await read()).nodes.length,0)
  await p.locator('#jsonFile').setInputFiles({name:'shared.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(exported))})
  await p.waitForFunction(()=>window.mathboard.read().study?.key==='ATG-05')
  await saved()
  const restored=await read(),state2=await state()
  assert.notEqual(restored.docId,exported.docId)
  assert.deepEqual({...restored,docId:exported.docId},exported)
  assert.deepEqual(state2.nodes,snap.nodes);assert.deepEqual(state2.dependencies,snap.dependencies)
  assert.equal(await p.locator('[data-answer=initial]').inputValue(),answer)
  assert.equal(await p.locator('[data-step="1"]').first().getAttribute('aria-pressed'),'true')
  assert.equal(restored.study.hints,1)
  assert.equal(restored.ink.strokes.length,4)
  assert(!('study' in state2))
  await p.reload();await qa.ready()
  assert.deepEqual(await read(),restored)
  await shot('05-new-profile-import-reload')
  return {selected:restored.selection,dependencies:restored.edges.length,ink:restored.ink.strokes.length,
    step:restored.study.step,hints:restored.study.hints,answer:restored.study.initial,
    nodeHashes:[sha(state2.nodes),sha(snap.nodes)],docIdChanged:true}
 })
}finally{
 await qa.finish()
 if(!qa.report.passed)process.exitCode=1
}
