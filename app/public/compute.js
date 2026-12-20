// Typed computation graph. No numeric, RC, ATG, DOM or I/O implementation.
// Implementations are registered by the trusted host and own domain logic.
import {toolDescriptor,toolFor,ensureTools,kinds} from './tool-catalog.js';
export {operations,scienceOperations,mathTypes} from './compute-protocol.js';

const own=(x,k)=>Object.hasOwn(x,k),err=message=>{throw Error(message)};
const dict=()=>Object.create(null),ref=p=>p.split('.')[0],suffix=p=>p.split('.')[1];
const literalInfo=Object.freeze({engine:'MathBoard',version:'1.4.0',precision:'approx'});
const noPorts=()=>({inputs:[],outputs:[]});
const registered=Object.keys(kinds);
export const graphTypes=new Set(registered.filter(type=>toolDescriptor(type).capabilities?.includes('compute')));
export const participates=n=>!!n&&graphTypes.has(n.type);
export const isScientific=n=>!!n&&!!toolFor(n.type)?.isScientific?.(n);
function versionSupported(n){
 const d=toolDescriptor(n.type);
 return d&&(!d.formatVersionKey||d.version===n[d.formatVersionKey]);
}
const impl=n=>n&&versionSupported(n)?toolFor(n.type):undefined;
const identifier=n=>impl(n)?.identifiers?.read?.(n);
export function validateComputeNode(n){impl(n)?.validate?.(n)}

// The asynchronous host may supply only a completed computation. The
// graph is pure and never launches a background task itself.
let lookupScience=()=>null;
export function setScienceResolver(fn){lookupScience=fn??(()=>null)}

function contextFor(n,scene,result,meta,seen,memo){
 const nodes=memo.nodes??=(new Map((scene?.nodes??[]).map(t=>[t.id,t])));
 const links=memo.links??=(new Map((scene?.edges??[]).filter(e=>e.kind==='data').map(e=>[e.to,e])));
 const find=port=>{
   const e=links.get(n.id+'.'+port);
   if(!e)return;
   const parent=nodes.get(ref(e.from));
   if(parent)return {node:parent,port:suffix(e.from),state:result?.states?.[parent.id]};
 };
 return {scene,result,state:result?.states?.[n.id],response:result?.results?.[n.id],meta,upstream:find,
   source(port){
     const x=find(port);
     if(!x||seen.has(x.node.id)||seen.size>=64)return;
     return schema(x.node,scene,result,undefined,seen,memo).outputs.find(o=>o.id===x.port);
   }};
}
function schema(n,scene,result,meta,seen=new Set(),memo=new Map()){
 const adapter=impl(n);
 if(!adapter?.ports)return noPorts();
 if(memo.has(n.id))return memo.get(n.id);
 if(seen.has(n.id))return noPorts();
 seen.add(n.id);
 try{
   const ports=adapter.ports(n,contextFor(n,scene,result,meta,seen,memo));
   memo.set(n.id,ports);
   return ports;
 }finally{seen.delete(n.id)}
}
export function portSchema(n,scene,result){return schema(n,scene,result)}

