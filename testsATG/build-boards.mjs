// Teaching content assembly only. This tool never opens a user profile,
// migrates a learner response or changes any of the original lesson templates.
// Run --check in CI (default); pass --write to regenerate the four JSON files.
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {nativeCourseAsset} from '../courseTools/refresh-native-course-assets.mjs'

const base='../app/'
const file=x=>new URL(base+x,import.meta.url)
const lessons=x=>file('public/courses/atg/'+x)
const {node,edge,validate,bounds}=await import(file('public/core.js'))
const {remapEvidence}=await import(file('public/atg-runtime.js'))
const {evaluateScene}=await import(file('public/compute.js'))
const {validateMath}=await import(file('public/math.js'))
globalThis.katex=createRequire(file('package.json'))('katex')
const {boardLessons}=await import(lessons('boardlessons.js'))

const W=1297,STEP=1387
const accent=['#dceafa','#d9efea','#efe7f8','#f7e9d8']
const pad=i=>String(i).padStart(2,'0')
const readLesson=async id=>JSON.parse(await readFile(lessons(id+'.json'),'utf8'))
const get=(doc,id)=>{
 const n=doc.nodes.find(n=>n.id===id)
 assert(n,doc.docId+' requires '+id)
 return n
}
function localTools(doc,index){
 const {nodes,edges}=structuredClone(doc)
 const strip=new Set(['question','scratch'])
 const source={nodes:nodes.filter(n=>!strip.has(n.id)&&!n.id.startsWith('teach-')&&!n.id.endsWith('-points')),edges:edges.filter(e=>!e.id.startsWith('via-')&&!e.id.startsWith('conditions-'))}
 // Recover the canonical compact placement before the main-board split is
 // applied exactly once, after the namespaced IDs and positions are known.
 for(const n of source.nodes){
   if(n.tool==='T4'&&n.config.mode==='cost'){delete n.config.mode;n.y-=318;n.h=410}
   // Stable original canvas IDs and labels; transform handles the new label.
   if(n.tool==='T9')for(const item of n.config.nodes??[])delete item.requires
 }
 assert(!doc.ink?.strokes?.length&&!doc.ink?.annotations?.length&&!doc.ink?.sources?.length,'Only pristine teaching templates may be assembled; leave learner marks in their own document')
 assert(!doc.study.initial&&!doc.study.variants?.length&&!doc.study.observed&&!doc.study.reason&&!doc.study.next&&!doc.study.transfer,'Unexpected personal study record')
 // The second view has ONE source, from the preceding board area.
 if(index===2){
   source.nodes=source.nodes.filter(n=>n.id!=='sw')
   source.edges=source.edges.filter(e=>e.from!=='sw.tensor')
   const table=get(source,'table')
   const unfolded=structuredClone(table)
   Object.assign(table,{x:0,w:625,name:'切片 · 固定第一轴'})
   Object.assign(table.config,{fixed:{x:0},focus:[0,1,0]})
   Object.assign(unfolded,{x:672,w:625,id:'full',name:'完整展开 · 不丢格子'})
   Object.assign(unfolded.config,{rows:['x'],focus:[0,1,0]})
   source.nodes.push(unfolded)
   // tensor carries the unmodified source; slice is a separate port.
   source.edges.push(edge('table.tensor','full.tensor','data',{id:'e-original-full'}))
 }
 if(index===3){
   get(source,'A').rows=[[1,0],[0,1]]
   get(source,'B').rows=[[1,0,0],[0,1,0],[0,0,1]]
 }
 return source
}
function addGraph(dest,src,prefix,x){
 const map=new Map(src.nodes.map(n=>[n.id,prefix+n.id]))
 const mapped=id=>{assert(map.has(id),'Dangling template reference '+id);return map.get(id)}
 const endpoint=key=>{const [id,port]=key.split('.');return mapped(id)+'.'+port}
 const b=bounds(src.nodes)
 assert(b&&b.w<=W&&b.h<=410)
 for(const n of src.nodes){
  n.id=mapped(n.id)
  n.x+=x+Math.round((W-b.w)/2)-b.x
  n.y-=b.y
  if(n.group)n.group=prefix+n.group
  if(n.refs)for(const [k,ref] of Object.entries(n.refs))if(ref!==null)n.refs[k]=mapped(ref)
  if(n.tool==='T9')for(const ref of n.config.nodes??[]){
   if(ref.object&&!/^(ATG-|LAB-)/.test(ref.object))mapped(ref.object)
  }
  remapEvidence(n,map,false)
  dest.nodes.push(n)
 }
 for(const e of src.edges)dest.edges.push({...e,id:prefix+e.id,from:endpoint(e.from),to:endpoint(e.to)})
}
function lettering(dest,i,j,sec,x,prefix){
 // A real KaTeX formula and normal editable board notes, not a screenshot.
 const put=(type,id,dx,y,w,h,name,color,value)=>dest.nodes.push(
  node(type,x+dx,y,{id:prefix+id,w,h,name,color,...(type==='formula'?{latex:value}:{text:value})})
 )
 put('rect','heading',0,-154,628,51,'板书 · '+sec.title,accent[i-1],
   j===1?boardLessons[dest.study.key].question:'第 '+i+' 板　 /　 '+pad(j)+'　　'+sec.title)
 put('text','idea',0,-92,628,76,'观察', '#233858',sec.line)
 put('formula','formula',650,-154,W-650,138,'数学表达','#193e67',sec.formula)
 put('rect','experiment',0,428,685,92,'动手试一试','#e2f3ef','先写预测　/　'+sec.tryIt)
 put('sticky','scratch',703,428,W-703,92,'手写区 · 先预测，再检验','#fff3b0','【手写推演区】按 B 切手写笔，先写预测再操作验证。')
}
export async function assemble(i){
 const key='ATG-B'+i,book=boardLessons[key]
 assert(book&&book.id===key&&book.sections.length===3,key)
 const doc={schemaVersion:2,docId:'course-'+key,title:'第 '+i+' 板 · '+book.title,
   revision:0,viewport:{x:36,y:193,zoom:.8},nodes:[],edges:[],selection:[],
   study:{version:1,key,initial:'',observed:'',reason:'',next:'',transfer:'',step:0,hints:0,teacher:false,variants:[]}}
 for(let j=1;j<=3;j++){
  const sec=book.sections[j-1],x=(j-1)*STEP,prefix='b'+i+'s'+j+'-'
  const wanted=3*(i-1)+j
  assert.equal(sec.lesson,wanted)
  assert.equal(sec.anchor,'ATG-'+pad(wanted))
  const lesson=validate(await readLesson(sec.anchor),validateMath)
  assert.equal(lesson.study.key,sec.anchor)
  lettering(doc,i,j,sec,x,prefix)
  addGraph(doc,localTools(lesson,wanted),prefix,x)
 }
 if(i===1)doc.edges.push(edge('b1s1-sw.tensor','b1s2-table.tensor','data',{id:'b1s1-e-next-view'}))
 const upgraded=nativeCourseAsset(doc)
 // Add layered whiteboard frames, chapter divider, and Figma hover bubbles for quick hints & answers
 const secColors=['#315cec','#00847a','#4f46e5']
 const uiFrames=[]
 for(let j=1;j<=3;j++){
  const sx=(j-1)*STEP,sec=book.sections[j-1]
  const inSec=upgraded.nodes.filter(n=>!n.id.startsWith('teach-')&&n.x>=sx-40&&n.x<sx+1360&&n.y<650)
  const minX=Math.min(...inSec.map(n=>n.x))-24,minY=Math.min(...inSec.map(n=>n.y))-108
  const maxX=Math.max(...inSec.map(n=>n.x+n.w))+24,maxY=Math.max(...inSec.map(n=>n.y+n.h))+24
  const label=['①','②','③'][j-1]+' '+sec.title
  uiFrames.push(node('frame',minX,minY,{id:'ui-frame-s'+j,w:maxX-minX,h:maxY-minY,name:'分区 '+j+' · '+label,color:secColors[j-1],style:j===2?'solid':'dashed',text:label}))
 }
 const teachNodes=upgraded.nodes.filter(n=>n.id.startsWith('teach-'))
 const tMinX=Math.min(...teachNodes.map(n=>n.x))-24,tMinY=Math.min(...teachNodes.map(n=>n.y))-58
 const tMaxX=Math.max(...teachNodes.map(n=>n.x+n.w))+24,tMaxY=Math.max(...teachNodes.map(n=>n.y+n.h))+24
 uiFrames.push(node('frame',tMinX,tMinY,{id:'ui-frame-teach',w:tMaxX-tMinX,h:tMaxY-tMinY,name:'延伸阅读与教师材料',color:'#64748b',style:'dashed',text:'延伸阅读 · 推导边界、出处与教师参考材料'}))
 const fullW=Math.max(...uiFrames.map(f=>f.x+f.w))-Math.min(...uiFrames.map(f=>f.x))
 const uiDivider=node('divider',uiFrames[0].x,tMinY-46,{id:'ui-divider-mid',w:fullW,h:34,name:'章节分割线',color:'#64748b',text:'上方为三段互动实验板书 · 下方为推导边界与教师参考材料'})
 const f3=uiFrames[2],uiBubbles=[]
 const hintText=upgraded.nodes.find(n=>n.id==='teach-hints')?.text??''
 const ansText=upgraded.nodes.find(n=>n.id==='teach-answer')?.text??''
 if(hintText)uiBubbles.push(node('callout',f3.x+f3.w-116,f3.y+10,{id:'ui-bubble-hints',w:40,h:40,name:'分步提示 · 悬浮查看',color:'#7c3aed',tone:'question',collapsed:true,text:hintText}))
 if(ansText)uiBubbles.push(node('callout',f3.x+f3.w-64,f3.y+10,{id:'ui-bubble-answer',w:40,h:40,name:'参考解答 · 悬浮核对',color:'#059669',tone:'ok',collapsed:true,text:ansText}))
 upgraded.nodes=[...uiFrames,uiDivider,...upgraded.nodes,...uiBubbles]
 validate(upgraded,validateMath)
 const result=evaluateScene(upgraded)
 assert.deepEqual(Object.entries(result.errors),[],key+': '+JSON.stringify(result.errors))
 return upgraded
}
async function run(){
 assert(process.argv.length<=3&&['--write','--check',undefined].includes(process.argv[2]))
 const built=await Promise.all([1,2,3,4].map(assemble))
 for(const doc of built){
   const key=doc.study.key,url=lessons(key+'.json')
   const json=JSON.stringify(doc,null,2)+'\n'
   if(process.argv[2]==='--write')await writeFile(url,json)
   else assert.equal(await readFile(url,'utf8'),json,'Regenerate '+key+' from course sources')
   console.log(key,doc.nodes.length+' nodes',doc.edges.length+' data edges',createHash('sha256').update(json).digest('hex'))
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run()
