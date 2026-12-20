import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import katex from 'katex'
import {empty,clone,node,edge,validate,remove,copySet,paste,prepare,snapshot,rowsFor,makeRoom,point} from '../public/core.js'
import {ensureDocument} from '../public/tool-catalog.js'
import {validateMath} from '../public/math.js'
import {rcState} from '../public/rc-tool.js';
import {transform,determinant} from '../public/numeric.js'
import {parseFunction} from '../public/expressions.js'
globalThis.katex=katex
const src=name=>readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8')
const [create,edit]=['create','update'].map(k=>JSON.parse(src(k+'.json')))
const doc=()=>({...empty(),docId:'demo'})
const filled=()=>prepare(doc(),create,validateMath).scene
const run=(s,...ops)=>prepare(s,{docId:s.docId,baseRevision:s.revision,requestId:'req-1',ops},validateMath)
test('fixture transactions: get, create, update; no mutation in original',()=>{
 const old=doc(),created=prepare(old,create,validateMath).scene
 assert.equal(old.nodes.length,0)
 assert.deepEqual(snapshot(created).nodes[1].Av,[4,5]);assert.equal(created.revision,1)
 const changed=prepare(created,edit,validateMath).scene
 assert.deepEqual(snapshot(changed).nodes[1].Av,[5,5]);assert.equal(changed.revision,2)
 assert.equal(created.nodes[0].rows[0][0],2)
 assert.throws(()=>prepare(changed,edit,validateMath),/修订号冲突/)
})
test('invalid final operation does not leave partial edits',()=>{
 const broken=clone(create);broken.ops[2].to='missing.matrix'
 const s=doc();assert.throws(()=>prepare(s,broken,validateMath),err=>err.index===2)
 assert.deepEqual([s.nodes,s.edges,s.revision],[[],[],0])
})
test('moving matrices changes geometry only, deleting origin removes edge',()=>{
 const s=filled(),p=run(s,{op:'move',id:'A',x:510,y:-240}).scene
 assert.deepEqual(point(p.nodes[0],'value'),[780,-141])
 assert.deepEqual(rowsFor(s,s.nodes[1]),rowsFor(p,p.nodes[1]))
 remove(p,['A']);validate(p);assert.equal(p.edges.length,0)
 assert.equal(rowsFor(p,p.nodes[0]),null)
})
test('copy group keeps internal references local',()=>{
 const s=filled();s.nodes.forEach(n=>n.group='grp')
 paste(s,copySet(s,['A','plot']))
 const [, ,a,b]=s.nodes
 assert.notEqual(a.group,'grp');assert.equal(a.group,b.group)
 assert.notEqual(a.id,'A');assert.notEqual(b.id,'plot')
 a.rows[0][0]=9;assert.equal(rowsFor(s,b)[0][0],9);assert.equal(rowsFor(s,s.nodes[1])[0][0],2)
 validate(s,validateMath)
})
test('whiteboard schema rejects bad numeric fields, ID coercion and prototype changes',()=>{
 const s=filled()
 for(const x of [{x:NaN},{w:Infinity},{id:'../../etc'},{type:['matrix']},{color:['#abcdef']},{rows:[[1,2],[NaN,4]]},{hidden:1},{extra:true},JSON.parse('{"__proto__":{"polluted":true}}')]){
  const t=clone(s);t.nodes[0]={...t.nodes[0],...x}
  assert.throws(()=>validate(t,validateMath))
 }
 assert.equal({}.polluted,undefined)
})
test('the tool cannot unlock, spoof an image, inject a URL or overwrite the document',()=>{
 const s=filled();s.nodes[0].locked=true
 for(const op of [{op:'delete',id:'A'},{op:'update',id:'A',changes:{locked:false}},{op:'move',id:'A',x:4,y:2},{op:'disconnect',id:'edge'},{op:'create',id:'x3',type:'image',src:'data:image/svg+xml,x'},{op:'update',id:'plot',changes:{path:'../x'}},{op:'create',type:'text',id:'x1',text:'<svg onload=alert(1)>',x:0,y:0},{op:'replace',id:'plot'}])assert.throws(()=>run(s,op))
 assert.throws(()=>run(s,...Array(257).fill(edit.ops[0])))
})
test('visual cycles do not compute; data cycles, missing ports and multiple inputs fail',()=>{
 const s=filled();s.edges[0]=edge('A.right','plot.left')
 s.edges.push(edge('plot.right','A.left'))
 validate(s,validateMath);assert.equal(rowsFor(s,s.nodes[1]),null)
 const t=filled()
 for(const [from,to] of [['plot.value','A.matrix'],['A.value','plot.matrix'],['A.left','plot.left']]){
  assert.throws(()=>run(t,{op:'connect',id:'other',kind:'data',from,to}))
 }
})
test('autoplacement preserves the existing layout; selection and query are isolated copies',()=>{
 const s=filled(),old=clone(s)
 const box=makeRoom(s,node('rect',80,100));assert.ok(box.y>100)
 const resp=snapshot(s,{ids:['A']});resp.nodes[0].rows[1][1]=990
 assert.deepEqual(s,old);assert.throws(()=>snapshot(s,{ids:['unknown']}))
})
test('LaTeX fixtures, escaped markup, parser whitelist',()=>{
 const formulas=src('formulas.txt').trim().split(/\r?\n/)
 for(const latex of formulas.slice(0,-1))validateMath({type:'formula',latex})
 for(const latex of [formulas.at(-1),'\\htmlClass{link}{x}','\\href{https://example.test}{x}'])assert.throws(()=>validateMath({type:'formula',latex}))
 for(const expr of ['alert(1)','window.location','x=7','x.constructor','1;2','k*('])assert.throws(()=>parseFunction(expr))
 for(const expr of ['k*sin(x)','1/x','cos(x)','exp(x)','x^2'])parseFunction(expr)
})
test('mathematical kernels preserve rank loss and exact zero cases',()=>{
 assert.equal(determinant([[1,2],[2,4]]),0)
 assert.deepEqual(transform([[1,2],[2,4]],[-2,1]),[0,0])
 const [x,y]=rcState([1,1],1);assert.equal(x,y)
 assert.ok(Math.abs(rcState([1,0],Math.log(3)/2)[1]-.19245008972987526)<1e-12)
})
test('lesson documents and JSON roundtrips keep original IDs',async()=>{
 for(const key of ['linear','rc']){
  const s=JSON.parse(readFileSync(new URL('../../examples/'+key+'.json',import.meta.url)))
  await ensureDocument(s)
  assert.deepEqual(validate(JSON.parse(JSON.stringify(s)),validateMath),s)
 }
})
