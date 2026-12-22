// Trusted, local and declarative. No implementations are imported here.
import {identityEntries} from './tool-identity.js'
const n={type:'number'}, s={type:'string'}, obj={type:'object'}, arr={type:'array'}
const f=(name,value)=>({[name]:value})
const item={anyOf:[n,s]},values={type:'array',minItems:1,maxItems:20,items:item}
const define=(type,title,category,icon,key,w,h,fields={},group='basic',extra={})=>{
 const schemas=extra.schemas??Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,Array.isArray(v)?arr:typeof v==='number'?n:typeof v==='string'?s:obj]))
 return Object.freeze({id:type,type,version:1,title,category,icon,key,group,depends:[],capabilities:group==='basic'?['edit']:['edit','read','compute'],...extra,kind:Object.freeze([w,h,title,Object.freeze(fields)]),schemas:Object.freeze(schemas)})
}
export const manifest=Object.freeze([
 define('arrow','箭头','基本','ArrowRight','A',190,42),
 define('text','文字','基本','Type','T',236,92,{text:'我的猜想'}),
 define('sticky','便签','基本','StickyNote','Y',224,184,{text:'记下想法'}),
 define('callout','备注','基本','MessageSquareText','W',40,40,{text:'补充说明或注意事项',tone:'note',collapsed:true,expandedW:undefined,expandedH:undefined},'basic',{schemas:{text:s,tone:{enum:['note','warn','ok','question']},collapsed:{type:'boolean'},expandedW:n,expandedH:n}}),
 define('link','链接','基本','Link2','',280,88,{url:'https://example.com',text:''},'basic',{schemas:{url:s,text:s}}),
 define('code','代码块','基本','Code2','',380,196,{text:'# 输入核心代码片段\n',lang:'python',highlight:'',sourceUrl:''},'basic',{schemas:{text:s,lang:{enum:['python','javascript','c','bash','spice','text']},highlight:s,sourceUrl:s}}),
 define('rect','矩形','基本','Square','R',200,112,{text:''}),
 define('ellipse','椭圆','基本','Circle','O',184,118,{text:''}),
 define('diamond','菱形','基本','Diamond','D',196,132,{text:''}),
 define('frame','分区画框','基本','Frame','',440,300,{text:'分区标题',style:'dashed'},'basic',{schemas:{text:s,style:{enum:['dashed','solid']}}}),
 define('divider','分割线','基本','SeparatorHorizontal','',420,36,{text:''}),
 define('image','参考图','基本','Image','I',260,180,{src:''},'basic',{ai:false}),
 define('formula','公式','数学','Sigma','F',270,112,{latex:'\\frac{x^2+1}{2}'},'formula',{displayOnly:true,capabilities:['edit','read']}),
 define('matrix','矩阵','数学','Grid3X3','M',270,198,{rows:[[2,1],[1,2]]},'math',{namedRefs:true,schemas:{rows:{type:'array',minItems:1,maxItems:20,items:values}}}),
 define('scalar','数值与参数','数学','Hash','P',238,152,{symbol:'p',source:'2'},'math',{namedRefs:true,symbol:'p',schemas:{symbol:s,source:item}}),
 define('function','命名函数','数学','FunctionSquare','N',290,182,{symbol:'f',parameter:'x',source:'x^2',probe:2},'math',{namedRefs:true,symbol:'f'}),
 define('vector','向量','数学','MoveUpRight','U',254,195,{values:[1,2],orientation:'column',projection:undefined},'math',{namedRefs:true,normalize:{orientation:'column'},schemas:{values,orientation:{enum:['row','column']},projection:arr}}),
 define('science','科学计算','数学','FlaskConical','S',336,228,{operation:'exact',precision:'exact',source:'1/3+1/6',variable:'x',rows:undefined,lower:undefined,upper:undefined,point:undefined,variables:undefined},'math',{namedRefs:true,exact:true,schemas:{operation:s,precision:s,source:s,variable:s,rows:arr,lower:item,upper:item,point:arr,variables:arr}}),
 define('calculation','线性代数运算','数学','Calculator','C',290,210,{operation:'multiply',projection:undefined},'math',{namedRefs:true,schemas:{operation:s,projection:arr}}),
 define('vectorPlot','向量变换','可视化','Axis3D','G',386,348,{v:[1,2],projection:undefined},'math',{namedRefs:true,schemas:{v:values,projection:arr}}),
 define('functionPlot','函数图','可视化','ChartSpline','K',386,320,{expr:'sin(x)',k:undefined,curves:undefined,probe:undefined},'math',{namedRefs:true,schemas:{expr:s,k:n,curves:arr,probe:n}}),
 define('rc','双节点 RC','电路','CircuitBoard','E',720,460,{initial:[1,0],time:0,speed:1,step:0,ltspice:undefined,ltResults:undefined},'rc',{units:'电压 V · 时间 ms · 固定 1 kΩ / 1 μF',required:['initial','time','speed','step'],aiImmutable:['ltspice','ltResults'],schemas:{initial:{type:'array',minItems:2,maxItems:2,items:{type:'number',minimum:-1,maximum:1}},time:{type:'number',minimum:0,maximum:5},speed:{type:'number',minimum:0.1,maximum:10},step:{type:'integer',minimum:0,maximum:3},ltspice:{const:true},ltResults:arr}}),
 define('atg','表达工具','ATG','Boxes','',430,392,{tool:'T1',config:undefined,atgVersion:1},'atg',{extras:['broken','inputSnapshots'],strictComputed:true,allowLocalUnbind:true,schemas:{tool:{enum:Array.from({length:9},(_,i)=>'T'+(i+1))},config:obj,atgVersion:{const:1}},aiImmutable:['tool','atgVersion'],formatVersionKey:'atgVersion',variantField:'tool',maxCount:64,maxPayload:4194304,payloadField:'config'}),
 define('waveform','采样曲线','电路','Activity','',460,288,{snapshot:undefined,displayTimeUnit:'ms'},'wave',{ai:false,fileAction:true,maxCount:32,maxPayload:8388608,payloadField:'snapshot'}),
 define('externalSource','外部仿真源','外部连接','PlugZap','',356,352,{sourceId:'',params:undefined,ltArchive:undefined},'external',{ai:false,schemas:{sourceId:s,params:obj,ltArchive:obj}}),
 define('externalPlot','波形示波器','外部连接','ChartSpline','',578,378,{frozen:undefined},'external',{ai:false,schemas:{frozen:arr},payloadField:'frozen',maxCount:18,maxPayload:8388608,allowLocalUnbind:false}),
 define('circuitBench','电路原理图','电路研习','Cpu','',560,468,{circuitId:'01',params:{},time:0,selectedPart:'',ltspice:undefined,ltResults:undefined,ascFile:undefined,probes:undefined},'circuitLab',{ai:false,schemas:{circuitId:s,params:obj,time:n,selectedPart:s,ltspice:{const:true},ltResults:arr,ascFile:s,probes:arr}}),
 define('circuit3d','3D 元件板','电路研习','Box','',480,418,{circuitId:'01',params:{},time:0,selectedPart:'',showTags:true,ltspice:undefined},'circuit3d',{ai:false,schemas:{circuitId:s,params:obj,time:n,selectedPart:s,showTags:{type:'boolean'},ltspice:{const:true}}}),
 define('nnDataset','数据集','数据与学习','Table2','',436,375,{config:{features:[[0,0],[0,1],[1,0],[1,1]],targets:[[0],[0],[1],[0]],split:['train','train','train','validation']}},'nn',{allowLocalUnbind:true,required:['config'],payloadField:'config',maxCount:24,maxPayload:105000}),
 define('nnNetwork','神经网络编辑器','数据与学习','Network','',410,380,{config:{inputSize:2,layers:[{size:1,activation:'sigmoid'}]}},'nn',{required:['config'],payloadField:'config',maxCount:24,maxPayload:65536}),
 define('nnTrainer','训练控制器','数据与学习','SlidersHorizontal','',432,474,{config:{settings:{learningRate:.2,optimizer:'sgd',loss:'bce',seed:42},sampleIndex:0,runSteps:10}},'nn',{allowLocalUnbind:true,required:['config'],extras:['training'],payloadField:'training',maxCount:12,maxPayload:230000}),
 define('nnGraph','计算图','数据与学习','GitBranch','',463,405,{config:{direction:'forward',layer:0,stage:0}},'nn',{allowLocalUnbind:true,required:['config'],payloadField:'config',maxCount:24,maxPayload:65536}),
 define('nnProbe','数据探针','数据与学习','Activity','',370,317,{config:{path:''}},'nn',{required:['config'],extras:['readings'],payloadField:'readings',maxCount:32,maxPayload:262144}),
 define('snapshot','冻结快照','观察','Camera','',270,132,{sample:undefined},'snapshot',{ai:false,hiddenInCatalog:true}),
 define('double','加倍','测试工具','ArrowUpRight','',244,146,{},'test-double'),
])
// Menu entry IDs are not document types. The four additional entry keys
// instantiate the existing type atg + tool + config.mode tuple.
const atgIcons=Object.freeze({T1:'Table2',T2:'ListTree',T3:'Network',T4:'Triangle','T4-points':'MapPin','T4-cost':'Calculator',
 T5:'Workflow',T6:'Ruler',T7:'ChartSpline','T7-budget':'Scale',T8:'ListChecks','T8-theorem':'BadgeCheck',T9:'GitMerge'})
