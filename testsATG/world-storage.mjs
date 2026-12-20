// Real Chromium, persistent isolated profiles. Interact through normal controls,
// file picker and a mouse. The only in-page reads are public diagnostics and
// a read-only transaction against this runner's temporary database.
import {suite,sha,root,near} from '../testsInk/gesture-kit.mjs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
process.env.MB_INK_QA_OUT=process.env.MB_ATG_QA_OUT||join(root,'evidenceATG')
const qa=await suite('world-storage')
const {click,open,read,readSaved,state,shot,mouse,zoom,saved,box}=qa
const options={width:1600,height:960,hasTouch:false,persistent:'world-storage'}
const chapter='[data-study-card=chapter-1]'
const handle=chapter+' header[data-course-grip]'
const legacy=async()=>{
 await click('#courses')
 await click('#legacyAtg summary')
}
const course=async key=>{
 const p=qa.use()
 await legacy()
 await p.locator('[data-course]').filter({hasText:key}).click()
 await p.waitForFunction(k=>window.mathboard.read().docId==='course-'+k,key)
 await saved()
}
const visit=async key=>{
 const p=qa.use()
 if(key.startsWith('ATG-B'))await click('#courses')
 else await legacy()
 await click('[data-atg-course="'+key+'"]')
 await p.waitForFunction(k=>window.mathboard.read().docId==='course-'+k,key)
 await saved()
}
async function upload(doc,reject=false){
 const p=qa.use(),before=await read()
 await p.locator('#jsonFile').setInputFiles({name:'learner-copy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))})
 if(reject){
  await p.locator('#toast').filter({hasText:/导入失败/}).waitFor()
  assert.deepEqual(await read(),before)
  assert.deepEqual(await readSaved(),before)
  return p.locator('#toast').textContent()
 }
 await p.waitForFunction(k=>window.mathboard.read().docId!==k,before.docId)
 await saved()
 const copy=await read()
 assert.notEqual(copy.docId,doc.docId)
 assert.deepEqual({...copy,docId:doc.docId},doc)
 assert.deepEqual(await readSaved(),copy)
 return copy
}
const checkProjection=async(scene)=>{
 const b=await box('#board'),c=await box(chapter),v=scene.viewport,pos=scene.study.cardPositions['chapter-1']
 near(c.x,b.x+v.x+pos.x*v.zoom,3)
 near(c.y,b.y+v.y+pos.y*v.zoom,3)
 return [c.x,c.y,c.width,c.height]
}
let old,original,edited
try{
 await qa.run('existing-131-course',async()=>{
  await open(options)
  await course('01A')
  await zoom(.75)
  old=await read()
  assert(!('study' in old))
  assert.deepEqual(await readSaved(),old)
  await open(options)
  assert.deepEqual(await read(),old)
  assert(!(await qa.visible(chapter)))
  return {file:'01A',hashBefore:sha(old),hashAfter:sha(await read()),viewport:old.viewport}
 })
 await qa.run('world-drag-undo-zoom',async()=>{
  await visit('ATG-00')
  original=await read()
  const before=await box(handle)
  assert(before.y>0&&before.x>0)
  const start=[before.x+32,before.y+before.height/2]
  await mouse([start,[start[0]-43,start[1]]],7)
  await saved()
  const moved=await read(),where=moved.study.cardPositions['chapter-1']
  assert.deepEqual(moved.nodes,original.nodes)
  assert.deepEqual(moved.edges,original.edges)
  assert.notDeepEqual(moved.study.cardPositions,original.study.cardPositions)
  const after=await box(handle)
  near(after.x-before.x,-43,2)
  near(after.y-before.y,0,2)
  await click('#undo')
  assert.deepEqual((await read()).study,original.study)
  await click('#redo')
  assert.deepEqual((await read()).study,moved.study)
  await qa.use().locator(handle).press('ArrowLeft')
  assert.equal((await read()).study.cardPositions['chapter-1'].x,where.x-6)
  await qa.use().locator(handle).press('ArrowRight')
  assert.deepEqual((await read()).study,moved.study)
  const beforeZoom=await checkProjection(moved)
  const z=moved.viewport.zoom>.8?.75:.5
  await zoom(z)
  edited=await read()
  const afterZoom=await checkProjection(edited)
  near(beforeZoom[2]/moved.viewport.zoom,afterZoom[2]/z,.5)
  assert.deepEqual(edited.study,moved.study)
  assert.deepEqual(await readSaved(),edited)
  assert(!('study' in await state()))
  return {world:where,beforeZoom,afterZoom,oldZoom:moved.viewport.zoom,newZoom:z,keyboardRoundTrip:true,studyNotExposed:true}
 })
 await qa.run('cold-restart-export-reimport',async()=>{
  const p=await open(options)
  assert.deepEqual(await read(),edited)
  const coldPosition=await checkProjection(edited)
  await shot('01-cold-reload')
  const [download]=await Promise.all([p.waitForEvent('download'),click('#export')])
  const json=JSON.parse(await readFile(await download.path(),'utf8'))
  assert.deepEqual(json,edited)
  await course('01A');assert.deepEqual(await read(),old)
  await visit('ATG-00')
  assert.deepEqual((await read()).study,edited.study)
  const copy=await upload(json)
  const copyPosition=await checkProjection(copy)
  assert.deepEqual(copyPosition,coldPosition)
  const bad=structuredClone(json)
  bad.study.cardPositions=JSON.parse('{"__proto__":{"x":8,"y":9}}')
  const rejection=await upload(bad,true)
  await shot('02-position-rejected')
  const unpositioned=structuredClone(original)
  delete unpositioned.study.cardPositions
  const restored=await upload(unpositioned)
  assert(!(await read()).study.cardPositions)
  assert(await qa.visible(chapter))
  await open(options)
  assert.deepEqual(await read(),restored)
  return {savedHash:sha(edited),downloadHash:sha(json),copyHashNormalized:sha({...copy,docId:edited.docId}),coldPosition,copyPosition,
    independentId:copy.docId!==edited.docId,rejection,noLayoutImport:true}
 })
}finally{
 await qa.finish()
 if(!qa.report.passed)process.exitCode=1
}
