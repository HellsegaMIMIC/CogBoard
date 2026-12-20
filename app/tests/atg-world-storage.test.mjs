// Byte-level compatibility, migration boundaries and copy safety of course views.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {snapshot,prepare} from '../public/core.js'
import {migrateScene} from '../public/migration.js'
import {serial} from '../public/docs.js'
const course=key=>readFile(new URL('../public/courses/'+key+'.json',import.meta.url))
const archived131=key=>readFile(new URL(key==='01C'?'../../board/01/01C.json':'../../samples/'+key+'.json',import.meta.url))
const atg=async key=>JSON.parse(await course('atg/'+key))
const keys=['welcome','chapter-1','chapter-2','chapter-3','labs','guide','nav']
const positions=Object.fromEntries(keys.map((k,i)=>[k,{x:i*150-.25,y:200-13*i}]))
const roundTrip=doc=>migrateScene(JSON.parse(serial(doc))).scene
test('Archived 01A-01C fixtures and active 01A-01C courses round-trip cleanly with no auto-attached study state; saved viewport is authoritative',async()=>{
 for(const id of ['01A','01B','01C']){
   for(const buf of [await archived131(id),await course(id)]){
     const d=JSON.parse(buf)
     d.viewport={x:-450.125,y:220.25,zoom:.875}
     const restored=roundTrip(d)
     assert.deepEqual(restored,d)
     assert.equal('study' in restored,false)
   }
 }
})
test('All 22 pre-position editions round-trip even without the optional field; edited positions coexist with answers, numerics and saved viewport',async()=>{
 const ids=Array.from({length:13},(_,i)=>'ATG-'+String(i).padStart(2,'0')).concat(Array.from({length:9},(_,i)=>'LAB-T'+(i+1)))
 for(const key of ids){
   const d=await atg(key)
   delete d.study.cardPositions
   d.viewport={x:-117.625,y:41.375,zoom:1.125}
   d.study.initial='private-answer-1'
   d.study.variants=['one','two']
   assert.deepEqual(roundTrip(d),d)
   const snap=snapshot(d)
   assert(!('study' in snap))
   assert(!JSON.stringify(snap).includes(d.study.initial))
   d.study.cardPositions=structuredClone(positions)
   const restored=roundTrip(d)
   assert.deepEqual(restored,d)
   assert.deepEqual(snapshot(restored),snap,'Changing layout alone must not change mathematical output or MCP-visible state')
   restored.study.cardPositions.guide.x=7
   assert.notEqual(d.study.cardPositions.guide.x,7)
 }
})
test('Reject non-finite, out-of-bounds, executable-looking, prototype and extraneous card layout values; retain the unchanged input',async()=>{
 const d=await atg('ATG-05')
 d.study.cardPositions={guide:{x:-1000000,y:1000000}}
 assert.deepEqual(roundTrip(d),d)
 const baseline=serial(d)
 for(const bad of [
   null, [], [0,0], 2, false, 'example', {'guide,nav':{x:1,y:2}},
   ...['__proto__','prototype','constructor','toString','chapter-4','gallery','<script>'].map(k=>({[k]:{x:1,y:1}})),
   ...[null,'bad',{},[0,1],{x:1},{y:2},{x:'1',y:1},{x:true,y:0},{x:null,y:0},{x:NaN,y:0},{x:Infinity,y:0},
   {x:1,y:-1e7},{x:1e6+.5,y:0},{x:1,y:0,w:42},{x:1,y:0,html:'<script>'},{x:1,y:0,['__proto__']:{injected:1}}
   ].map(guide=>({guide}))
 ]){
   const input={...d,study:{...d.study,cardPositions:bad}}
   const copy=structuredClone(input)
   assert.throws(()=>migrateScene(input),JSON.stringify(bad))
   assert.deepEqual(input,copy)
   assert.equal(Object.prototype.injected,undefined)
 }
 for(const changes of [{cardPositions:positions},{study:{cardPositions:positions}}]){
   assert.throws(()=>prepare(d,{docId:d.docId,baseRevision:d.revision,requestId:'unauthorized-view',ops:[{op:'update',id:'sw',changes}]}))
 }
 assert.equal(serial(d),baseline)
})
