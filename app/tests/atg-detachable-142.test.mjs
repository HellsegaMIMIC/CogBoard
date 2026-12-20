import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {clone,copySet,empty,paste,remove,validate} from '../public/core.js'
import {evaluateScene} from '../public/compute.js'
import {heal} from '../public/atg-runtime.js'
const load=async path=>JSON.parse(await readFile(new URL('../public/'+path,import.meta.url),'utf8'))
const combo=['tensor','tensor','network','geometry','transform','metric','inference','bounds','inference']
for(let i=1;i<=9;i++)test('T'+i+'B: native explanatory text has no math effect; recipe disconnect + rebind',async()=>{
 const board=await load('courses/atg/LAB-T'+i+'.json'),tpl=await load('combinations/'+combo[i-1]+'.json')
 validate(board);validate(tpl)
 const key=n=>n.type==='atg'&&n.tool==='T'+i
 assert.ok(board.nodes.some(key));assert.ok(tpl.nodes.some(key))
 const math=()=>JSON.parse(JSON.stringify(evaluateScene(board).atg))
 const before=math()
 assert.ok(Object.keys(before).length>=2)
 const explanations=board.nodes.filter(x=>['formula','text','rect'].includes(x.type))
 assert.ok(explanations.length>=3)
 for(const n of explanations){if(n.type==='formula')n.latex='x+3';else n.text='New independently authored explanation.'}
 validate(board)
 assert.deepEqual(math(),before)
 remove(board,explanations.map(n=>n.id));validate(board)
 assert.deepEqual(math(),before)
 const copy=empty();const tool=board.nodes.find(key)
 const allObjects=copySet(board,[tool.id])
 paste(copy,allObjects)
 assert.equal(copy.nodes.length,1);assert.equal(copy.nodes[0].tool,'T'+i)
 assert.equal(copy.nodes.some(n=>n.text||n.latex),false)
 assert.deepEqual(copy.nodes[0].config,tool.config)
 const recipe=empty();paste(recipe,copySet(tpl,tpl.nodes.map(n=>n.id)))
 for(const n of recipe.nodes)n.group=null
 const compiled=()=>JSON.parse(JSON.stringify(evaluateScene(recipe).values))
 const linked=compiled(),snapshot=clone(recipe)
 assert.deepEqual(Object.keys(evaluateScene(recipe).errors),[])
 const selectedEdge=recipe.edges.find(e=>e.to.startsWith(recipe.nodes.find(key).id+'.'))??
  recipe.edges.find(e=>e.from.startsWith(recipe.nodes.find(key).id+'.'))??recipe.edges[0]
 assert.ok(selectedEdge)
 remove(recipe,[selectedEdge.id])
 validate(recipe)
 assert.ok(recipe.nodes.every(n=>n.group===null))
 assert.equal(recipe.edges.length,snapshot.edges.length-1)
 const [target,port]=selectedEdge.to.split('.')
 recipe.edges.push(selectedEdge);heal(recipe.nodes.find(n=>n.id===target),port)
 validate(recipe)
 assert.deepEqual(compiled(),linked)
})
