import test from 'node:test'
import assert from 'node:assert/strict'
import {clone,empty,node,validate,remove,paste,copySet,snapshot,prepare} from '../public/core.js'
import {emptyInk,makeStroke,strokePoints,strokePath,strokeBounds,inkBounds,inkVisible,lassoHit,eraserHit,transformStroke,
 attachStroke,detachStroke,copyStroke,removeStrokes,syncInk,validateInk,annotationSvg,annotationBounds} from '../public/ink.js'

function fixture(){
 const scene=empty()
 scene.revision=7
 scene.nodes.push(node('matrix',100,100,{id:'mat',w:200,h:200}),node('vector',340,110,{id:'typed'}))
 const a=attachStroke(makeStroke({input:'pen',id:'ring',points:[[120,130,0,.15],[150,135,9,.9]]}),scene.nodes[0])
 const b=makeStroke({id:'dot',points:[[240,120,0,.5]]})
 scene.ink={...emptyInk(),strokes:[a,b],annotations:[{id:'ask',kind:'question',strokeIds:['ring'],text:'流入还是流出？',author:'ai'}],
   sources:[{targetId:'typed',strokeIds:['ring','dot'],sourceRevision:5,origin:'ai',confirmedBy:'user',status:'ok'}]}
 return validate(scene)
}
const edit=(s,fn)=>{
 const next=clone(s);next.revision++;fn(next);syncInk(s,next);return validate(next)
}
const move=(n,x,y)=>Object.assign(n,{x,y})
const apply=(s,ops,handler)=>prepare(s,{docId:s.docId,baseRevision:s.revision,requestId:'batch',ops},null,handler)
test('1.3.1 | first-class strokes are disjoint from numbers, mathematical edges, and ordinary MCP payloads',()=>{
 const s=fixture(),snap=snapshot(s)
 assert.equal(snap.nodes.length,2)
 assert.equal(snap.edges.length,0)
 assert.equal(snap.ink.strokeCount,2)
 assert.equal(snap.ink.sourceCount,1)
 assert.equal(snap.ink.attached[0].strokeCount,1)
 assert.equal(snap.ink.sources[0].targetId,'typed')
 assert.doesNotMatch(JSON.stringify(snap),/ring|流入|data:image|strokeIds|points|selectionId/)
 const before=empty()
 assert.deepEqual(validate(before),before)
 assert.ok(!('ink' in before))
 assert.deepEqual(validate(JSON.parse(JSON.stringify(s))),s)
})
test('1.3.1 | eraser segment cross, isolated dot, precise lasso/hollow ring and near miss',()=>{
 const st=makeStroke({width:2,points:[[0,0,0,.5],[120,0,2,.5],[120,100,5,.5],[0,100,7,.5],[0,0,8,.5]]})
 const poly=[[10,10],[110,10],[110,90],[10,90]]
 assert.equal(lassoHit(st,poly),false)
 const span=makeStroke({points:[[-10,50,0,.5],[160,50,1,.5]]})
 assert.equal(lassoHit(span,poly),true)
 assert.equal(eraserHit(span,[55,-30],[55,95],1),true)
 assert.equal(eraserHit(span,[55,54],[55,99],2),false)
 const dot=makeStroke({points:[[50,50,0,.5]]})
 assert.ok(lassoHit(dot,poly)&&eraserHit(dot,[30,50],[80,50],.2))
 assert.ok(strokePath(dot).includes('A1 1'))
 assert.ok(strokePath(st).includes('120 99'))
 assert.equal(eraserHit(st,[61,21],[61,50],1),false)
})
test('1.3.1 | pressure is retained, preview is mutable, singular corners survive and no joins connect separate strokes',()=>{
 const p=makeStroke({input:'pen',width:10,points:[[0,0,0,.15],[96,0,3,.9]]})
 const d=strokePath(p,undefined,true)
 assert.match(d,/M0 2.725L96 7.6/)
 const mouse=strokePath({...p,input:'mouse'})
 assert.match(mouse,/M0 5L96 5/)
 p.points.push([0,0,4,.35])
 assert.ok(!Object.isFrozen(p.points))
 assert.equal((strokePath(p).match(/M/g)??[]).length,2)
 assert.equal(strokePath(p).includes('NaN'),false)
 const q=makeStroke({points:[[7,2,0,.5],[7,2,2,.5]]})
 assert.ok(strokePath(q).length>1)
})
test('1.3.1 | move, nonuniform resize, real-time projection, reflow warning and stable unbinding',()=>{
 const a=fixture(),n=a.nodes[0],st=a.ink.strokes[0],orig=clone(st.points)
 const g=clone(a)
 Object.assign(g.nodes[0],{x:10,y:20,w:400,h:100})
 const projected=strokePoints(g.ink.strokes[0],g)
 assert.deepEqual(projected,[[50,35,0,.15],[110,37.5,9,.9]])
 const b=syncInk(a,g)
 assert.deepEqual(strokePoints(b.ink.strokes[0]),projected)
 assert.deepEqual(b.ink.strokes[1],a.ink.strokes[1])
 assert.equal(b.ink.sources[0].status,'changed')
 assert.deepEqual(syncInk(a,clone(b)),b)
 const c=edit(b,s=>{s.ink.strokes[0]=detachStroke(s.ink.strokes[0])})
 assert.deepEqual(strokePoints(c.ink.strokes[0]),projected)
 const row=edit(a,s=>s.nodes[0].rows.push([3,4]))
 assert.equal(row.ink.strokes[0].attachment.review,true)
 const hidden=edit(a,s=>s.nodes[0].hidden=true)
 assert.equal(inkVisible(st,hidden),false)
 assert.equal(inkBounds(hidden,['ring']),null)
 assert.deepEqual(st.points,orig)
 assert.equal(n.x,100)
})
test('1.3.1 | stroke-only copies break attachments; object cluster copies rebind, no cross-talk, safe target deletion',()=>{
 const a=fixture()
 const single=copyStroke(a.ink.strokes[0],1,2)
 assert.ok(!('attachment' in single))
 assert.notEqual(single.id,'ring')
 assert.deepEqual(single.points,a.ink.strokes[0].points)
 const b=edit(a,s=>paste(s,copySet(s,['mat']),65,25))
 const k=b.selection[0]
 const pasted=b.ink.strokes[2]
 assert.equal(pasted.attachment.targetId,k)
 assert.notEqual(pasted.id,'ring')
 assert.deepEqual(strokePoints(pasted)[0],[185,155,0,.15])
 assert.deepEqual(b.ink.annotations[1].strokeIds,[pasted.id])
 const c=edit(b,s=>move(s.nodes[2],-123,5))
 assert.deepEqual(c.ink.strokes[0],a.ink.strokes[0])
 assert.deepEqual(strokePoints(c.ink.strokes[2])[0],[-103,35,0,.15])
 const d=edit(c,s=>remove(s,['mat']))
 assert.equal(d.ink.strokes[0].attachment,undefined)
 assert.deepEqual(strokePoints(d.ink.strokes[0]),strokePoints(a.ink.strokes[0]))
 assert.equal(d.ink.strokes[2].attachment.targetId,k)
 assert.equal(d.ink.sources.length,1)
 assert.equal(edit(a,s=>remove(s,['typed'])).ink.sources.length,0)
})
test('1.3.1 | locks forbid indirect, direct and bulk changes; no half-applied operations',()=>{
 const a=edit(fixture(),s=>s.ink.strokes[0].locked=true)
 for(const fn of [s=>remove(s,['mat']),s=>removeStrokes(s,['dot','ring']),s=>move(s.nodes[0],0,0),
   s=>s.nodes[0].w=260,s=>s.ink.strokes[0].color='#ff0044',s=>s.ink.strokes[0].points[0][1]=2,
   s=>s.ink.strokes.splice(0,1),s=>s.ink.strokes[0].transform[3]++])assert.throws(()=>edit(a,fn),/锁定/)
 const b=edit(a,s=>s.ink.strokes[0].locked=false)
 assert.equal(b.ink.strokes[0].locked,false)
 assert.equal(a.ink.strokes.length,2)
 const before=JSON.stringify(b)
 for(const op of [{op:'move',id:'mat',x:0,y:0},{op:'delete',id:'mat'},{op:'update',id:'mat',changes:{w:90}},
     {op:'update',id:'ring',changes:{x:2}},{op:'delete',id:'ring'},{op:'annotate_ink',author:'user'},
     {op:'create',type:'vector',id:'extra',x:0,y:0,sourceRevision:2},{op:'update',id:'typed',changes:{ink:{}}}]){
   assert.throws(()=>apply(b,[{op:'move',id:'typed',x:9,y:9},op]))
   assert.equal(JSON.stringify(b),before)
 }
})
test('1.3.1 | point removal prunes markers, records changed/lost provenance and never rewrites the confirmed object',()=>{
 const a=fixture()
 const b=edit(a,s=>removeStrokes(s,['dot']))
 assert.equal(b.ink.sources[0].status,'changed')
 assert.deepEqual(b.ink.sources[0].strokeIds,['ring'])
 const c=edit(b,s=>removeStrokes(s,['ring']))
 assert.equal(c.ink.sources[0].status,'lost')
 assert.deepEqual(c.ink.annotations,[])
 assert.deepEqual(c.nodes,a.nodes)
 const d=edit(c,s=>s.ink.strokes.push(makeStroke({id:'ring',points:[[0,0,0,.5]]})))
 assert.deepEqual(d.ink.sources[0].strokeIds,[])
 assert.equal(d.ink.sources[0].status,'lost')
})
test('1.3.1 | structured annotation follows geometry; no HTML evaluation and operational undo is isolated',()=>{
 const a=fixture(),m=a.ink.annotations[0]
 const focus={...m,kind:'highlight'}
 const expected=annotationBounds(a,focus)
 const b=edit(a,s=>s.ink.strokes[0]=transformStroke(s.ink.strokes[0],11,22))
 const actual=annotationBounds(b,focus)
 assert.notEqual(annotationSvg(b,m),annotationSvg(a,m))
 assert.match(annotationSvg(b,m),/M(?:129.48|162.52|146)[ -]/)
 for(const [k,v] of Object.entries({...expected,x:expected.x+11,y:expected.y+22}))assert.ok(Math.abs(actual[k]-v)<1e-10,k)
 assert.match(annotationSvg(b,m),/流入/)
 assert.match(annotationSvg(b,{...m,kind:'highlight'}),/fill-opacity/)
 assert.match(annotationSvg(b,{...m,kind:'arrow'}),/path/)
 assert.doesNotMatch(annotationSvg(b,{...m,text:'<script>alert(2)<\/script>'}),/<script>/)
 const plan=apply(a,[{op:'annotate_ink'}],copy=>{
   copy.ink.annotations.push({...m,id:'marker',kind:'arrow',rect:[0,.5,.8,.3]});return 'marker'
 })
 assert.deepEqual(plan.changedIds,['marker'])
 assert.equal(plan.scene.ink.annotations.length,2)
 assert.equal(a.ink.annotations.length,1)
 assert.deepEqual(plan.scene.ink.strokes,a.ink.strokes)
})
test('1.3.1 | fail closed for malformed samples, links, hidden content, duplicate IDs, author spoofing and budgets',()=>{
 const a=fixture(),source=JSON.stringify(a)
 for(const fn of [
  i=>i.version=2,i=>i.token='private',i=>i.strokes[0].id='mat',i=>i.strokes[0].id='dot',
  i=>i.strokes[0].points[1][2]=-1,i=>i.strokes[0].points[0][3]=2,i=>i.strokes[0].points[0][0]=Infinity,
  i=>i.strokes[0].points=[],i=>i.strokes[0].points[1][0]=NaN,i=>i.strokes[0].points[0]=[0,0,1],
  i=>i.strokes[0].points=Array(40001).fill([0,0,0,.5]),i=>i.strokes[0].transform[1]=0,
  i=>i.strokes[0].tool='photo',i=>i.strokes[0].color='#fff\" onload=foo',i=>i.strokes[0].width=0,
  i=>i.strokes[0].attachment.targetId='dot',i=>i.strokes[0].attachment.box[0]++,
  i=>i.annotations[0].text='<svg/onload=alert(1)>',i=>i.annotations[0].author='user',
  i=>i.annotations[0].selectionId='private',i=>i.annotations[0].rect=[.9,0,.2,.5],
  i=>i.annotations[0].strokeIds=['ghost'],i=>i.sources[0].strokeIds=['dot','dot'],
  i=>i.sources[0].confirmedBy='ai',i=>i.sources[0].targetId='missing',i=>i.sources[0].sourceRevision=999,
  i=>i.sources[0].status='lost',i=>i.sources.push(i.sources[0])
 ]){
   const s=clone(a);fn(s.ink)
   assert.throws(()=>validate(s))
 }
 assert.equal(JSON.stringify(a),source)
})
test('1.3.1 | point rows are immutable and do not drift through 1000 transforms',()=>{
 const a=fixture(),orig=a.ink.strokes[0]
 assert.throws(()=>orig.points[0][0]=50)
 let m=orig
 for(let i=0;i<500;i++){
   m=transformStroke(m,19,35,2,[13,17])
   m=transformStroke(m,-9.5,-17.5,.5,[13,17])
 }
 assert.equal(m.points,orig.points)
 assert.deepEqual(strokePoints(m),strokePoints(orig))
 assert.deepEqual(strokeBounds(m),strokeBounds(orig))
})
test('1.3.1 | 2000 × 50 plus 1500 math objects do not share quotas; total points remain bounded',()=>{
 const s=empty()
 s.nodes=Array.from({length:1500},(_,i)=>node('rect',i,0,{id:'n'+i}))
 s.ink=emptyInk()
 for(let i=0;i<2000;i++)s.ink.strokes.push(makeStroke({id:'p'+i,points:Array.from({length:50},(_,j)=>[i+j,i-j,j,.5])}))
 validate(s)
 const docs=JSON.stringify(s)
 assert.ok(docs.length<30000000)
 assert.deepEqual(JSON.stringify(validate(JSON.parse(docs))),docs)
 const d=empty(),pts=Array(40000).fill([1,2,0,.5])
 d.ink={...emptyInk(),strokes:Array.from({length:11},()=>makeStroke({points:pts}))}
 assert.throws(()=>validateInk(d),/40 万/)
})
