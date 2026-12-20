import assert from 'node:assert/strict'
import test from 'node:test'
import {editableScope,guardScope} from '../public/ai-scope.js'
const document={docId:'a',selection:['a','b'],nodes:[{id:'a',x:0,y:0,w:50,h:50},{id:'b',x:400,y:200,w:50,h:50},{id:'c',x:700,y:750,w:50,h:50}],edges:[{id:'e',from:'a.value',to:'c.value'}]}
const request=(...ops)=>({ops})
test('Scoped writes denied without grant, wrong document or outside bounds',()=>{
 const scope=editableScope(document)
 const create={op:'create',id:'addition',type:'text',x:100,y:75,w:100,h:50}
 for(const [grant,state,op] of [[null,document,create],[scope,{...document,docId:'b'},create],[scope,document,{...create,x:600}],
 [scope,document,{...create,x:430}],[scope,document,{op:'update',id:'a',changes:{w:900}}],[scope,document,{op:'delete',id:'a'}],
 [scope,document,{op:'disconnect',id:'e'}],[scope,document,{op:'update',id:'c',changes:{name:'mine'}}]])
  assert.throws(()=>guardScope(grant,state,request(op)),{code:'SCOPE_DENIED'})
 assert.ok(guardScope(scope,document,request(create)))
 assert.throws(()=>guardScope(scope,document,request(create,{op:'update',id:'c',changes:{name:'x'}}),{changedIds:['c']}),{code:'SCOPE_DENIED'})
 assert.throws(()=>guardScope(scope,document,request(create),{changedIds:[],scene:{nodes:[...document.nodes,{...create,y:2000}]}}),{code:'SCOPE_DENIED'})
})
