// Independent checker input. All measurements come through native core snapshot
// (the same computation path the browser and MCP use), never case literals for results.
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
const core=await import(new URL('../app/public/core.js',import.meta.url))
const {empty,node,edge,validate,snapshot}=core
const scene=empty()
const put=(tool,config={})=>{
  const entry=node('atg',scene.nodes.length*500,0,{atgVersion:1,tool,config})
  assert.equal(entry.tool,tool)
  scene.nodes.push(entry)
  return entry
}
const connect=(from,out,to,input)=>scene.edges.push(edge(from.id+'.'+out,to.id+'.'+input,'data'))
const tripod=(d,h)=>({points:[{id:'x',x:0,y:0},{id:'w',x:1,y:0},{id:'y',x:.5,y:h}],groups:[{id:'a',ports:['x','w','y'],d}]})
const t1=put('T1')
const t2=put('T2',{ports:[{id:'x',name:'x',group:'a',d:2},{id:'w',name:'w',group:'b',d:2},{id:'y',name:'y',group:'a',d:2}],focus:[0,1,0]})
const t3=put('T3')
const t4=[put('T4',tripod(2,Math.sqrt(3)/2)),put('T4',tripod(4,Math.sqrt(3)/2)),put('T4',tripod(4,0))]
const t5=put('T5')
const t6=put('T6')
const t7=[put('T7',{n:16,m:'n^2'}),put('T7',{n:16,m:'2^n'})]
const t8=put('T8')
const shared=put('T2')
connect(shared,'tensor',t1,'tensor')
connect(shared,'tensor',t5,'tensor')
validate(scene)
const snap=snapshot(scene)
const got=n=>{const r=snap.nodes.find(x=>x.id===n.id);assert.ok(r?.value,'Unable to compute '+n.tool+': '+JSON.stringify(r?.error));return r.value}
const z=got(t8)
const exact=text=>{const [a,b]=String(text).split('/').map(Number);return b===undefined?a:a/b}
const ans={
 T1:got(t1).matrix,
 T2:[...got(t2).allowed].sort(),
 T3:got(t3).matrix,
 T4:t4.map(x=>got(x).cost),
 T5:got(t5).tensor.values.flatMap((v,j)=>v!==0?[j.toString(2).padStart(3,'0')]:[]),
 T6:[got(t6).a.valuation,got(t6).b.valuation],
 T7:t7.map(x=>got(x).current.per),
 T8:{z00:exact(z.Z[0][0]),epsilon:z.epsilon,lower:z.lower}
}
await writeFile(resolve(process.argv[2]??'actual.json'),JSON.stringify(ans,null,2)+'\n')
console.log('Exported from native state with',scene.nodes.length,'objects and',scene.edges.length,'data edges.')
