// Trusted built-in templates; none of these routes grants code or tool access.
import {boardLessons} from './courses/atg/boardlessons.js'
const choices=new Map([['linear','线性变换 · 矩阵如何移动向量']])
let catalog=[]
// A new edition opens separately, leaving earlier annotated boards intact.
function storageKey(entry){
 return entry.edition ? entry.key+'-'+entry.edition : entry.key
}
const GROUP_LABEL={
 foundations:'电路基础',
 digital:'数字输入输出',
 analog:'器件、滤波与时钟',
 plc:'工业控制硬件实战'
}
export async function listCourses(){
 const response=await fetch('/courses/index.json',{cache:'no-store'}).catch(()=>null)
 catalog=response?.ok?await response.json():[]
 const [{ALL_BENCH_CIRCUITS},{PLCDEV_GROUPS,PLCDEV_LESSONS,PLCDEV_READER_BOARDS}]=await Promise.all([
  import('./circuit-catalog-data.js'),
  import('./courses/plcdev/curriculum.js')
 ])
 const byId=new Map(ALL_BENCH_CIRCUITS.map(c=>[c.id,c]))
 const indexed=catalog.map((entry,i)=>({...entry,i}))
 const isAkGpt=e=>e.group==='ak-gpt'||(!e.group&&/^AK-(0[0-9]|1[0-2])$/.test(e.key))
 const isAkNano=e=>e.group==='ak-nanochat'||(!e.group&&/^AK-1[34]$/.test(e.key))
 const isAkModern=e=>e.group==='ak-modern'||(!e.group&&/^AK-(1[5-9]|[2-9]\d)$/.test(e.key))
 const mathItems=indexed.filter(e=>!isAkGpt(e)&&!isAkNano(e)&&!isAkModern(e))
 const akGptItems=indexed.filter(isAkGpt)
 const akNanoItems=indexed.filter(isAkNano)
 const akModernItems=indexed.filter(isAkModern)
 const groups=[
  {
   key:'math',
   category:'math',
   title:'数学与线性代数',
   items:[
    ...[...choices].map(([key,title])=>({docId:'course-example-'+key,title,attr:'example',value:key})),
    ...mathItems.map(entry=>({docId:'course-'+storageKey(entry),title:entry.title,attr:'course',value:String(entry.i)}))
   ]
  },
  ...(akGptItems.length?[{
   key:'ak-gpt',
   category:'llm',
   title:'卡帕西 · 从零搭建 GPT（00–12 讲）',
   items:akGptItems.map(entry=>({docId:'course-'+storageKey(entry),title:entry.title,attr:'course',value:String(entry.i)}))
  }]:[]),
  ...(akNanoItems.length?[{
   key:'ak-nanochat',
   category:'llm',
   title:'卡帕西 · nanochat 对话延伸（13–14 讲）',
   items:akNanoItems.map(entry=>({docId:'course-'+storageKey(entry),title:entry.title,attr:'course',value:String(entry.i)}))
  }]:[]),
  ...(akModernItems.length?[{
   key:'ak-modern',
   category:'llm',
   title:'前沿进阶 · 现代架构与推理模型（15–17 讲）',
   items:akModernItems.map(entry=>({docId:'course-'+storageKey(entry),title:entry.title,attr:'course',value:String(entry.i)}))
  }]:[]),
  {
   key:'atg',
   category:'atg',
   title:'算术张量几何 · 四张板书',
   items:Object.entries(boardLessons).map(([key,entry],i)=>({
    docId:'course-'+key,
    title:String(i+1).padStart(2,'0')+' · '+entry.title,
    attr:'atg-course',
    value:key
   }))
  },
  ...PLCDEV_GROUPS.map(g=>({
   key:g.key,
   category:g.key==='foundations'?'foundations':'plcdev',
   title:GROUP_LABEL[g.key]??g.title,
   items:g.ids.filter(id=>byId.has(id)).map(id=>({
    docId:'course-lt-course-'+id,
    title:PLCDEV_LESSONS[id]?.title??byId.get(id).title,
    attr:'lt-course',
    value:id
   }))
  })),
  {
   key:'reader',
   category:'reader',
   title:'真板原理图研读',
   items:Object.values(PLCDEV_READER_BOARDS).map(rb=>({
    docId:'course-reader-'+rb.id,
    title:rb.title.replace(/^真板原理图研读\s*·\s*/,''),
    attr:'reader-course',
    value:rb.id
   }))
  }
 ]
 return groups
}
export async function examplesHtml(docId,saved,escape){
 const response=await fetch('/courses/index.json',{cache:'no-store'}).catch(()=>null)
 catalog=response?.ok?await response.json():[]
 const link=(key,title,attr,value)=>'<button data-'+attr+'="'+escape(value)+'" aria-current="'+(docId==='course-'+key)+'"><span>'+escape(title)+'</span><small>'+(docId==='course-'+key?'当前':saved.has('course-'+key)?'继续':'打开')+'</small></button>'
 const [{ALL_BENCH_CIRCUITS},{PLCDEV_GROUPS,PLCDEV_LESSONS,PLCDEV_READER_BOARDS}]=await Promise.all([
  import('./circuit-catalog-data.js'),
  import('./courses/plcdev/curriculum.js')
 ])
 const byId=new Map(ALL_BENCH_CIRCUITS.map(c=>[c.id,c]))
 const renderGroup=g=>'<div class="ex-group"><div class="section-title">'+escape(g.title)+'</div>'+
  g.ids.filter(id=>byId.has(id)).map(id=>{
   const label=PLCDEV_LESSONS[id]?.title??byId.get(id).title
   return link('lt-course-'+id,label,'lt-course',id)
  }).join('')+'</div>'
 const foundations=PLCDEV_GROUPS.filter(g=>g.key==='foundations')
 const mainCircuit=PLCDEV_GROUPS.filter(g=>g.key!=='foundations')
 const indexed=catalog.map((entry,i)=>({...entry,i}))
 const isAkGpt=e=>e.group==='ak-gpt'||(!e.group&&/^AK-(0[0-9]|1[0-2])$/.test(e.key))
 const isAkNano=e=>e.group==='ak-nanochat'||(!e.group&&/^AK-1[34]$/.test(e.key))
 const isAkModern=e=>e.group==='ak-modern'||(!e.group&&/^AK-(1[5-9]|[2-9]\d)$/.test(e.key))
 const mathItems=indexed.filter(e=>!isAkGpt(e)&&!isAkNano(e)&&!isAkModern(e))
 const akGptItems=indexed.filter(isAkGpt)
 const akNanoItems=indexed.filter(isAkNano)
 const akModernItems=indexed.filter(isAkModern)
 const mathCol=
  '<div class="ex-group"><div class="section-title">数学与线性代数</div>'+
  [...choices].map(([key,title])=>'<button data-example="'+key+'"><span>'+escape(title)+'</span><small>示例</small></button>').join('')+
  mathItems.map(entry=>link(storageKey(entry),entry.title,'course',entry.i)).join('')+'</div>'+
  (akGptItems.length||akNanoItems.length||akModernItems.length?
   '<div class="ex-group"><div class="section-title">大模型与 GPT · 卡帕西</div>'+
   [...akGptItems,...akNanoItems,...akModernItems].map(entry=>link(storageKey(entry),entry.title,'course',entry.i)).join('')+'</div>':'')+
  '<div class="ex-group"><div class="section-title">算术张量几何 · 四张板书</div>'+
  Object.entries(boardLessons).map(([key,entry],i)=>link(key,String(i+1).padStart(2,'0')+' · '+entry.title,'atg-course',key)).join('')+'</div>'+
  '<div class="lt-course-list">'+foundations.map(renderGroup).join('')+'</div>'
 const circuitCol=
  '<div class="lt-course-list">'+mainCircuit.map(renderGroup).join('')+
  '<div class="ex-group"><div class="section-title">真板原理图研读（原图可手写圈画）</div>'+
  Object.values(PLCDEV_READER_BOARDS).map(rb=>link('reader-'+rb.id,rb.title,'reader-course',rb.id)).join('')+'</div></div>'
 return '<div id="examplesCatalog"><div class="ex-head"><button data-act="docs" class="doc-back">‹ 白板菜单</button><strong>内置示例与课程</strong><small>点击直接打开独立白板</small></div>'+
  '<div class="ex-cols"><div class="ex-col">'+mathCol+'</div><div class="ex-col">'+circuitCol+'</div></div></div>'
}
export function courseRoute(index){
 const atg=typeof index==='string',key=atg?index:catalog[index]?.key
 if(typeof key!=='string'||!(atg?/^(ATG-(0[0-9]|1[0-2]|B[1-4])|LAB-T[1-9])$/:/^[a-zA-Z0-9_-]{1,60}$/).test(key))throw Error('无效的课板编号')
 return {template:'/courses/'+(atg?'atg/':'')+key+'.json',docId:'course-'+(atg?key:storageKey(catalog[index])),expectedStudy:atg?key:null,
    position:key==='ATG-00'?'courses':Object.hasOwn(boardLessons,key)?'initial':null,
    restorePosition:key==='ATG-00'?'courses':null}
}
export function sampleRoute(name){
 if(!choices.has(name))throw Error('未知示例')
 return '/examples/'+name+'.json'
}
export function usesBlankPan(doc){return Object.hasOwn(boardLessons,doc.study?.key??'')}
