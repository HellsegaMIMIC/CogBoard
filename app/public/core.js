import * as graphModule from './compute.js'
import {kinds,toolFor,toolDescriptor} from './tool-catalog.js'
import {validateStudy} from './study-schema.js'
import {validateOrigin,validateBatches,retainCompleteOrigins,remapOrigin} from './experiment-origin.js'
// Shared document model. No DOM dependencies.
import {validateInk,removeInkTargets,inkForCopy,pasteInk,inkSummary,syncInk} from './ink.js'
import {evaluateScene,portSchema,assertAcyclic,renameScalarReferences,graphTypes,operations,scienceOperations} from './compute.js'
export {kinds} from './tool-catalog.js'
export const id = (prefix='n') => prefix+'-'+crypto.randomUUID().slice(0,13)
export const clone = value => structuredClone(value)
export const assert = (truth,msg) => { if (!truth) throw Error(msg) }
export const validId = (key,label='ID') => assert(typeof key==='string' && /^[\w-]{1,70}$/.test(key) && !['__proto__','prototype','constructor'].includes(key),label+' 格式错误')
export const stringOK = (s,len,label) => assert(typeof s==='string' && s.length<=len && !/[\x00-\x08\x0B\x0C\x0E-\x1f]/.test(s) && !/<\s*(?:[a-z]|!|\?|\/)[^>]*>/i.test(s) && !/(?:javascript|vbscript)\s*:/i.test(s),label+' 含非法标记、控制字符或超长')
export const codeOK = (s,len=12000,label='代码内容') => assert(typeof s==='string' && s.length<=len && !/[\x00-\x08\x0B\x0C\x0E-\x1f]/.test(s),label+' 含控制字符或超长')
export const urlOK = (u,label='链接地址') => {
  stringOK(u,2048,label)
  assert(!/\s/.test(u),label+' 不能包含空格或换行')
  let parsed
  try{parsed=new URL(u)}catch{throw Error(label+' 格式无效')}
  assert((parsed.protocol==='https:'||parsed.protocol==='http:')&&parsed.hostname,label+' 仅支持 http:// 或 https:// 网址')
}
export const num = (n,lo,hi,label) => assert(Number.isFinite(n)&& n>=lo && n<=hi,label+' 必须在 '+lo+' 到 '+hi+' 之间')
function fields(o,allowed,label='数据') {
  assert(o && typeof o==='object' && !Array.isArray(o) && Object.getPrototypeOf(o)===Object.prototype,label+' 须为普通对象')
  for (const k of Object.keys(o)) assert(allowed.includes(k),label+' 未知字段 '+k.slice(0,60))
}
export function empty(title='无标题白板') {
  return {schemaVersion:2,docId:id('doc'),title,revision:0,viewport:{x:0,y:0,zoom:1},nodes:[],edges:[],selection:[]}
}
export const byId=(s,key)=>s.nodes.find(n=>n.id===key)
export const idsOf=e=>[e.from.split('.')[0],e.to.split('.')[0]]
export const linked=(s,n)=>s.edges.find(e=>e.kind==='data'&&e.to===n.id+'.matrix')
export function rowsFor(s,n){
 const [source,port]=linked(s,n)?.from.split('.')??[]
 if(!source)return null
 const computed=evaluateScene(s)
 return (computed.atg[source]?computed.atg[source][port]:computed.values[source])??null
}
const named=n=>!!toolDescriptor(n.type)?.symbol
export function freshSymbol(s,root='p'){
 const used=new Set(s.nodes.filter(named).map(n=>n.symbol))
 if(!used.has(root))return root
 for(let i=2;i<2000;i++){const candidate=root.slice(0,32-String(i).length)+i;if(!used.has(candidate))return candidate}
 throw Error('无法创建唯一参数名')
}
export const ports=['top','left','bottom','right']
export function point(n,port,direction,scene){
  if(direction==='in'){
    const inputs=portSchema(n,scene).inputs.slice(0,20), i=inputs.findIndex(p=>p.id===port)
    return [n.x,n.y+n.h*(i<0?.5:(i+1)/(inputs.length+1))]
  }
  if(direction==='out'){
    const outputs=portSchema(n,scene).outputs,i=outputs.findIndex(o=>o.id===port)
    if(outputs.length>1&&i>=0)return [n.x+n.w,n.y+n.h*(i+1)/(outputs.length+1)]
  }
  if(direction==='out')return [n.x+n.w,n.y+n.h*.72]
  if(port==='top')return [n.x+n.w/2,n.y]
  if(port==='bottom')return [n.x+n.w/2,n.y+n.h]
  if(port==='left'||port==='matrix')return [n.x,n.y+n.h/2]
  return [n.x+n.w,n.y+n.h/2]
}
export function bounds(nodes){
  if(!nodes.length)return null
  const x=Math.min(...nodes.map(n=>n.x)),y=Math.min(...nodes.map(n=>n.y))
  return {x,y,w:Math.max(...nodes.map(n=>n.x+n.w))-x,h:Math.max(...nodes.map(n=>n.y+n.h))-y}
}
export function node(type,x,y,extra={}){
  assert(typeof type==='string'&&Object.hasOwn(kinds,type),'未知对象类型')
  const [w,h,name,data]=kinds[type]
  const defaults=Object.fromEntries(Object.entries(clone(data)).filter(([,v])=>v!==undefined))
  const d=toolDescriptor(type),impl=toolFor(type);
  assert(d.group==='basic'||impl,'请先加载受信工具：'+type)
  Object.assign(defaults,impl?.defaults?.(extra))

  return {id:id(),type,x,y,w,h,name,hidden:false,locked:false,group:null,color:({rect:'#e8efff',text:'#24344e',formula:'#192239',sticky:'#fff3b0',callout:'#315cec',link:'#315cec',code:'#315cec',frame:'#64748b',ellipse:'#e0f2fe',diamond:'#fef3c7',divider:'#94a3b8'})[type]||'#315cec', ...defaults,...extra}
}
export function edge(from,to,kind='visual',extra={}){
  return {id:id('e'),from,to,kind,label:'',arrow:true,...extra}
}
export const generic=['id','type','x','y','w','h','name','hidden','locked','group','color']
export function nodeFields(d){return [...generic,'experimentOrigin',...(d.extras??[]),...(d.group!=='basic'?['toolVersion']:[]),...(d.capabilities.includes('compute')?['broken','unit']:[]),...(d.namedRefs?['refs','precision']:[]),...Object.keys(d.kind[3])]}
export function markBroken(n,port){if(n&&toolDescriptor(n.type)?.capabilities.includes('compute'))n.broken=[...new Set([...(n.broken||[]),port])]}
export function heal(n,port){if(n?.broken){n.broken=n.broken.filter(p=>p!==port);if(!n.broken.length)delete n.broken}}
export function validateNode(n,validateMath){
  assert(n && typeof n.type==='string' && Object.hasOwn(kinds,n.type),'对象类型无效')
  const d=toolDescriptor(n.type),impl=toolFor(n.type);
  validateGeometry(n)
  fields(n,nodeFields(d),'对象')
  validateOrigin(n,assert,stringOK)
  if(n.toolVersion!==undefined)assert(Number.isSafeInteger(n.toolVersion)&&n.toolVersion===d.version,'不支持的工具版本');
  // Binding metadata is persisted by the graph and is deliberately absent
  // from the MCP create/update field lists. Keys are names, values stable IDs.
  if(!d.exact&&n.precision!==undefined)assert(n.precision==='approx','实时计算只支持近似值；精确运算请使用科学计算对象')
  if(n.refs!==undefined){
    assert(n.refs&&typeof n.refs==='object'&&Object.getPrototypeOf(n.refs)===Object.prototype,'引用表格式不正确')
    for(const [port,source] of Object.entries(n.refs)){
      validId(port,'引用名');if(source!==null)validId(source,'引用 ID')
    }
  }
  if(n.unit!==undefined)assert(typeof n.unit==='string'&&/^[A-Za-zµΩ°/%·0-9^.-]{1,16}$/.test(n.unit),'单位标识无效');
  if(n.broken!==undefined)assert(Array.isArray(n.broken)&&n.broken.length<=80&&new Set(n.broken).size===n.broken.length&&n.broken.every(k=>typeof k==='string'&&/^[\w-]{1,70}$/.test(k)),'丢失的输入记录无效');
  if(d.group!=='basic'){
    assert(impl,'工具未加载 '+n.type);
    impl.validate?.(n);
    if(d.displayOnly&&validateMath)validateMath(n)
  }else if(['rect','text','sticky','ellipse','diamond','divider'].includes(n.type))stringOK(n.text,5000,'文字')
  else if(n.type==='callout'){
    stringOK(n.text,5000,'文字')
    assert(['note','warn','ok','question'].includes(n.tone),'备注类型无效')
    assert(typeof n.collapsed==='boolean','折叠字段应为布尔值')
    if(n.expandedW!==undefined)num(n.expandedW,24,6000,'展开宽度')
    if(n.expandedH!==undefined)num(n.expandedH,24,6000,'展开高度')
  }else if(n.type==='link'){
    urlOK(n.url,'链接地址')
    stringOK(n.text,1000,'说明文字')
  }else if(n.type==='code'){
    codeOK(n.text,12000,'代码内容')
    assert(['python','javascript','c','bash','spice','text'].includes(n.lang),'代码语言不支持')
    assert(typeof n.highlight==='string'&&n.highlight.length<=120&&/^[\d,\-\s]*$/.test(n.highlight),'高亮行号格式无效（示例：2, 4-5）')
    assert(typeof n.sourceUrl==='string','源码链接格式无效')
    if(n.sourceUrl!=='')urlOK(n.sourceUrl,'源码链接')
  }else if(n.type==='frame'){
    stringOK(n.text,5000,'文字')
    assert(['dashed','solid'].includes(n.style),'画框边框样式无效')
  }else if(n.type==='image')checkImage(n.src)
}
export function validateGeometry(n){
  validId(n.id); stringOK(n.name,100,'名称')
  assert(typeof n.color==='string' && /^#[0-9a-f]{6}$/i.test(n.color),'颜色需要 #RRGGBB')
  num(n.x,-1e6,1e6,'X'); num(n.y,-1e6,1e6,'Y')
  num(n.w,24,6000,'宽度');num(n.h,24,6000,'高度')
  if(n.group!==null) validId(n.group,'组 ID')
  assert(typeof n.hidden==='boolean'&&typeof n.locked==='boolean','锁定、显隐字段应为布尔值')
}
export function checkImage(src){
  assert(typeof src==='string'&&src.length<=8400000 && /^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(src)&&/^[a-z0-9+/]+={0,2}$/i.test(src.split(',')[1])&&src.indexOf(',',24)<0,'仅支持本地 PNG/JPEG（不超过 6 MiB）')
}
export function validateEdge(s,e){
  fields(e,['id','label','arrow','from','to','kind'],'连接')
  validId(e.id);stringOK(e.label,90,'标签'); assert(typeof e.arrow==='boolean','箭头字段无效')
  assert(typeof e.from==='string'&&typeof e.to==='string'&&e.from.split('.').length===2&&e.to.split('.').length===2,'必须指定对象和端口')
  const [a,b]=idsOf(e),source=byId(s,a),target=byId(s,b)
  assert(source && target,'连接端点不存在：'+(!source?a:b).slice(0,75))
  const fr=e.from.split('.')[1],to=e.to.split('.')[1]
  if(e.kind==='visual')assert(a!==b&&ports.includes(fr)&&ports.includes(to),'视觉端口无效，且不能连接自身')
  else {
    assert(e.kind==='data'&&e.arrow,'数据绑定必须为有向连接')
    const output=portSchema(source,s).outputs.find(p=>p.id===fr)
    const input=portSchema(target,s).inputs.find(p=>p.id===to)
    assert(output&&input,'未知数据端口：'+e.from+' → '+e.to+'。请先解除引用旧输入的连线。')
    assert(output.type==='unknown'||input.accepts.includes(output.type),'端口类型不匹配：'+output.type+' → '+input.accepts.join('/')+'。请选择兼容来源。')
    graphModule.checkDataCompatibility?.(output,input)
    assert(!s.edges.some(t=>t.id!==e.id&&t.kind==='data'&&t.to===e.to),'目标已有绑定，请先解除')
  }
}
export function validate(s,validateMath) {
  fields(s,['schemaVersion','docId','title','revision','viewport','nodes','edges','selection','ink','study','coRounds'],'白板')
  validateStudy(s)
  if(s.coRounds!==undefined){
    assert(Array.isArray(s.coRounds)&&s.coRounds.length<=1500,'编辑记录过多')
    assert(Array.isArray(s.nodes),'编辑对象无效')
    const nodes=new Set(s.nodes.map(n=>n?.id))
    let last=0
    for(const r of s.coRounds){
      fields(r,['number','time','items'],'编辑轮次')
      assert(Number.isSafeInteger(r.number)&&r.number>last&&Number.isSafeInteger(r.time)&&r.time>0&&r.time<8640000000000000,'编辑轮次无效')
      last=r.number
      assert(Array.isArray(r.items)&&r.items.length<=2000,'编辑条目无效')
      const seenItems=new Set()
      for(const item of r.items){
        validId(item.id)
        fields(item,['id','sources','kind','edited','action'],'编辑来源')
        assert(item.action===undefined||item.edited===true&&['move','cell','rename','content','resize','color','edit'].includes(item.action),'编辑动作无效')
        assert([undefined,'edge','ink'].includes(item.kind)&&(item.edited===undefined||item.edited===true),'编辑类型无效')
        assert((item.kind||nodes.has(item.id))&&!seenItems.has(item.id)&&Array.isArray(item.sources)&&item.sources.length<=12,'编辑对象无效')
        seenItems.add(item.id)
        for(const id of item.sources)assert(nodes.has(id)&&id!==item.id,'编辑来源无效')
      }
    }
  }
  assert(s.schemaVersion===1||s.schemaVersion===2,'不支持的版本，请用 MathBoard 1 导出')
  validId(s.docId,'文档 ID');stringOK(s.title,100,'文档标题')
  assert(Number.isSafeInteger(s.revision)&&s.revision>=0&&s.revision<1e14,'版本号无效')
  fields(s.viewport,['x','y','zoom'],'视口')
  num(s.viewport.x,-1e7,1e7,'视口 X');num(s.viewport.y,-1e7,1e7,'视口 Y');num(s.viewport.zoom,.25,4,'缩放')
  assert(Array.isArray(s.nodes)&&s.nodes.length<=1500&&Array.isArray(s.edges)&&s.edges.length<=2500,'对象或连接数量超出限制')
  for(const type of new Set(s.nodes.map(n=>n?.type))){
   const d=toolDescriptor(type);if(!d?.maxCount)continue
   const group=s.nodes.filter(n=>n.type===type)
   assert(s.schemaVersion===2&&group.length<=d.maxCount,'工具 '+type+' 数量或文档版本不支持')
   assert(group.reduce((a,n)=>a+(JSON.stringify(n[d.payloadField])?.length??0),0)<=d.maxPayload,'工具配置合计过大，请分板保存')
  }
  const seen=new Set();let total=0
  for(const [key,check] of [['nodes',n=>validateNode(n,validateMath)],['edges',e=>validateEdge(s,e)]])s[key].forEach((n,i)=>{
    try{check(n);assert(!seen.has(n.id),'ID 重复');seen.add(n.id);if(n.src)total+=n.src.length}
    catch(err){throw Error(key+'['+i+'] · '+err.message)}
  })
  validateBatches(s.nodes,assert)
  assert(total<=24000000,'图片合计过大，请压缩图片后导入')
  assert(Array.isArray(s.selection)&&s.selection.length<=1500&&new Set(s.selection).size===s.selection.length&&s.selection.every(k=>seen.has(k)),'选区引用无效')
  assertAcyclic(s,{pin:s.schemaVersion===2})
  if(s.schemaVersion===2)for(const n of s.nodes){
    const d=toolDescriptor(n.type);
    if(d.namedRefs&&!d.exact)n.precision='approx';
    for(const [k,v] of Object.entries(d.normalize??{}))if(n[k]===undefined)n[k]=v;
  }
  validateInk(s)
  return s
}
export function remove(s,keys){
  const gone=new Set(keys)
  removeInkTargets(s,gone)
  if(s.coRounds){
    for(const e of s.edges)if(idsOf(e).some(k=>gone.has(k)))gone.add(e.id)
    for(const r of s.coRounds){
      r.items=r.items.filter(i=>!gone.has(i.id))
      for(const item of r.items)item.sources=item.sources.filter(id=>!gone.has(id))
    }
    // Keep the last sequence number even when its objects were erased.
    s.coRounds=s.coRounds.filter((r,i)=>r.items.length||i===s.coRounds.length-1)
  }
  for(const e of s.edges)if(e.kind==='data'&&gone.has(idsOf(e)[0])&&!gone.has(idsOf(e)[1]))
    markBroken(byId(s,idsOf(e)[1]),e.to.split('.')[1])
  // Tombstones survive a subsequent create, even if the caller deliberately
  // reuses the old display name or ID. Undo restores the entire prior graph.
  for(const n of s.nodes)if(n.refs)for(const [port,id] of Object.entries(n.refs)){
    if(gone.has(id))n.refs[port]=null
  }
  s.nodes=s.nodes.filter(n=>!gone.has(n.id))
  s.edges=s.edges.filter(e=>!gone.has(e.id)&&!idsOf(e).some(k=>gone.has(k)))
  s.selection=s.selection.filter(k=>byId(s,k)||s.edges.some(e=>e.id===k))
}
export function copySet(s,keys){
  const out=clone({...inkForCopy(s,keys),docId:s.docId,nodes:s.nodes.filter(n=>keys.includes(n.id)),edges:s.edges.filter(e=>idsOf(e).every(k=>keys.includes(k)))})
  retainCompleteOrigins(s.nodes,out.nodes)
  for(const e of s.edges)if(e.kind==='data'&&!keys.includes(idsOf(e)[0])&&keys.includes(idsOf(e)[1]))
    markBroken(byId(out,idsOf(e)[1]),e.to.split('.')[1])
  return out
}
export function paste(s,objects,dx=32,dy=32){
  objects=clone(objects)
  const groups=new Map(), map=new Map(), batches=new Map()
  const existing=new Set(s.nodes.filter(named).map(n=>n.symbol))
  const planned={nodes:[...s.nodes,...objects.nodes.filter(named).map(n=>({type:n.type,symbol:n.symbol}))],edges:[]}
  for(const n of objects.nodes.filter(named)){
    const next=existing.has(n.symbol)?freshSymbol(planned,n.symbol):n.symbol
    if(next!==n.symbol){renameScalarReferences(objects,n.id,next);n.symbol=next}
    planned.nodes.push(n);existing.add(next)
  }
  for(const n of objects.nodes)map.set(n.id,id())
  for(const n of objects.nodes){
    remapOrigin(n,map,batches)
    toolFor(n.type)?.remap?.(n,map,objects.docId===s.docId)
    if(n.refs)for(const [port,source] of Object.entries(n.refs)){
      if(map.has(source))n.refs[port]=map.get(source)
      else if(objects.docId!==s.docId||!byId(s,source))n.refs[port]=null
    }
    if(n.group&&!groups.has(n.group))groups.set(n.group,id('g'))
    s.nodes.push({...clone(n),id:map.get(n.id),x:n.x+dx,y:n.y+dy,group:groups.get(n.group)||null,locked:false,hidden:false})
  }
  const port=p=>map.get(p.split('.')[0])+'.'+p.split('.')[1]
  for(const e of objects.edges)s.edges.push({...e,id:id('e'),from:port(e.from),to:port(e.to)})
  pasteInk(s,objects,map,dx,dy)
  s.selection=[...map.values()]
}
export function makeRoom(s,box){
  const result={...box}
  for(let i=0;i<=s.nodes.length;i++){
    const found=s.nodes.filter(n=>!n.hidden && n.x+n.w+18>result.x && result.x+box.w+18>n.x && n.y+n.h+18>result.y && result.y+box.h+18>n.y)
    if(!found.length)break
    result.y=Math.max(...found.map(n=>n.y+n.h))+30
  }
  return result
}
export function snapshot(s,query={},editing=[]){
  fields(query,['ids'],'查询')
  if(query.ids!==undefined){
    assert(Array.isArray(query.ids)&&query.ids.length<=80,'请提供不超过 80 个对象 ID')
    for(const key of query.ids){validId(key);assert(byId(s,key)||s.edges.some(e=>e.id===key),'未知对象 '+key)}
  }
  const computed=evaluateScene(s)
  let heavyBudget=1000000
  const nodes=s.nodes.filter(n=>!query.ids||query.ids.includes(n.id)).map(n=>{
    const out={...n}
    delete out.src
    if(!query.ids && n.text)out.text=n.text.slice(0,150)
    if(!query.ids && n.latex)out.latex=n.latex.slice(0,150)
    const value=computed.values[n.id]
    const specs=portSchema(n,s,computed)
    if(specs.inputs.length||specs.outputs.length)out.ports=specs
    const result=computed.results[n.id]
    const payload=toolDescriptor(n.type)?.payloadField;
    if(payload){
      if(result){const {value:unused,...meta}=result; out.result=meta}
      const size=JSON.stringify([out[payload],value]).length
      if(size<=heavyBudget){
        if(value!==undefined)out.value=value
        heavyBudget-=size
      }else{
        delete out[payload]
        out.truncated='配置或结果太大；请按单个 ID 请求，超限请在白板内查看或导出 JSON'
      }
    }else if(result?.diagnostics?.reusable===false){
      // UI may render the formal equation, but the read API must not publish
      // it in either usable value slot (outer value, result.value).
      const {value:formalValue,...meta}=result
      out.result={...meta,formalValue}
    }else{
      if(value!==undefined)out.value=value
      if(result)out.result=result
    }
    if(computed.pending.some(d=>d.id===n.id))out.pending=true
    if(computed.diagnostics[n.id])out.diagnostics=computed.diagnostics[n.id]
    if(computed.errors[n.id])out.error=computed.errors[n.id]
    if(toolDescriptor(n.type)?.displayOnly)out.displayOnly=true
    toolFor(n.type)?.snapshot?.(n,out,{scene:s,result:computed});
    return out
  })
  return clone({ink:inkSummary(s),schemaVersion:s.schemaVersion,computeSupport:{
    types:[...graphTypes],operations:[...operations],scienceOperations:[...scienceOperations],matrixLimit:[20,20],
    orientations:['column','row'],precision:['approx','exact'],scientificLimit:64,
    notes:'nodes[].ports exposes typed inputs and dimensions. Use .value as output port except for atg: read named ports and use .tensor, .matrix, etc. Study responses are private. Function samples use probe. Calculation uses left/right (scale: scalar on left, solve: matrix and column). Science takes optional .source bound to expression output; choose approx for numeric downstream ports. Formula LaTeX is display only. rc.value is the read-only column [V_A,V_B] (V) at time (ms), not initial. vectorPlot falls back to local v / identity when disconnected; check vectorId and matrixId before interpreting Av.'
  },docId:s.docId,revision:s.revision,title:s.title,viewport:s.viewport,selection:s.selection,editing,nodes,edges:s.edges,dependencies:computed.dependencies})
}
export function prepare(s,batch,validateMath,authorizeAnnotation){
  fields(batch,['requestId','docId','baseRevision','ops'],'请求')
  validId(batch.requestId,'requestId')
  assert(batch.docId===s.docId,'错误文档：请重新授权当前白板')
  assert(batch.baseRevision===s.revision,'修订号冲突，请重新 get_state')
  assert(Array.isArray(batch.ops)&&batch.ops.length>0&&batch.ops.length<=256,'每批 1–256 项')
  const copy=clone(s), changed=new Set(), created=new Set(), removed=new Set(), truncations=new Set()
  const replies=new Map(),sourceIds=new Set()
  let focus=null
  const mutable=k=>{
    const n=byId(copy,k)
    assert(n,'不存在的对象 '+k);assert(!n.locked,'对象已锁定 '+k);return n
  }
  for(let index=0;index<batch.ops.length;index++){
    try {
      const {sources,...op}=batch.ops[index],key=op.id
      if(sources!==undefined){
        assert(Array.isArray(sources)&&sources.length<=12&&['create','update','setCell','move','connect'].includes(op.op),'来源列表无效')
        for(const source of sources){
          const n=byId(s,source)
          assert(n&&!n.hidden&&source!==key,'回应对象不存在或不可见')
          sourceIds.add(source)
        }
        assert(sourceIds.size<=12,'每轮最多标记 12 个来源')
        replies.set(key,[...new Set(sources)])
      }
      if(op.op==='annotate_ink'){
        assert(typeof authorizeAnnotation==='function','未授权手写批注')
        const aid=authorizeAnnotation(copy,op)
        validId(aid,'批注 ID');changed.add(aid);continue
      }
      if(op.op!=='select'&&op.op!=='focus')validId(key)
      // Document-level write permission cannot substitute for ink consent.
      // A batch must not indirectly transform, detach or erase original ink.
      if((op.op==='move'||op.op==='delete'||(op.op==='update'&&['x','y','w','h'].some(k=>k in (op.changes??{}))))
          &&copy.ink?.strokes.some(st=>st.attachment?.targetId===key)){
        throw Error('该对象有手写附注，助手不能间接修改原迹，请由本人在板上操作')
      }
      if(['create','connect'].includes(op.op)){
        assert(!byId(copy,key)&&!copy.edges.some(e=>e.id===key)&&!removed.has(key),'ID 重复或本批已被删除')
      }
      const {op:_,...params}=op
      switch(op.op){
        case 'create':{
          assert(typeof op.type==='string'&&Object.hasOwn(kinds,op.type)&&toolDescriptor(op.type).ai!==false,'类型无效，图片需用户导入')
          fields(op,['op','type','id','x','y','w','h','color','name',...Object.keys(kinds[op.type][3]).filter(k=>op.type!=='rc'||!['ltspice','ltResults'].includes(k))])
          const n=node(op.type,op.x,op.y,named(op)&&op.symbol===undefined?{...params,symbol:freshSymbol(copy,toolDescriptor(op.type).symbol)}:op.type==='rc'?{...params,ltspice:true,ltResults:[]}:params)
          validateNode(n,validateMath)
          const newPos=makeRoom(copy,n)
          n.y=newPos.y
          num(n.y,-1e6,1e6,"请改用更靠近中心的位置")
          copy.nodes.push(n);created.add(key);break
        }
        case 'move':{
          fields(op,['op','id','x','y'])
          const n=mutable(key);Object.assign(n,{x:op.x,y:op.y});validateNode(n,validateMath);break
        }
        case 'update':{
          fields(op,['op','id','changes'])
          const n=mutable(key)
          fields(op.changes,['x','y','w','h','color','name',...Object.keys(kinds[n.type][3]).filter(k=>k!=='src'&&!(toolDescriptor(n.type).aiImmutable??[]).includes(k)),...(toolDescriptor(n.type).capabilities.includes('compute')?['unit']:[])])
          assert(Object.keys(op.changes).length,'缺少 changes')
          assert(toolDescriptor(n.type).ai!==false,'该数据对象为只读来源');
          if(named(n)&&op.changes.symbol!==undefined&&op.changes.symbol!==n.symbol){
            const prev=new Map(copy.nodes.map(x=>[x.id,JSON.stringify(x)]))
            renameScalarReferences(copy,n.id,op.changes.symbol)
            for(const x of copy.nodes)if(prev.get(x.id)!==JSON.stringify(x)){mutable(x.id);changed.add(x.id)}
          }
          if(toolFor(n.type)?.willTruncate?.(n,op.changes))truncations.add(key);
          Object.assign(n,clone(op.changes));validateNode(n,validateMath);break
        }
        case 'setCell':{
          fields(op,['op','id','row','col','value'])
          const n=mutable(key)
          const writer=toolFor(n.type)?.setCell;assert(writer,'此工具没有可编辑的格');
          writer(n,op);validateNode(n,validateMath);break
        }
        case 'connect':{
          fields(op,['op','id','kind','from','to','label','arrow'])
          assert(['visual','data'].includes(op.kind),'请指定连接类型')
          const e=edge(op.from,op.to,op.kind,params)
          validateEdge(copy,e)
          idsOf(e).forEach(mutable)
          if(e.kind==='data')heal(mutable(idsOf(e)[1]),e.to.split('.')[1])
          copy.edges.push(e);break
        }
        case 'disconnect':{
          fields(op,['op','id'])
          const e=copy.edges.find(e=>e.id===key)
          assert(e,'连接不存在');idsOf(e).forEach(mutable)
          if(e.kind==='data'){const target=mutable(idsOf(e)[1]);if(!toolDescriptor(target.type)?.allowLocalUnbind)markBroken(target,e.to.split('.')[1]);}
          remove(copy,[key]);removed.add(key);break
        }
        case 'delete':{
          fields(op,['op','id'])
          mutable(key)
          for(const n of copy.nodes)if(Object.values(n.refs??{}).includes(key)){
            mutable(n.id);changed.add(n.id)
          }
          for(const e of copy.edges.filter(e=>idsOf(e).includes(key))){
            idsOf(e).forEach(mutable)
            changed.add(e.id)
          }
          remove(copy,[key]);removed.add(key);break
        }
        case 'select': case 'focus':{
          fields(op,['op','ids'])
          assert(Array.isArray(op.ids)&&op.ids.length<=1500&&op.ids.every(k=>byId(copy,k)),'指定选区无效')
          if(op.op==='select')copy.selection=[...new Set(op.ids)]
          else focus=op.ids
          break
        }
        default:throw Error('未授权操作')
      }
      if(key)changed.add(key)
    }catch(err){err.index=index;throw err}
  }
  if(!focus&&created.size)focus=[...created]
  if(focus)focus=focus.filter(k=>byId(copy,k))
  copy.revision++
  syncInk(s,copy)
  validate(copy,validateMath)
  // A direct MCP config/connection must resolve now, unlike indirect
  // descendants which are allowed to become visibly invalid after a change.
  const touched=new Set()
  for(const op of batch.ops){
    if(op.op==='create'||op.op==='update'&&op.changes.config!==undefined)touched.add(op.id)
    if(op.op==='connect'&&op.kind==='data')touched.add(op.to.split('.')[0])
  }
  const tools=copy.nodes.filter(n=>toolDescriptor(n.type)?.strictComputed&&touched.has(n.id)&&!n.broken?.length)
  if(tools.length){
    const result=evaluateScene(copy)
    for(const n of tools)assert(!result.errors[n.id],n.id+'：'+result.errors[n.id])
  }
  return {scene:copy,replies,changedIds:[...changed],removed:[...removed],truncations:[...truncations],focus}
}
