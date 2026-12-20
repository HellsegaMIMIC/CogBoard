import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,writeFile,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createBackupStore} from '../backup-store.mjs'
const vault='a'.repeat(64),other='b'.repeat(64)
const scene=(revision=0,docId='doc-1')=>({schemaVersion:2,docId,title:'实验 : RC / 充电',revision,nodes:[],edges:[],viewport:{x:0,y:0,zoom:1},selection:[]})
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'cogboard-snapshots-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 return createBackupStore(dir)
}
test('automatic backups coalesce, preserve manual copies and rotate independently per board',async t=>{
 const run=await setup(t)
 await run(vault,'save',scene())
 assert.equal((await run(vault,'save',scene())).unchanged,true)
 await run(vault,'pin',scene())
 assert.equal((await run(vault,'pin',scene())).unchanged,true)
 await run(vault,'save',scene(0,'doc-2'))
 await Promise.all(Array.from({length:13},(_,i)=>run(vault,'save',scene(i+1))))
 const {folder,items,keep}=await run(vault,'list',scene())
 assert.equal(keep,10)
 assert.equal(items.length,12)
 assert.equal(items.filter(i=>i.manual).length,1)
 assert.equal(items.filter(i=>!i.current).length,1)
 const versions=[]
 for(const v of items.filter(i=>i.current)){
  const row=await run(vault,'restore',v)
  versions.push(row.scene.revision)
  assert.deepEqual(row.scene,scene(row.scene.revision))
 }
 assert.deepEqual(versions,[13,12,11,10,9,8,7,6,5,4,0])
 for(const name of await readdir(folder)){
  assert.ok(name.endsWith('.json'))
  const file=JSON.parse(await readFile(join(folder,name),'utf8'))
  assert.equal(file.title,scene().title)
 }
})
test('rejects foreign keys, paths, private envelopes and malformed scenes',async t=>{
 const run=await setup(t)
 await assert.rejects(run('../anything','save',scene()),{status:403})
 for(const invalid of [{...scene(),receipts:[]},{...scene(),writer:'secret'},scene(0,'../file'),scene(-1),{}])
  await assert.rejects(run(vault,'save',invalid),{status:400})
 await run(vault,'save',scene())
 const {items}=await run(vault,'list',scene())
 assert.equal((await run(other,'list',scene())).items.length,0)
 await assert.rejects(run(vault,'restore',{key:'../file'}),{status:404})
 await assert.rejects(run(other,'restore',items[0]),{status:404})
})
test('detects corruption, keeps foreign files and regenerates a damaged latest copy',async t=>{
 const run=await setup(t)
 await run(vault,'save',scene())
 const {folder,items}=await run(vault,'list',scene())
 const old=join(folder,(await readdir(folder))[0])
 await writeFile(old,'changed')
 await writeFile(join(folder,'other.json'),'foreign')
 await assert.rejects(run(vault,'restore',items[0]),{status:409})
 assert.equal((await run(vault,'save',scene())).unchanged,false)
 for(let i=1;i<=11;i++)await run(vault,'save',scene(i))
 assert.equal(await readFile(old,'utf8'),'changed')
 assert.equal(await readFile(join(folder,'other.json'),'utf8'),'foreign')
})
