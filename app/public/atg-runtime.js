// MathBoard 1.4 | Domain adapters, not course dispatch. The same nodes are
// available in user documents, course copies, tests and the local MCP bridge.
import {defaultMath, standaloneMath, evaluateMath, validateMathConfig} from './atg-math.js'
import * as proof from './atg-proof.js'
import {atgMode} from './tool-identity.js'
const {proofDefaults, computeProof, validateProof}=proof

const fail=msg=>{throw Error(msg)}
const ok=(c,m)=>{if(!c)fail(m)}
const plain=v=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype
const clean=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)
const input=(id,label,...accepts)=>({id,label,accepts,required:false})
const output=(id,label,type='scalar')=>({id,label,type,readOnly:true})
const array=['tensor','matrix','vector']
const tensor=output('tensor','张量','tensor'), matrix=output('matrix','展开矩阵','matrix')
const rank=output('rank','展开秩'),nonzero=output('nonzero','非零格数')
const registry={
 T1:['张量浏览器',[input('tensor','数据',...array)], [tensor,output('slice','切片','tensor'),matrix,rank,nonzero]],
 T2:['索引约束',[input('d','统一档数','scalar')],[tensor,output('groups','参与点组','groups'),nonzero,output('domains','有限域','domains'),output('constraints','等式关系','constraints'),output('tuples','允许元组（预览）','tuples')]],
 T3:['张量网络',[input('left','左端',...array),input('right','右端',...array)],[tensor,matrix]],
 T4:['凸包测量',[input('groups','参与点组','groups'),input('points','点集','points')],[output('geometry','几何条件','geometry'),output('cost','总成本'),output('delta','半周长'),output('diameter','直径'),output('perimeter','周长'),output('area','面积'),output('points','点集','points'),output('measurement','几何测量','measurement')]],
 T5:['局部线性变换',[input('tensor','数据',...array),input('matrix','线性映射','matrix')],[tensor,matrix,rank]],
 T6:['多重度量',[input('a','数 a','scalar')],[output('metric','度量依据','metric'),output('real','实数值'),output('absoluteReal','实绝对值'),output('valuation','有限赋值'),output('pAbsolute','p 进绝对值'),output('differenceReal','差'),output('integerFlag','整数检验'),output('latticeFlag','格点检验')]],
 T7:['渐近比较',[input('cost','基准成本','scalar')],[output('budget','当前预算','budget'),output('per','每份量'),output('conditions','解析条件','conditions')]],
 T8:['双误差与下界',[...['Y','Z','G','L'].map(id=>input(id,id,'tensor','matrix','rationalArray')),input('geometry','几何条件','geometry'),input('metric','首格依据','metric'),input('budget','份数预算','budget')],[output('experiment','检验结果','experiment'),output('lower','可用下界'),output('epsilon','相对误差'),output('residualTensor','残差数组','tensor'),output('residualNorm','残差范数'),output('rankBound','切分秩下界')]],
 T9:['推理依赖图',[input('experiment','实验依据','experiment'),input('conditions','解析条件','conditions')],[output('proof','依赖状态','proof')]]
}
// ATG teaching model units describe the mathematics, NOT SI wiring.
const semantics={
 T1:'有限实数数组 · 安全整数消元或浮点阈值秩；计数为项',
 T2:'有限档位 · 档数与允许格数为整数',
 T3:'有限数值张量 · 浮点乘加；格次是运算估计',
 T4:'辅助平面 · 长度为坐标单位；成本按 log₂ 档数加权，浮点',
 T5:'有限实数线性映射 · 浮点乘加与阈值秩',
 T6:'有理数 · 赋值按分数精算；数轴近似，q 为整数层',
 T7:'正整数规模 · 对数以 2 为底；图表及比率为浮点',
 T8:'有理数分解 · 格点精算，范数与下界浮点；仅作条件检验',
 T9:'有限有向依赖 · 离散关系；不是形式化证明'
}
export const toolTitles=Object.freeze(Object.fromEntries(Object.entries(registry).map(([id,[name]])=>[id,name])))
export const validTool=k=>typeof k==='string'&&Object.hasOwn(registry,k)
export function defaultAtg(tool){
 ok(validTool(tool),'未知的表达工具')
 return structuredClone(tool<'T6'?defaultMath(tool):proofDefaults(tool))
}
export function standaloneAtg(tool){
 ok(validTool(tool),'未知的表达工具')
 return structuredClone(tool<'T6'?standaloneMath(tool):(proof.standaloneProof??proofDefaults)(tool))
}
const compareInputs=[input('left','序列 A 来源','function'),input('right','序列 B 来源','function')]
const compareOutputs=[output('leftValue','当前 A'),output('rightValue','当前 B'),output('samples','采样表','series'),output('conditions','计算条件','conditions')]
const residualOutputs=['Y','Z','G','L'].map(k=>output('out'+k,k+' 精确值','rationalArray'))
const mergePorts=(a,b)=>[...new Map([...b,...a].map(p=>[p.id,p])).values()]
export function atgPorts(n,state){
 ok(validTool(n.tool),'表达工具编号无效')
 let [,inputs,outputs]=registry[n.tool]
 let scope=semantics[n.tool]
 const unknownMode=atgMode(n).modeStatus==='unknown'
 if(unknownMode){
  // Retain the known historical port IDs for legacy saved connections. We
  // cannot validate new domain semantics or publish values in this mode.
  scope='模式未识别；配置保留，输出不可用。'
  if(n.tool==='T7'){inputs=mergePorts(inputs,compareInputs);outputs=mergePorts(outputs,compareOutputs)}
  if(n.tool==='T8')outputs=mergePorts(outputs,residualOutputs)
 }else if(n.tool==='T4'&&['measure','points'].includes(n.config.mode)){
   inputs=inputs.filter(p=>p.id==='points')
   outputs=outputs.filter(o=>n.config.mode==='points'?o.id==='points':!['geometry','cost'].includes(o.id))
   scope=n.config.mode==='points'?'点集 · 世界坐标': '凸包 · 坐标单位 u、面积 u² · 浮点计算'
 }
 if(!unknownMode&&n.tool==='T7'&&n.config.mode==='compare'){
   inputs=compareInputs
   outputs=compareOutputs
 }
 if(!unknownMode&&n.tool==='T8'){
   if(n.config.mode==='residual'){
    inputs=inputs.filter(p=>(n.config.operation==='difference'?['Y','Z']:['Y','Z','G','L']).includes(p.id))
    outputs=outputs.filter(o=>['residualTensor','residualNorm','epsilon'].includes(o.id))
    outputs=[...outputs,...(n.config.operation==='difference'?['Y','Z']:['Y','Z','G','L']).map(k=>output('out'+k,k+' 精确值','rationalArray'))]
    scope='同形数组 · 有理数残差与浮点范数'
   }else if(['plane','planar','rank'].includes(n.config.rule)){
    outputs=outputs.filter(o=>n.config.rule==='rank'?o.id!=='lower':o.id!=='rankBound')
   }
 }
 if(n.tool==='T1'&&n.config.measureRank===false)outputs=outputs.filter(o=>o.id!=='rank')
 if(n.tool==='T5'&&n.config.measureRank===false)outputs=outputs.filter(o=>o.id!=='rank')
 return {scope,inputs:inputs.map(p=>({...p,accepts:[...p.accepts]})),outputs:outputs.map(o=>{
   const value=state?.[o.id]
   const shape=o.type==='matrix'&&Array.isArray(value)?[value.length,value[0]?.length??0]:
     o.type==='tensor'?value?.shape:o.type==='scalar'?[1,1]:undefined
   return {...o,...(shape?{shape}:{}),...(unknownMode?{available:false}:state?{available:o.type==='scalar'?Number.isFinite(value):value!==null&&value!==undefined}:{})}
 })}
}
export function computeAtg(n,inputs){
 ok(atgMode(n).modeStatus!=='unknown','模式未识别；不执行计算，保留原配置。')
 const result=n.tool<'T6'?evaluateMath(n.tool,n.config,inputs):computeProof(n.tool,n.config,inputs)
 if(n.tool==='T8'&&n.config.mode==='residual'){
   for(const key of ['Y','Z','G','L'])if(Array.isArray(result[key]))result['out'+key]={shape:[...result.shape],values:result[key].flat(Infinity)}
 }
 if(n.tool==='T9')result.proof={gaps:result.gaps,order:result.order,focus:result.focus,nodes:result.nodes?.map?.(({id,applicability,verification})=>({id,applicability,verification}))??[]}
 return result
}
export function readAtgOutput(n,state,key){
 const meta=atgPorts(n,state).outputs.find(o=>o.id===key)
 ok(meta&&meta.available,n.name+' 的「'+(meta?.label??key)+'」暂不可用，不能将其当作 0 或沿用旧值')
 const value=state[key]
 if(meta.type==='scalar')ok(Number.isFinite(value),'上游数值不可用')
 return {...meta,value}
}
// Check data, including future nested objects, before domain parsers run.
// Stop long numeric literals and prototype keys even on imported boards.
function inspect(x,count,depth=0,parent=''){
 ok(++count.total<=150000&&depth<=20,'输入过大或嵌套过深，请按块拆分')
 if(typeof x==='number')ok(Number.isFinite(x),'请使用有限数值')
 else if(typeof x==='string')ok(clean(x,16384),'配置文字过长或含非法字符')
 else if(Array.isArray(x)){
   ok(x.length<=131072,'输入数组过大')
   for(const v of x)inspect(v,count,depth+1)
 }else if(x!==null&&typeof x!=='boolean'){
   ok(plain(x),'仅允许普通 JSON 数据')
   for(const [k,v] of Object.entries(x)){
     ok(clean(k,100)&&!['__proto__','prototype','constructor'].includes(k)&&!(k==='shared'&&parent!=='fixed'),'无效配置键或冒充计算来源：'+k.slice(0,60))
     inspect(v,count,depth+1,k)
   }
 }
}
export function validateAtg(n){
 ok(n.atgVersion===1&&validTool(n.tool),'表达工具或格式版本无效')
 ok(plain(n.config),'工具配置须为普通对象')
 inspect(n.config,{total:0})
 ok(JSON.stringify(n.config).length<=524288,'单个工具配置上限 512 Ki 字符；改用稀疏值或分块')
 if(n.inputSnapshots!==undefined){
   ok(plain(n.inputSnapshots),'输入副本的来源须为普通对象')
   for(const [key,v] of Object.entries(n.inputSnapshots)){
    ok(mergePorts(registry[n.tool][1],n.tool==='T7'?compareInputs:[]).some(p=>p.id===key)&&plain(v)&&Object.keys(v).length===3&&
      typeof v.from==='string'&&/^[\w-]{1,70}\.[\w-]{1,70}$/.test(v.from)&&clean(v.label,100)&&
      Number.isSafeInteger(v.revision)&&v.revision>=0,'输入副本的来源格式无效')
   }
 }
 if(n.broken!==undefined){
   const allowed=mergePorts(registry[n.tool][1],n.tool==='T7'?compareInputs:[]).map(p=>p.id)
   ok(Array.isArray(n.broken)&&n.broken.length<=allowed.length&&new Set(n.broken).size===n.broken.length&&n.broken.every(k=>allowed.includes(k)),'丢失的输入记录格式无效')
 }
 if(atgMode(n).modeStatus==='unknown')return
 if(n.tool<'T6')validateMathConfig(n.tool,n.config)
 else validateProof(n.tool,n.config)
}
export {validateStudy} from './study-schema.js'
export function markBroken(n,port){
 if(n?.type!=='atg')return
 n.broken=[...new Set([...(n.broken||[]),port])]
}
export function heal(n,port){
 if(n?.type!=='atg'||!n.broken)return
 n.broken=n.broken.filter(p=>p!==port)
 if(!n.broken.length)delete n.broken
}
export function remapEvidence(n,map,sameDoc){
 if(n.tool!=='T9'||n.type!=='atg')return
 for(const item of n.config.nodes??[]){
  if(map.has(item.object))item.object=map.get(item.object)
  else if(!sameDoc&&item.object&&!/^(ATG-|LAB-)/.test(item.object))item.object=''
 }
}
