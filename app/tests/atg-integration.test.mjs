// Integration tests target the actual public document and solver modules.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {node,edge,rowsFor,byId,prepare,validate,empty,remove,paste,copySet,snapshot,point} from '../public/core.js'
import {evaluateScene,portSchema} from '../public/compute.js'
import {defaultAtg} from '../public/atg-runtime.js'
import {migrateScene} from '../public/migration.js'
const tools=Array.from({length:9},(_,i)=>'T'+(i+1))
const atg=(tool,id=tool,config)=>node('atg',0,0,{id,tool,config:config??defaultAtg(tool)})
const board=(nodes,edges=[])=>validate({...empty('独立实验'),nodes,edges:edges.map(e=>edge(...e.split(':'),'data'))})
const batch=(s,ops)=>prepare(s,{docId:s.docId,baseRevision:s.revision,requestId:'trial',ops}).scene
const op=(id,config)=>({op:'update',id,changes:{config}})
const close=(x,y)=>assert(Math.abs(x-y)<1e-10,x+' vs '+y)
test('T1–9: tools created by the ordinary create command, versioned and round-trippable',()=>{
 const s=batch(empty(),tools.map((tool,i)=>({op:'create',type:'atg',tool,id:'u'+i,x:i*500,y:0})))
 const state=snapshot(s)
 assert.equal(state.nodes.length,9)
 assert.equal(state.nodes.find(n=>n.tool==='T4').config.mode,'measure')
 assert.deepEqual(state.nodes.find(n=>n.tool==='T9').config.nodes,[])
 for(const n of state.nodes){
   assert.equal(n.error,undefined);assert.equal(n.atgVersion,1)
   assert.equal(n.tool,n.result.operation)
   assert.ok(n.value.summary)
   const ports=portSchema(byId(s,n.id),s)
   assert(ports.outputs.length)
   assert.equal(new Set(ports.outputs.map(o=>point(n,o.id,'out',s)[1])).size,ports.outputs.length)
   for(const out of n.ports.outputs)assert(Object.hasOwn(n.value,out.id),n.tool+'.'+out.id)
 }
 const re=migrateScene(JSON.parse(JSON.stringify(s))).scene
 assert.deepEqual(snapshot(re),state)
})
test('T2 → T1, T4 → T7; stable ID and copied subgraphs do not share edges, selection or mathematical state',()=>{
 const s=board([atg('T2','ports'),atg('T1','view'),atg('T4','cost'),atg('T7','budget')],['ports.tensor:view.tensor','ports.groups:cost.groups','cost.cost:budget.cost'])
 const check=(doc,d,cost)=>{
  const result=evaluateScene(doc)
  assert.deepEqual(Object.keys(result.errors),[])
  const r=result.atg
  assert.equal(r.view.nonzero,d);assert.equal(r.view.count,d**3)
  close(r.cost.cost,cost);close(r.budget.current.cost,cost)
  assert.deepEqual(r.view.focus,r.ports.focus)
 }
 check(s,2,1.5)
 const cfg=structuredClone(byId(s,'ports').config)
 cfg.ports.forEach(p=>p.d=4);cfg.focus=[1,2,0]
 const d4=batch(s,[op('ports',cfg)])
 check(d4,4,3)
 const coords=structuredClone(byId(s,'cost').config)
 coords.points[2].y=0
 const line=batch(d4,[op('cost',coords)])
 check(line,4,2);check(d4,4,3);check(s,2,1.5)
 const sub=copySet(line,line.nodes.map(n=>n.id))
 paste(line,sub);validate(line)
 const copies=line.nodes.slice(4)
 copies[0].config.ports.forEach(p=>p.d=3)
 const r=evaluateScene(validate(line)).atg
 assert.equal(r[copies[1].id].count,27);close(r[copies[2].id].cost,Math.log2(3))
 assert.equal(r.view.count,64);assert.equal(r.cost.cost,2)
 assert(line.edges.slice(3).every(e=>[e.from,e.to].every(p=>line.selection.includes(p.split('.')[0]))))
})
test('Deleting a data source is not equivalent to unbinding it; incomplete copies require explicit repair',()=>{
 const s=board([atg('T2','binding'),atg('T1','slice'),atg('T5','projection')],['binding.tensor:slice.tensor','slice.tensor:projection.tensor'])
 const copy=copySet(s,['slice'])
 assert.deepEqual(copy.nodes[0].broken,['tensor']);assert(!byId(s,'slice').broken)
 remove(s,['binding']);validate(s)
 let c=evaluateScene(s)
 assert.match(c.errors.slice,/丢失/);assert.match(c.errors.projection,/上游/);assert.equal(c.values.projection,undefined)
 s.nodes.push(atg('T2','binding'));validate(s)
 assert(evaluateScene(s).errors.slice)
 const healed=batch(s,[{op:'connect',kind:'data',id:'healed',from:'binding.tensor',to:'slice.tensor'}])
 c=evaluateScene(healed)
 assert(!c.errors.projection);assert(!byId(healed,'slice').broken)
 const unbound=batch(healed,[{op:'disconnect',id:'healed'}])
 assert(!evaluateScene(unbound).errors.slice)
})
test('Native matrix and scalar inputs ↔ named tool outputs ↔ matrix, vector plot and expression',()=>{
 const s=board([
  node('matrix',0,0,{id:'A',rows:[[2,0],[0,1]]}),atg('T1','viewer'),
  atg('T5','transform'),node('calculation',0,0,{id:'det',operation:'determinant'}),
  node('vectorPlot',0,0,{id:'v',v:[1,2]}),node('scalar',0,0,{id:'g',symbol:'g',source:'p+1'}),
  atg('T2','latches')
 ],['A.value:viewer.tensor','viewer.matrix:transform.matrix','viewer.matrix:det.left','viewer.matrix:v.matrix','viewer.rank:g.p','g.value:latches.d'])
 const c=evaluateScene(s)
 assert.deepEqual(Object.keys(c.errors),[]);assert.equal(c.values.det,2);assert.equal(c.values.g,3)
 assert.deepEqual(c.values.v,[2,2]);assert.deepEqual(rowsFor(s,byId(s,'v')),[[2,0],[0,1]])
 assert.equal(c.atg.latches.nonzero,3);assert.deepEqual(c.atg.transform.tensor.values,[2,0,0,0,0,0,0,1])
 byId(s,'A').rows[0][0]=0
 const changed=evaluateScene(validate(s))
 assert.equal(changed.values.det,0);assert.equal(changed.atg.transform.rank,1)
})
test('Constructed tensors carry traceable origin; arbitrary JSON cannot claim it. Null bounds do not turn into zero.',()=>{
 const groups={ports:['x','y'].map(id=>({id,name:id,group:'j',d:2})),focus:[0,0]}
 const points={points:[{id:'x',x:0,y:0},{id:'y',x:1,y:0}],groups:[]}
 const s=board([atg('T2','index',groups),atg('T4','geom',points),atg('T8','bound',{source:'linked'}),
 atg('T9','proof'),node('scalar',0,0,{id:'out',symbol:'h',source:'p+1'})],
 ['index.groups:geom.groups','index.tensor:bound.Y','geom.geometry:bound.geometry','bound.experiment:proof.experiment','bound.lower:out.p'])
 let r=evaluateScene(s)
 assert.deepEqual(Object.keys(r.errors),[]);assert(r.atg.bound.provenance);assert(r.atg.bound.ok);assert(r.atg.proof.experiment.ok)
 assert(Number.isFinite(r.values.out))
 byId(s,'bound').config.G=[[255,0],[0,0]]
 r=evaluateScene(validate(s));assert.equal(r.atg.bound.ok,false);assert(!r.atg.proof.experiment.ok)
 assert.match(r.errors.out,/不可用/);assert(!('out' in r.values))
 assert.throws(()=>batch(s,[op('bound',{Y:r.atg.index.tensor})]),/冒充/)
})
test('Invalid input, fabricated evidence, incompatible types, cycles, stale authorization and private answers are atomic',()=>{
 const s=board([atg('T1','one'),atg('T1','two')],['one.tensor:two.tensor'])
 s.study={version:1,key:'ATG-03',initial:'Only the learner may change this',hints:2}
 const original=JSON.stringify(s)
 assert(!JSON.stringify(snapshot(s)).includes('Only the learner'))
 for(const bad of [
  op('one',{tensor:{axes:['i'],shape:[3],values:[1,2]}}),
  op('one',{tensor:{axes:['a','b','c'],shape:[1e6,1e6,1e6],sparse:[]}}),
  op('one',{focus:[7,0,0]}),op('one',{order:['x','x']}),
  {op:'update',id:'one',changes:{study:{initial:'bad'}}},
  {op:'update',id:'one',changes:{tool:'T8'}},
  {op:'connect',id:'e',kind:'data',from:'two.tensor',to:'one.tensor'},
  {op:'connect',id:'e',kind:'data',from:'two.nonzero',to:'one.tensor'},
  {op:'connect',id:'e',kind:'data',from:'two.tensor',to:'ghost.tensor'}
 ]){
  assert.throws(()=>batch(s,[{op:'move',id:'one',x:99,y:54},bad]))
  assert.equal(JSON.stringify(s),original)
 }
 assert.throws(()=>prepare(s,{docId:s.docId,baseRevision:100,requestId:'expired',ops:[op('one',{})]}),/修订号冲突/)
 assert.throws(()=>migrateScene({...s,schemaVersion:1}),/学习记录/)
 assert.throws(()=>migrateScene({...s,study:{...s.study,hints:4}}))
 assert.throws(()=>migrateScene({...s,nodes:[{...s.nodes[0],atgVersion:2}]}))
 assert.equal(JSON.stringify(s),original)
})
