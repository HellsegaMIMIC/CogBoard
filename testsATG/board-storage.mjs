// Four clean large boards, four isolated learner submissions, each exported.
// No injection, no calls to mutate IDB, no pre-existing profile or credentials.
import {suite,sha,root} from '../testsInk/gesture-kit.mjs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
process.env.MB_INK_QA_OUT=process.env.MB_ATG_QA_OUT||join(root,'evidenceATG')
const qa=await suite('board-storage')
const {click,open,read,readSaved,state,shot,saved,box}=qa
const options={width:1440,height:900,hasTouch:false,persistent:'large-boards'}
const source=new Map(),downloads=new Map()
const names=['ATG-B1','ATG-B2','ATG-B3','ATG-B4']
const answers=['同一只开关无法同时取 0 和 1。','几何价格与可行编号是两种问题。','先问能否被 256 整除。','每行有好列，不必共用一列。']
const card=id=>'[data-study-card="'+id+'"]'
async function visit(key){
 const p=qa.use()
 await click('#courses')
 await click('[data-atg-course="'+key+'"]')
 await p.waitForFunction(k=>window.mathboard.read().docId==='course-'+k,key)
 await saved()
}
async function importFile(doc){
 const p=qa.use(),prior=(await read()).docId
 await p.locator('#jsonFile').setInputFiles({name:doc.study.key+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))})
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,prior)
 await saved()
 const current=await read()
 assert.deepEqual(await readSaved(),current)
 assert.notEqual(current.docId,doc.docId)
 assert.deepEqual({...current,docId:doc.docId},doc)
 return current
}
async function measure(){
 const p=qa.use()
 await p.evaluate(()=>document.fonts.ready.then(()=>true))
 return p.evaluate(()=>[...document.querySelectorAll('.node .note-text, .node .mb-formula')].map(el=>{
  const n=el.closest('.node')
  return {id:n.dataset.id,width:el.clientWidth,height:el.clientHeight,excessX:el.scrollWidth-el.clientWidth,excessY:el.scrollHeight-el.clientHeight,rendered:n.dataset.type!=='formula'||!!el.querySelector('.katex')}
 }))
}
try{
 const p=await open(options)
 for(const [index,key] of names.entries())await qa.run('write-'+key,async()=>{
  await visit(key)
  const p=qa.use(),initial=await read()
  assert.equal(initial.study.initial,'')
  const measured=await measure()
  assert(measured.length>=15&&measured.every(x=>x.rendered&&x.width>0&&x.height>0))
  if(index===0)await click('.node[data-id=b1s1-sw] [data-atg=unbind][data-i="1"]')
  await click(card('nav')+' [data-part="3"]')
  await click(card('section-3')+' [data-action=review]')
  const answer=answers[index]
  await p.locator(card('guide')+' [data-answer=initial]').fill(answer)
  await click(card('guide')+' [data-action=archive]')
  await click(card('guide')+' [data-action=hint]')
  await click(card('guide')+' [data-part="3"]')
  await p.locator(card('section-3')+' [data-course-grip]').press('ArrowLeft')
  await click(card('section-3')+' .st-step-jump[data-part="2"]')
  await saved()
  const s=await read(),publicInfo=await state()
  assert.equal(s.docId,initial.docId)
  assert(s.study.cardPositions['section-3'])
  assert.equal(s.study.initial,answer)
  assert.deepEqual(s.study.variants,[answer])
  assert.equal(s.study.hints,1)
  assert(!('study' in publicInfo))
  assert(!JSON.stringify(publicInfo).includes(answer))
  assert.deepEqual(s,await readSaved())
  const [json]=await Promise.all([p.waitForEvent('download'),click('#export')])
  const copied=JSON.parse(await readFile(await json.path(),'utf8'))
  assert.deepEqual(copied,s)
  source.set(key,s);downloads.set(key,copied)
  await p.locator('#toast').waitFor({state:'hidden'})
  await shot('saved-'+key)
  return {key,viewport:s.viewport,position:s.study.cardPositions['section-3'],docId:s.docId,savedHash:sha(s),exportHash:sha(copied),answerHidden:true,measured}
 })
 await qa.run('cold-restart-all-canonical',async()=>{
  await open(options)
  assert.deepEqual(await read(),source.get(names.at(-1)))
  const result={}
  for(const [index,key] of names.entries()){
   await visit(key)
   const restored=await read(),before=source.get(key)
   assert.deepEqual(restored,before)
   assert.equal(restored.study.initial,answers[index])
   const count=await state()
   if(index===0){
    const expanded=count.nodes.find(n=>n.id==='b1s2-full')
    assert.equal(expanded.value.nonzero,4)
    assert.equal(expanded.value.matrix[0][2],1)
   }
   result[key]={restoredHash:sha(restored),viewport:restored.viewport,nodes:restored.nodes.length,edges:restored.edges.length}
  }
  return result
 })
 await qa.run('four-independent-json-imports',async()=>{
  await open({...options,persistent:'fresh-reader'})
  assert.equal((await read()).nodes.length,0)
  const result={},ids=new Set()
  for(const key of names){
   const copy=await importFile(downloads.get(key))
   assert(!ids.has(copy.docId));ids.add(copy.docId)
   result[key]={normalizedCopyHash:sha({...copy,docId:source.get(key).docId}),copyDocId:copy.docId}
  }
  assert.equal(ids.size,4)
  const last=await read()
  await open({...options,persistent:'fresh-reader'})
  assert.deepEqual(await read(),last)
  for(const key of names){
   await visit(key)
   const untouched=await read()
   assert.equal(untouched.study.initial,'')
   assert.deepEqual(untouched.study.variants,[])
  }
  return result
 })
}finally{
 await qa.finish()
 if(!qa.report.passed)process.exitCode=1
}
