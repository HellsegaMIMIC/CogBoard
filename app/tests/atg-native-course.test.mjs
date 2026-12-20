import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {emptyInk,makeStroke,attachStroke} from '../public/ink.js'
import {evaluateScene} from '../public/compute.js'
import {byId,copySet,edge,prepare,remove,validate} from '../public/core.js'
import {migrateScene} from '../public/migration.js'
const course=async key=>JSON.parse(await readFile(new URL('../public/courses/atg/'+key+'.json',import.meta.url),'utf8'))
const keys=[...Array.from({length:13},(_,i)=>'ATG-'+String(i).padStart(2,'0')),...[1,2,3,4].map(i=>'ATG-B'+i),...Array.from({length:9},(_,i)=>'LAB-T'+(i+1))]
const data=s=>{
 const r=evaluateScene(s)
 assert.deepEqual(Object.entries(r.errors),[],s.study?.key+': '+JSON.stringify(r.errors))
 return structuredClone(r.atg)
}
const update=(d,id,changes)=>prepare(d,{docId:d.docId,baseRevision:d.revision,requestId:'course-evidence',ops:[{op:'update',id,changes}]}).scene
const withoutTeaching=original=>{const s=structuredClone(original);remove(s,s.nodes.filter(n=>['text','rect','formula'].includes(n.type)).map(n=>n.id));validate(s);return s}
test('Every lesson, master board and practice course stores material as ordinary editable canvas objects',async()=>{
 const tools=new Set()
 for(const key of keys){
  const s=validate(await course(key))
  assert.equal(s.study.presentation,'native-v2')
  const notes=s.nodes.filter(n=>n.id.startsWith('teach-'))
  assert(notes.length>=2,s.study.key)
  assert(notes.every(n=>n.type==='text'&&!n.locked),s.study.key)
  const original=data(s)
  const a=update(s,notes[0].id,{text:'My own explanation; independent of the computation.'})
  assert.deepEqual(data(a),original,s.study.key+' changed a value after rewriting explanation')
  const b=withoutTeaching(a)
  assert.equal(b.nodes.filter(n=>['text','rect','formula'].includes(n.type)).length,0)
  assert.deepEqual(data(b),original,s.study.key+' changed a value after deleting all prose')
  assert.equal(migrateScene(JSON.parse(JSON.stringify(b))).scene.study.presentation,'native-v2')
  for(const n of s.nodes.filter(n=>n.type==='atg')){
   tools.add(n.tool)
   const copied=copySet(s,[n.id])
   assert.equal(copied.nodes.length,1)
   assert.equal(copied.nodes[0].type,'atg')
   assert(!('text' in copied.nodes[0]))
  }
 }
 assert.equal(tools.size,9)
})
test('Pristine B1 T4 measurement stays usable after deleting a separate cost result; rewire changes the cost but not the text',async()=>{
 const s=validate(await course('ATG-B1')),plot='b1s1-plot',meter=plot+'-points',sw='b1s1-sw'
 const baseline=data(s)
 assert.equal(baseline[plot].cost,1.5)
 assert(Math.abs(baseline[meter].area-Math.sqrt(3)/4)<1e-12)
 const ports=byId(s,sw).config.ports.map(p=>({...p,d:4}))
 const four=update(s,sw,{config:{...byId(s,sw).config,ports}})
 assert.equal(data(four)[plot].cost,3)
 const pts=byId(four,meter).config.points.map(p=>({...p,y:0}))
 const line=update(four,meter,{config:{...byId(four,meter).config,points:pts}})
 assert.equal(data(line)[plot].cost,2)
 assert.equal(data(line)[meter].area,0)
 const detached=withoutTeaching(line)
 remove(detached,[plot]);validate(detached)
 assert.deepEqual(data(detached)[meter],data(line)[meter])
 detached.nodes.push(structuredClone(byId(line,plot)))
 detached.edges.push(...line.edges.filter(e=>e.to.startsWith(plot+'.')).map(e=>edge(e.from,e.to,'data')))
 validate(detached)
 assert.equal(data(detached)[plot].cost,2)
})
test('ATG-B4 and ATG-10 route known laws, unknown laws, and disconnection without treating reachability as proof',async()=>{
 for(const key of ['ATG-B4','ATG-10']){
  const s=validate(await course(key)),prefix=key==='ATG-B4'?'b4s1-':'',p=prefix+'proof',g=prefix+'growth'
  const config=byId(s,g).config
  const scenario=changes=>data(update(s,g,{config:{...config,...changes}}))
  const states=r=>['terms','vanish','spectrum','max','rank'].map(id=>r[p].applicabilityMap[id])
  const before=scenario({m:'n^2'}),after=scenario({m:'2^n'})
  assert.equal(before[g].current.per,.5)
  assert.equal(after[g].current.per,1)
  assert.deepEqual(states(before),['satisfied','satisfied','satisfied','satisfied','unconditioned'])
  assert.deepEqual(states(after),['violated','satisfied','satisfied','violated','unconditioned'])
  assert.deepEqual(before[p].gaps,after[p].gaps)
  assert.deepEqual(before[p].verification,after[p].verification)
  if(key==='ATG-B4') assert.deepEqual(before['b4s2-proof'],after['b4s2-proof'])
  assert.deepEqual(states(scenario({m:'n+1'})),['unknown','satisfied','satisfied','unknown','unconditioned'])
  assert.deepEqual(states(scenario({b:'n',q:'n'})),['satisfied','violated','violated','violated','unconditioned'])
  assert.deepEqual(states(scenario({epsilon:'1/4'})),['satisfied','violated','violated','violated','unconditioned'])
  const detached=structuredClone(s)
  detached.edges=detached.edges.filter(e=>e.to!==p+'.conditions')
  assert.deepEqual(states(data(validate(detached))),['unknown','unknown','unknown','unknown','unconditioned'])
  assert.deepEqual(states(data(s)),states(before))
 }
})