// Shape slots use null as a wildcard. Units are exact tags; conversion
// must be explicit. Lack of a declared constraint does not convert a value.
export function checkDataCompatibility(output,input){
 if(output.type==='unknown')return;
 if(!input.accepts?.includes(output.type))err('端口类型不匹配：'+output.type+' → '+(input.accepts??[]).join('/')+'。请选择兼容来源。');
 if(input.orientation&&output.orientation&&input.orientation!==output.orientation)err('向量方向不匹配，请先显式转置');
 if(input.unit!==undefined&&(output.unit??null)!==input.unit)
   err('单位冲突：需要 '+(input.unit??'无单位')+'，实际 '+(output.unit??'无单位'));
 if(input.timeUnit!==undefined&&output.timeUnit!==input.timeUnit)
   err('时间单位冲突：需要 '+input.timeUnit+'，实际 '+(output.timeUnit??'无单位'));
 if(!Array.isArray(output.shape))return; // may depend on upstream evaluation
 if(input.shape&&(output.shape.length!==input.shape.length||input.shape.some((d,i)=>d!=null&&d!==output.shape[i])))
   err('维度不匹配：需要 '+input.shape.map(d=>d??'*').join('×')+'，实际 '+output.shape.join('×'));
 if(input.size!==undefined&&output.shape.reduce((a,b)=>a*b,1)!==input.size)err('维度不匹配：需要 '+input.size+' 个分量');
 if(input.maxShape&&output.type==='matrix'&&input.maxShape.some((d,i)=>d!=null&&output.shape[i]>d))err('矩阵端口超过 '+input.maxShape.join(' × ')+' 的上限，请先切片');
}
function graph(scene){
 const nodes=new Map(scene.nodes.map(n=>[n.id,n])), symbols=new Map(),all=new Map(),meta=new Map(),faults=new Map();
 const explicit=new Map(scene.edges.filter(e=>e.kind==='data').map(e=>[e.to,e]));
 const memo=new Map();
 let scientific=0;
 for(const n of scene.nodes){
   if(!participates(n))continue;
   const tool=impl(n);
   if(!tool?.compute){faults.set(n.id,versionSupported(n)?'计算工具尚未加载或不可用':'对象版本不受支持');all.set(n.id,new Map());continue}
   if(tool.isScientific?.(n)&&++scientific>64)err('一份白板最多包含 64 个本地科学运算，请分开保存');
   const name=identifier(n);
   if(name){
     if(symbols.has(name.id))err('标量或函数名「'+name.id+'」重复，请改为唯一名称');
     symbols.set(name.id,n);
   }
   const m=tool.prepare?.(n);
   meta.set(n.id,m);
   all.set(n.id,new Map(schema(n,scene,undefined,m,new Set(),memo).inputs.map(p=>{
     const to=n.id+'.'+p.id;
     return [p.id,{...p,to,e:explicit.get(to)}];
   })));
 }
 const deps=[];
 for(const [id,map] of all){
   const n=nodes.get(id),tool=impl(n);
   for(const t of map.values()){
     const {to,e,symbol}=t;
     // A producer can declare an alternate fallback inactive while a live
     // port is connected. Dormant pins survive without phantom cycles.
     t.dormant=!!tool?.dormant?.(n,t,map);
     if(e){if(!t.dormant)deps.push({from:e.from,to});continue}
     if(!symbol)continue;
     t.pinned=own(n.refs??{},t.id);
     const named=t.pinned?nodes.get(n.refs[t.id]):symbols.get(symbol);
     if(!named)continue;
     if(!t.accepts.includes(identifier(named)?.type)){
       t.mismatch='「'+symbol+'」需要'+(t.accepts[0]==='function'?'函数，不能用标量代替；若是乘法请显式写 *':'标量，不能用函数代替');
       continue;
     }
     t.implicit=named;
     if(!t.dormant)deps.push({from:named.id+'.value',to,implicit:true});
   }
 }
 return {nodes,meta,all,deps,faults};
}
function topological(g){
 const state=new Map(),order=[];
 const name=id=>identifier(g.nodes.get(id))?.id??g.nodes.get(id)?.name??id;
 for(const id of g.all.keys()){
   if(state.has(id))continue;
   // Explicit stack; document limits are independent of JS call depth.
   const stack=[];
   const push=k=>{
     state.set(k,1);
     const parents=[...g.all.get(k)?.values()??[]].filter(t=>!t.dormant).map(t=>t.e?ref(t.e.from):t.implicit?.id).filter(x=>x&&g.all.has(x));
     stack.push({k,parents});
   };
   push(id);
   while(stack.length){
     const head=stack.at(-1);
     if(head.parents.length){
       const parent=head.parents.shift();
       if(state.get(parent)===1){
         const start=stack.findIndex(x=>x.k===parent);
         err('循环依赖：'+[...stack.slice(start).map(x=>name(x.k)),name(parent)].join(' → '));
       }
       if(!state.has(parent))push(parent);
     }else{
       order.push(head.k);state.set(head.k,2);stack.pop();
     }
   }
 }
 return order;
}

export function assertAcyclic(scene,{pin=false}={}){
 const g=graph(scene),order=topological(g);
 if(pin){
   for(const [id,inputs] of g.all){
     // A temporarily missing package never clears stored lexical references.
     if(g.faults.has(id))continue;
     const n=g.nodes.get(id),pins={};
     for(const t of inputs.values()){
       if(!t.symbol)continue;
       if(t.e)pins[t.id]=null;
       else if(t.implicit)pins[t.id]=t.implicit.id;
       else if(t.pinned)pins[t.id]=n.refs[t.id];
       else if(impl(n)?.pinMissing?.(n,t))pins[t.id]=null;
     }
     if(Object.keys(pins).length)n.refs=pins;
     else delete n.refs;
   }
 }
 return order;
}

