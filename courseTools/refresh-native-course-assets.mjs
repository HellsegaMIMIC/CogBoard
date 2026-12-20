// Refresh only the distributed authoring assets, never user IndexedDB/documents.
import {readFile,writeFile,readdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const home=new URL('../app/public/courses/atg/',import.meta.url)
const {lessons,glossary,pages}=await import(new URL('lessons.js',home))
const {labs}=await import(new URL('labs.js',home))
const {boardLessons}=await import(new URL('boardlessons.js',home))
const note=(id,name,text,x,y,w=620,h=132)=>({id,type:'text',name,text,x,y,w,h,color:'#233858',hidden:false,locked:false,group:null})
export function nativeCourseAsset(input){
 const d=structuredClone(input),file=d.study?.key
 if(!file)throw Error('missing study key')
 const key=d.study.key,b=boardLessons[key],l=lessons[Number(key.slice(4))],lab=labs[key.slice(4)]
 const pointTarget=n=>n.tool==='T4'&&n.config.mode!=='measure'&&n.config.mode!=='points'
 for(const n of d.nodes.filter(pointTarget)){
  const id=n.id+'-points'
  if(d.nodes.some(o=>o.id===id))continue
  // Keep the weighted result's external ID; geometry is now owned by a removable source.
  const source={...structuredClone(n),id,y:n.y,h:300,name:'点集与独立凸包测量',config:{mode:'measure',points:structuredClone(n.config.points)}}
  n.config.mode='cost'
  n.y+=318
  n.h=205
  n.name='共享组加权成本'
  d.nodes.push(source)
  // Leave a genuine handwriting area; it cannot sit underneath the lower cost card.
  const scratch=d.nodes.find(q=>q.id===(n.id.endsWith('-plot')?n.id.slice(0,-4)+'scratch':'scratch'))
  if(scratch && scratch.x+scratch.w>n.x && scratch.x<n.x && scratch.y+scratch.h>n.y && scratch.y<n.y+n.h){
   const limit=n.x-scratch.x-17
   if(limit>=100)scratch.w=limit
  }
  d.edges.push({id:'via-'+id,from:id+'.points',to:n.id+'.points',kind:'data',label:'',arrow:true})
 }
 // The old nonlinear calculation was part of the example, not hard-wired in the tool.
 if(key==='LAB-T4'){
  const ng=d.nodes.find(n=>n.id==='reuse')
  if(ng?.config){ng.config.mode='measure';ng.name='测点包络';ng.y=64;ng.h=410;d.nodes=d.nodes.filter(n=>n.id!=='reuse-points');d.edges=d.edges.filter(e=>e.id!=='via-reuse-points')}
 }
 for(const n of d.nodes.filter(n=>n.tool==='T7'))n.config.mode='budget'
 const gId=key==='ATG-B4'?'b4s1-growth':key==='ATG-10'?'growth':null,pId=key==='ATG-B4'?'b4s1-proof':'proof'
 if(gId){
  const n=d.nodes.find(o=>o.id===pId&&o.tool==='T9')
  if(!n||!d.nodes.some(o=>o.id===gId&&o.tool==='T7'))throw Error('wrong live course layout')
  if(!d.edges.some(e=>e.to===pId+'.conditions'))d.edges.push({id:'conditions-'+pId,from:gId+'.conditions',to:pId+'.conditions',kind:'data',label:'',arrow:true})
  for(const k of n.config.nodes)if(k.id==='terms')k.requires=['terms'];else if(k.id==='vanish')k.requires=['ratio','error']
 }
 d.nodes=d.nodes.filter(n=>!n.id.startsWith('teach-'))
 const add=(...p)=>d.nodes.push(note(...p))
 if(b){
  b.sections.forEach((s,i)=>{
   const all=d.nodes.filter(n=>n.id.startsWith('b'+key.slice(-1)+'s'+(i+1)+'-'))
   const x=Math.min(...all.map(n=>n.x))
   add('teach-guide-'+(i+1),'推导与边界 · '+s.title,s.guide,x,734,665,152)
   add('teach-source-'+(i+1),'本段出处 · 第 '+s.lesson+' 课','朗读：'+s.spoken+'\n\n参考：预印本第 '+pages[s.lesson]+' 页，TeX L'+lessons[s.lesson].source.join('–')+'。公式是固定板书，不随数据自动改写。',x+689,734,608,155)
  })
  const x=Math.min(...d.nodes.filter(n=>n.id.startsWith('b'+key.slice(-1)+'s3-')).map(n=>n.x))
  add('teach-prompt','收笔与变式',b.takeaway+'\n\n变式：'+b.transfer+'\n\n'+b.reason,x,945,665,157)
  add('teach-hints','分步提示 · 教师材料',b.hints.map((s,i)=>(i+1)+'　'+s).join('\n'),x,1128,665,160)
  add('teach-answer','参考解答 · 教师材料',b.answer,x,1330,665,174)
  if(gId&&key==='ATG-B4'){
   add('teach-fixed-context','区别固定板书与当前实例','板书上界对满足其假设的输入成立，不是当前关卡的读数。改左侧 mₙ、bₙ、qₙ、误差律后，右侧条件会独立判定；单份误差表并不证明极限。谱下界不依赖项数条件。',0,908,665,144)
  }
 }else if(l){
  add('teach-setup','预测与实验',(l.setup||'')+'\n\n'+l.steps.map((s,i)=>(i+1)+'　'+s).join('\n'),0,914,620,235)
  add('teach-derivation','推导与边界',l.idea+'\n\n'+l.derivation.join('\n\n'),652,914,640,316)
  add('teach-hints','提示 · 教师材料',l.hints.map((s,i)=>(i+1)+'　'+s).join('\n')+'\n\n变式：'+l.transfer,0,1180,620,200)
  add('teach-answer','参考解答 · 教师材料',l.answer+'\n\n参考：预印本第 '+pages[Number(key.slice(4))]+' 页，TeX L'+l.source.join('–')+'。',652,1250,640,205)
  add('teach-terms','术语手记',l.terms.map(t=>glossary[t]).join('\n\n'),0,1410,620,230)
 }else if(lab){
  add('teach-experiment','实验与迁移',lab[2]+'\n\n'+lab[3]+'：'+lab[4],0,914,620,180)
  add('teach-answer','参考解答 · 教师材料',lab[5],652,914,640,180)
 }else throw Error(file+' missing lesson content')
 d.study.presentation='native-v2'
 return d
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 for(const file of await readdir(home)){
  if(!/^(?:ATG-(?:\d\d|B[1-4])|LAB-T[1-9])\.json$/.test(file))continue
  const path=new URL(file,home),doc=nativeCourseAsset(JSON.parse(await readFile(path,'utf8')))
  await writeFile(path,JSON.stringify(doc,null,2)+'\n')
 }
}