test('All 26 original 1.4.1 course fixtures reopen without touching notes, IDs, hints or attached ink; optional B4 upgrade is copy-only',async()=>{
 const folder=new URL('../../courseTools/original-1.4.1/',import.meta.url)
 const sums=Object.fromEntries((await readFile(new URL('SHA256SUMS.txt',folder),'utf8')).trim().split('\n').map(line=>{const [sha,file]=line.split('  ');return [file,sha]}))
 assert.equal(Object.keys(sums).length,26)
 for(const key of keys){
  const file=key+'.json',raw=await readFile(new URL(file,folder))
  assert.equal(createHash('sha256').update(raw).digest('hex'),sums[file])
  const doc=JSON.parse(raw),first=doc.nodes.find(n=>n.type==='atg')
  doc.study.initial='my own explanation'
  doc.study.hints=2
  doc.study.variants=['failed prediction','revised prediction']
  doc.ink=emptyInk()
  doc.ink.strokes.push(attachStroke(makeStroke({id:'ink-fixture',input:'pen',points:[[0,0,0,.25],[3,5,12,.8]]}),first))
  const normal=migrateScene(doc).scene
  assert.deepEqual(normal,doc)
  const upgraded=migrateScene(doc,{upgradeConditions:true}).scene
  assert.deepEqual(upgraded.ink,doc.ink)
  assert.deepEqual(upgraded.study,doc.study)
  assert.deepEqual(upgraded.nodes.map(n=>n.id),doc.nodes.map(n=>n.id))
  assert(!doc.edges.some(e=>e.to.endsWith('.conditions')))
  assert.equal(upgraded.edges.length-doc.edges.length,['ATG-B4','ATG-10'].includes(key)?1:0)
  assert.deepEqual(migrateScene(upgraded,{upgradeConditions:true}).scene,upgraded)
 }
})
