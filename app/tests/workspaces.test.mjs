import test from 'node:test'
import assert from 'node:assert/strict'
import {makeWorkspace,shortcuts,presets,workspaceStorage} from '../public/workspace.js'
const cmd=(id,key='',command=false)=>({id,title:id,key,command})
const catalog=Object.values(presets).flatMap(p=>p.ids).map(k=>cmd(k))
const storage=()=>{const db=new Map();return {getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v)}}
test('choose or customize workspaces independently of board state; ordered pins and defaults persist',()=>{
 const data=storage(),w=makeWorkspace([...catalog,cmd('matrix')],data),read=()=>makeWorkspace([...catalog,cmd('matrix')],data)
 assert.equal(w.current().id,'notes')
 assert.throws(()=>w.select('constructor'))
 w.select('functions');w.pin('matrix',true);w.move('matrix',-1)
 assert.deepEqual(read().current().ids,w.current().ids)
 assert.equal(w.current().ids.at(-2),'matrix')
 w.customize('微积分');w.pin('matrix',false)
 assert.equal(read().current().title,'微积分');assert(!read().current().ids.includes('matrix'))
 w.removeCurrent();w.select('functions');assert(w.current().ids.includes('matrix'))
 w.reset();assert.deepEqual(read().current().ids,presets.functions.ids)
})
test('reject invalid settings and untrusted names, show trustworthy shortcut reservations',()=>{
 const data=storage()
 data.setItem(workspaceStorage,'{"active":"__proto__","boards":{"__proto__":{"ids":[]},"user-1":{"title":"实验","ids":["text","text","script","constructor"]}}}')
 const w=makeWorkspace(catalog,data)
 assert.equal(w.current().id,'notes');w.select('user-1');assert.deepEqual(w.current().ids,['text'])
 assert.throws(()=>w.pin('not-a-tool',true))
 const b=shortcuts([cmd('select','V',true),cmd('other','V'),cmd('bad','S'),cmd('dup','S')])
 assert.equal(b.keys.v,'select');assert.equal(b.keys.s,undefined);assert.deepEqual(b.conflicts.v,['select','other'])
})
