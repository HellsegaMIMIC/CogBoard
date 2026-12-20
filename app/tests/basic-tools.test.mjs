import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,node,validate,validateNode,prepare} from '../public/core.js'
import {boardNotes} from '../public/board-notes.js'
import {commands,keys,conflicts,searchTools} from '../public/workspace-ui.js'
import {presets} from '../public/workspace.js'
import {aiToolSchema} from '../public/tool-manifest.js'

test('Basic whiteboard tools register cleanly with zero shortcut conflicts',()=>{
 assert.deepEqual(conflicts,{})
 assert.equal(keys.y,'sticky')
 assert.equal(keys.w,'callout')
 assert.equal(keys.o,'ellipse')
 assert.equal(keys.d,'diamond')
 assert.ok(presets.notes.ids.includes('sticky'))
 assert.ok(presets.notes.ids.includes('callout'))
 const schema=aiToolSchema()
 for(const t of ['sticky','callout','frame','ellipse','diamond','divider']){
  assert.ok(schema.types.includes(t),'missing from AI schema: '+t)
  assert.ok(commands.some(c=>c.id===t),'missing from commands: '+t)
 }
 assert.ok(searchTools({text:'便签'}).some(c=>c.id==='sticky'))
 assert.ok(searchTools({text:'批注'}).some(c=>c.id==='callout'))
 assert.ok(searchTools({text:'画框'}).some(c=>c.id==='frame'))
 assert.ok(searchTools({text:'圆形'}).some(c=>c.id==='ellipse'))
 assert.ok(searchTools({text:'流程图'}).some(c=>c.id==='diamond'))
 assert.ok(searchTools({text:'分割线'}).some(c=>c.id==='divider'))
})

test('Basic whiteboard tools validate fields, reject bad values, and integrate with AI ops and boardNotes',()=>{
 const scene=empty('基础白板工具测试')
 const sticky=node('sticky',40,40,{id:'st1',text:'待验证猜想'})
 const callout=node('callout',300,40,{id:'ca1',name:'续流要点',text:'关断时必须提供续流回路。',tone:'warn',color:'#d97706'})
 const hiddenCallout=node('callout',300,220,{id:'ca2',name:'隐藏私密备注',text:'SECRET_NOTE',hidden:true})
 const frame=node('frame',20,20,{id:'fr1',text:'第一阶段\n先猜想再仿真',style:'solid'})
 const ellipse=node('ellipse',600,40,{id:'el1',text:'开始'})
 const diamond=node('diamond',600,200,{id:'di1',text:'电压超标？'})
 const divider=node('divider',40,380,{id:'dv1',text:'第二部分 · 验证'})
 scene.nodes=[frame,sticky,callout,hiddenCallout,ellipse,diamond,divider]
 validate(scene)

 const notes=boardNotes(scene)
 assert.deepEqual(notes.notes.map(n=>n.id),['fr1','st1','ca1','el1','di1','dv1'])
 assert.equal(notes.notes.find(n=>n.id==='ca1').text,'续流要点：关断时必须提供续流回路。')
 assert.ok(!JSON.stringify(notes).includes('SECRET_NOTE'))

 // Reject invalid enum/type values
 assert.throws(()=>validateNode({...callout,tone:'invalid'}),/备注类型无效/)
 assert.throws(()=>validateNode({...callout,collapsed:'yes'}),/折叠字段/)
 assert.throws(()=>validateNode({...callout,expandedW:10}),/展开宽度/)
 assert.throws(()=>validateNode({...callout,expandedH:5}),/展开高度/)
 assert.throws(()=>validateNode({...frame,style:'dotted'}),/边框样式无效/)
 assert.throws(()=>validateNode({...sticky,text:'<script>alert(1)</script>'}),/非法标记/)

 // Default callout starts as compact 40x40 Figma bubble pin
 const defaultPin=node('callout',10,10)
 assert.equal(defaultPin.w,40)
 assert.equal(defaultPin.h,40)
 assert.equal(defaultPin.collapsed,true)

 // AI co-edit create + update works cleanly
 const batch=prepare(scene,{
  requestId:'req-basic-1',
  docId:scene.docId,
  baseRevision:scene.revision,
  ops:[
   {op:'create',type:'sticky',id:'ai-st',x:50,y:460,text:'AI 补充的便利贴',color:'#dcfce7'},
   {op:'create',type:'callout',id:'ai-ca',x:320,y:460,name:'安全提醒',text:'注意耐压裕量',tone:'warn',color:'#d97706'},
   {op:'update',id:'ca1',changes:{collapsed:false,w:292,h:152}}
  ]
 })
 assert.equal(batch.scene.nodes.find(n=>n.id==='ai-st').color,'#dcfce7')
 assert.equal(batch.scene.nodes.find(n=>n.id==='ai-ca').collapsed,true)
 assert.equal(batch.scene.nodes.find(n=>n.id==='ca1').collapsed,false)
 assert.equal(batch.scene.nodes.find(n=>n.id==='ca1').w,292)
})