export const atgEntries=Object.freeze(Object.values(identityEntries).filter(x=>x.variant).map(({id,type,title,variant,mode})=>Object.freeze({
 id,type,variant,...(mode?{mode}:{}),title,version:1,group:'atg',category:'ATG',icon:atgIcons[id]??'Boxes',key:'',
 capabilities:Object.freeze(['edit','read','compute']),depends:Object.freeze([])
})))
const overrides=Object.freeze({
 'T7-budget':Object.freeze({m:'1+0*n',b:'0+0*n',q:'1+0*n',epsilon:'0+0*n',cost:0,start:1,end:20,n:1,view:'per'}),
 'T8-theorem':Object.freeze({Y:[[1]],Z:[[1]],G:[[0]],L:[[0]],source:'array',solve:'check',operation:'decomposition',rule:'plane',cut:[],cutBasis:'sites'})
})
// No source is invented by a menu action. Budget seeds finite, editable
// expressions with no certified asymptotics. Theorem seeds an ordinary array,
// never a certified shared tensor; the geometry port still needs real evidence.
export function atgEntryConfig(id,standalone){
 const entry=atgEntries.find(x=>x.id===id)
 if(!entry)throw Error('未知张量工具入口')
 return {...standalone,...structuredClone(overrides[id]??{}),...(entry.mode?{mode:entry.mode}:{})}
}
export const directory=Object.freeze([...manifest.filter(x=>x.type!=='atg'&&!x.hiddenInCatalog),...atgEntries])
export function discoverTools({visible=[],required=[],authorized=false,loaded=[]}={}){
 return [...directory,...manifest.filter(x=>x.hiddenInCatalog)].map(({id,type,title,category,icon,key,group,version,capabilities,depends,ai,units,hiddenInCatalog})=>({id,type,title,category,icon,key,group,version,capabilities,depends,description:units??title,internal:!!hiddenInCatalog,installed:true,visible:visible.includes(id)||visible.includes(type),required:required.includes(type),loaded:loaded.includes(type)||group==='basic',authorized:!!authorized&&ai!==false}))
}
export function aiToolSchema(){
 const merge=s=>Array.isArray(s)?s:[s], fields={};
 for(const d of manifest.filter(d=>d.ai!==false))for(const [k,schema] of Object.entries(d.schemas)){
  if(!fields[k])fields[k]=schema
  else if(JSON.stringify(fields[k])!==JSON.stringify(schema)){
   const forms=[...merge(fields[k].anyOf??fields[k]),...merge(schema.anyOf??schema)]
   fields[k]={anyOf:forms.filter((x,i)=>forms.findIndex(y=>JSON.stringify(y)===JSON.stringify(x))===i)}
  }
 }
 return {types:manifest.filter(d=>d.ai!==false).map(d=>d.type),fields}
}