export function evaluateScene(scene){
 const values=dict(),errors=dict(),curves=dict(),previews=dict(),diagnostics=dict(),results=dict(),vectors=dict(),states=dict();
 const result={atg:dict(),atgInputs:dict(),states,values,errors,curves,previews,diagnostics,results,vectors,dependencies:[],pending:[]};
 let g,order;
 try{g=graph(scene);order=topological(g);result.dependencies=g.deps}
 catch(e){result.error=e.message;return result}
 const fns=new Map(),revision=scene.revision??0;
 const memo=new Map();
 for(const id of order){
   const n=g.nodes.get(id),inputs=g.all.get(id),meta=g.meta.get(id),tool=impl(n);
   const requestId='mb-'+revision+'-'+id;
   const local={...literalInfo,...tool?.origin?.(n,meta,false),revision,requestId,operation:n.operation??n.type,ok:true};
   const context=contextFor(n,scene,result,meta,new Set([id]),memo);
   function input(port,required=true){
     const t=inputs.get(port),source=t?.e?ref(t.e.from):t?.implicit?.id;
     if(!source){
       const broken=n.broken?.includes(port);
       if(broken&&t?.symbol){
         const name=t.accepts[0]==='function'?'函数':'参数';
         err('找不到'+name+'「'+t.symbol+'」；原引用已断开，请手动重新绑定');
       }
       if(broken)err('「'+(t?.label??port)+'」来源已丢失（连接已断开），请重新绑定，或在检查器中确认使用本地数据');
       if(t?.mismatch)err(t.mismatch);
       const fallback=tool?.defaultInput?.(n,t);
       if(fallback!==undefined)return fallback;
       if(!required)return undefined;
       if(t?.symbol){
         const name=t.accepts[0]==='function'?'函数':'参数';
         err('找不到'+name+'「'+t.symbol+'」；'+(t.pinned?'原引用已断开，请手动重新绑定':'请创建同名'+name+'或绑定对应输出'));
       }
       err('请连接「'+(t?.label||port)+'」');
     }
     let r=results[source];
     const parent=g.nodes.get(source),output=t?.e?suffix(t.e.from):'value';
     if(!r?.ok)err('「'+port+'」上游 '+(parent?.name??source)+' 未就绪'+(errors[source]?'：'+errors[source].slice(0,160):''));
     const available=schema(parent,scene,result,g.meta.get(source),new Set([id]),memo).outputs.find(o=>o.id===output);
     if(!available)err('「'+port+'」上游不存在数据端口 '+output);
     if(impl(parent)?.readOutput)r={...r,...impl(parent).readOutput(parent,states[source],output,r)};
     if(r.diagnostics?.reusable===false)err('「'+port+'」的上游为仅供参考的形式表达式，不能直接引用；请按原式校验定义域或提供代入点。');
     checkDataCompatibility(r,t);
     return r.type==='function'?{...r,value:fns.get(source)}:r;
   }
   function accept(response){
     const r={...local,...response};results[id]=r;
     if(!r.ok){errors[id]=r.error?.message??'计算未完成';return}
     if(r.type!=='function'&&r.type!=='functionGroup')values[id]=r.value;
     if(r.diagnostics)diagnostics[id]=r.diagnostics;
   }
   function science(descriptor){
     const r=lookupScience(scene,descriptor);
     if(!r||r.revision!==revision||r.operation!==descriptor.operation){result.pending.push(descriptor);return}
     if(r.ok&&r.precision!==descriptor.precision)err('计算精度模式不匹配，请重试');
     return r;
   }
   try{
     if(g.faults.has(id))throw Object.assign(Error(g.faults.get(id)),{code:'MISSING_TOOL'});
     const response=tool.compute(n,{...context,id,local,requestId,revision,inputs,input,accept,science,
       setState:x=>{states[id]=x},setFunction:f=>fns.set(id,f)});
     if(response!==undefined)accept(response);
   }catch(e){
     accept({...tool?.origin?.(n,meta,true),precision:n.precision??'approx',ok:false,type:null,shape:null,error:{code:e.code||'INPUT',message:e.message}});
   }
 }
 return result;
}

// Bindings are pinned by stable ID. The adapter owns the lexical grammar
// and rewrite; this function commits only after all conflicts are checked.
export function renameScalarReferences(scene,id,nextSymbol){
 const source=scene.nodes.find(n=>n.id===id),name=identifier(source),adapter=impl(source)?.identifiers;
 if(!name||!adapter||name.id===nextSymbol)return;
 adapter.validate(nextSymbol);
 if(scene.nodes.some(n=>n.id!==id&&identifier(n)?.id===nextSymbol))err('标量或函数名「'+nextSymbol+'」重复');
 const from=name.id,targets=new Map(scene.edges.filter(e=>e.kind==='data').map(e=>[e.to,e]));
 const changes=[];
 for(const n of scene.nodes){
   const p=impl(n)?.identifiers;
   if(!p)continue;
   const port=p.port(n,from),nextPort=p.port(n,nextSymbol),bound=targets.get(n.id+'.'+port);
   if(bound?ref(bound.from)!==id:own(n.refs??{},port)&&n.refs[port]!==id)continue;
   const refs=portSchema(n,scene).inputs.filter(t=>t.symbol);
   if(!refs.some(t=>t.symbol===from&&t.accepts.includes(name.type)))continue;
   if(refs.some(t=>t.symbol===nextSymbol)||targets.has(n.id+'.'+nextPort)||p.shadows(n,nextSymbol))
     err('不能重命名：对象「'+(n.name??n.id)+'」已使用名称「'+nextSymbol+'」，请先处理该引用');
   for(const [key,value] of p.rewrite(n,from,nextSymbol))changes.push([n,key,value]);
   if(bound)changes.push([bound,'to',n.id+'.'+nextPort]);
   if(n.refs&&own(n.refs,port)){
     const pins={...n.refs,[nextPort]:n.refs[port]};
     delete pins[port];
     changes.push([n,'refs',pins]);
   }
 }
 for(const [n,key,value] of changes)n[key]=value;
}

// The old synchronous server/Node entry point remains supported. Browser
// applications always load packages by document or explicit user action.
if(typeof process!=='undefined'&&process.versions?.node){
 await Promise.allSettled(registered.filter(type=>toolDescriptor(type).group!=='basic').map(type=>ensureTools([type])));
}
