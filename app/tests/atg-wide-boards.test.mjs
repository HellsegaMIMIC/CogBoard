// Build every merged board from the distributed teaching sources, then use
// the public document API to confirm that examples agree with the lessons.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {byId,validate,copySet,paste,prepare,snapshot} from '../public/core.js'
import {evaluateScene} from '../public/compute.js'
import {migrateScene} from '../public/migration.js'
import {assemble} from '../../testsATG/build-boards.mjs'

const read=async i=>JSON.parse(await readFile(new URL('../public/courses/atg/ATG-B'+i+'.json',import.meta.url),'utf8'))
const edit=(doc,id,patch)=>{
 const config={...byId(doc,id).config,...patch}
 return prepare(doc,{docId:doc.docId,requestId:'verify',baseRevision:doc.revision,
  ops:[{op:'update',id,changes:{config}}]}).scene
}
test('Four reproducible native boards: validated KaTeX, namespaced geometry, 12 sections, T9 object links and private card state',async()=>{
 for(let i=1;i<=4;i++){
  const doc=await read(i),pristine=await assemble(i)
  assert.deepEqual(doc,pristine)
  assert.equal(doc.docId,'course-ATG-B'+i)
  assert.equal(doc.nodes.filter(n=>n.type==='formula').length,3)
  for(let j=1;j<=3;j++){
   const prefix='b'+i+'s'+j+'-'
   const nodes=doc.nodes.filter(n=>n.id.startsWith(prefix))
   assert(nodes.some(n=>n.type==='atg'))
   assert(nodes.every(n=>n.x>=1387*(j-1)&&n.x+n.w<=1387*(j-1)+1297))
   for(const n of nodes){
    if(n.tool==='T9')for(const item of n.config.nodes??[]){
     if(item.object&&!item.object.startsWith('ATG-'))assert(byId(doc,item.object),item.object)
    }
   }
  }
  const model=snapshot(doc)
  doc.study.initial='Learner decision'
  doc.study.cardPositions={'section-2':{x:1200,y:-210},guide:{x:5000,y:0}}
  const r=migrateScene(JSON.parse(JSON.stringify(doc))).scene
  assert.deepEqual(r,doc);assert.deepEqual(snapshot(r),model)
  assert.equal(Object.keys(evaluateScene(doc).errors).length,0)
  const copied=copySet(doc,doc.nodes.map(n=>n.id))
  paste(doc,copied,0,940)
  validate(doc)
  assert.equal(doc.nodes.length,2*pristine.nodes.length)
  assert.equal(doc.edges.length,2*pristine.edges.length)
  assert.equal(Object.keys(evaluateScene(doc).errors).length,0)
  for(const e of doc.edges.slice(pristine.edges.length)){
   assert(doc.selection.includes(e.from.split('.')[0]));assert(doc.selection.includes(e.to.split('.')[0]))
  }
 }
})
test('B1: one live source across two sections; slicing is not a write-back; independent product and sum are 6 vs 5',async()=>{
 const original=await read(1)
 const readCell=d=>{
  const m=evaluateScene(d).atg
  return [m['b1s1-sw'].value,m['b1s1-table'].value,m['b1s2-table'].matrix[1][0],m['b1s2-full'].matrix[0][2]]
 }
 assert.deepEqual(readCell(original),[0,0,0,0])
 const ports=structuredClone(byId(original,'b1s1-sw').config.ports)
 ports[1].group='b'
 const split=edit(original,'b1s1-sw',{ports})
 assert.deepEqual(readCell(split),[1,1,1,1])
 assert.deepEqual(readCell(original),[0,0,0,0])
 const sliced=edit(split,'b1s2-table',{fixed:{x:1}})
 assert.deepEqual(readCell(sliced),[1,1,0,1])
 const c=evaluateScene(sliced).atg
 assert.deepEqual(c['b1s2-table'].slice.shape,[2,2])
 assert.deepEqual(c['b1s2-full'].shape,[2,2,2])
 assert.equal(c['b1s3-table'].rank,6)
 const sum=edit(sliced,'b1s3-combine',{op:'sum'})
 const t=evaluateScene(sum).atg['b1s3-table']
 assert.equal(t.rank,5);assert.equal(t.matrix[1][2],0)
 assert.deepEqual(readCell(sum),readCell(sliced))
})
test('B2 through B4: particular examples do not gain mistaken dependencies across demonstrations',async()=>{
 const b2=await read(2),b3=await read(3),b4=await read(4)
 const c=evaluateScene(b2).atg
 assert.equal(c['b2s1-network'].value,2)
 assert.equal(c['b2s2-plot'].cost,1.5)
 const ports=structuredClone(byId(b2,'b2s2-sw').config.ports)
 ports.forEach(p=>p.d=4)
 const changed=edit(b2,'b2s2-sw',{ports})
 const d=evaluateScene(changed).atg
 assert.equal(d['b2s2-plot'].cost,3)
 assert.equal(d['b2s2-table'].count,64)
 assert.equal(d['b2s1-sw'].nonzero,2)
 assert.deepEqual(d['b2s3-map'],c['b2s3-map'])
 assert.equal(evaluateScene(b3).atg['b3s3-error'].ok,true)
 assert.equal(evaluateScene(edit(b3,'b3s3-metric',{a:'255'})).atg['b3s3-error'].ok,false)
 const f=evaluateScene(b4).atg
 assert.equal(f['b4s2-error'].rankBound,2)
 assert.equal(f['b4s2-table'].rank,2)
 assert(f['b4s2-error'].lower<0,'spectral bound and cut rank bound are different quantities')
})
