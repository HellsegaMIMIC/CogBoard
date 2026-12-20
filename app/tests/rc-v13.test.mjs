import {test} from 'node:test'
import assert from 'node:assert/strict'
import {node,empty,edge,validate,snapshot,prepare,byId} from '../public/core.js'

function measured(){
  const doc=empty(),probe=node('rc',0,0,{initial:[-.37,.8],time:Math.log(3)/2})
  const plot=node('vectorPlot',900,0,{v:[7,8]})
  doc.nodes.push(probe,plot)
  doc.edges.push(edge(probe.id+'.value',plot.id+'.vector','data'))
  return {doc:validate(doc),probe,plot}
}
test('1.3 | measurements are derived: neither JSON nor an atomic create/update can write them',()=>{
  const {doc,probe}=measured(),before=JSON.stringify(doc)
  const call=op=>prepare(doc,{requestId:'write',docId:doc.docId,baseRevision:doc.revision,ops:[op]})
  for(const prop of ['value','ports','result','quantity','tau','timeUnit']){
    const bad={ [prop]:[5,5] },copy=structuredClone(doc)
    Object.assign(copy.nodes[0],bad)
    assert.throws(()=>validate(copy),/未知字段/)
    assert.throws(()=>call({op:'update',id:probe.id,changes:bad}),/未知字段/)
    assert.throws(()=>call({op:'create',id:'new',x:0,y:0,type:'rc',...bad}),/未知字段/)
  }
  assert.equal(JSON.stringify(doc),before)
})
test('1.3 | raw precision, source and identity fallback survive round-trip; snapshots are isolated',()=>{
  const {doc,probe,plot}=measured()
  const before=JSON.stringify(doc), snap=snapshot(doc)
  const src=byId(snap,probe.id),view=byId(snap,plot.id),port=src.ports.outputs[0]
  assert.equal(port.time,probe.time)
  assert.equal(port.tau,probe.time)
  assert.equal(port.timeConstantMs,1)
  assert.ok(port.readOnly)
  assert.deepEqual(view.Av,src.value)
  assert.equal(view.transformMode,'identity')
  assert.equal(view.vectorId,probe.id)
  const read=structuredClone(src.value)
  src.value[0]=999;src.initial[0]=1;port.order.reverse()
  assert.equal(JSON.stringify(doc),before)
  const restored=validate(JSON.parse(before))
  assert.deepEqual(byId(snapshot(restored),probe.id).value,read)
  restored.edges=[]
  const fallback=byId(snapshot(restored),plot.id)
  assert.deepEqual(fallback.Av,[7,8])
  assert.equal(fallback.inputMode,'local')
  assert.equal(fallback.vectorId,null)
})
test('1.3 | no data promotion of a visual edge, duplicate source or arbitrary parameter',()=>{
  const {doc,probe,plot}=measured()
  const copy=structuredClone(doc)
  copy.edges=[edge(probe.id+'.right',plot.id+'.left','visual')]
  assert.equal(byId(snapshot(validate(copy)),plot.id).vectorId,null)
  for(const target of ['vector','matrix']){
    const wrong=structuredClone(doc)
    wrong.edges.push(edge(probe.id+'.value',plot.id+'.'+target,'data'))
    assert.throws(()=>validate(wrong),/已有绑定|不匹配/)
  }
  for(const field of ['initial','time','speed']){
    const wrong=structuredClone(doc)
    wrong.edges[0].from=probe.id+'.'+field
    assert.throws(()=>validate(wrong),/未知数据端口/)
  }
})
