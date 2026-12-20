// One-way, copy-only document import. No storage or network side effects.
// 1.1 used untyped vectors and conflated a vector product with a dot product.
// This pass infers only *types*; values are always recomputed by the 1.2 graph.
import {assert,clone,node,edge,makeRoom,validate} from './core.js';
import {assertAcyclic,evaluateScene} from './compute.js';
import {matrixShape,matrixLimit} from './numeric.js';
import {parseExpression,expressionConstants,expressionFunctions} from './expressions.js';

const oldNames=new Set([...expressionFunctions,...expressionConstants,'x']);
const nodeOf=port=>port.split('.')[0];

function migrateSources(n,summary){
 let converted=0,labels=0;
 function expression(source,curve=false){
   if(typeof source!=='string')return source;
   assert(source.length<=240,n.id+'：旧表达式超过 240 字符');
   // The left side of a 1.1 curve was only a cosmetic label. There were no
   // named function calls in the old grammar: p(x+1) meant p*(x+1).
   const label=curve?/^\s*[A-Za-z][A-Za-z0-9_]{0,31}\s*\(\s*x\s*\)\s*=\s*/.exec(source)?.[0]??'':'';
   if(label)labels++;
   const body=source.slice(label.length).replace(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9_]*(?=\s*\()/g,symbol=>{
     if(/^[0-9.]/.test(symbol)||oldNames.has(symbol))return symbol;
     converted++;
     return symbol+'*';
   });
   const migrated=label+body;
   // A compatibility rewrite must still pass all 1.2 resource and grammar
   // limits. Abort rather than truncate a formula or commit a partial import.
   try{parseExpression(migrated,{allowX:curve})}
   catch(e){throw Error(n.id+' 旧式「'+source+'」不能安全迁移：'+e.message+'；请保留原稿，简化后重试')}
   return migrated;
 }
 switch(n.type){
   case 'scalar':n.source=expression(n.source);break;
   case 'vector':n.values=n.values.map(v=>expression(v));break;
   case 'vectorPlot':n.v=n.v.map(v=>expression(v));break;
   case 'matrix':n.rows=n.rows.map(row=>row.map(v=>expression(v)));break;
   case 'functionPlot':
     if(n.expr!==undefined)n.expr=expression(n.expr,true);
     if(n.curves)n.curves=n.curves.map(c=>typeof c==='string'?expression(c,true):{...c,source:expression(c.source,true)});
     break;
 }
 if(converted)summary.push(n.id+'：旧式参数与括号相邻的 '+converted+' 处乘法已显式写为 *，未解释为新函数。');
 if(labels)summary.push(n.id+'：保留旧式曲线标签（不注册同名函数）。');
}
// Upgrade only the recognizable older authored links, never the math
// evaluator. Conditions everywhere are computed by the generic typed port.
function linkLegacyConditions(scene,summary,needsReview){
 if(scene.study?.presentation||!['ATG-B4','ATG-10'].includes(scene.study?.key))return
 const recipes=scene.study.key==='ATG-B4'?[['b4s1-growth','b4s1-proof']]:[['growth','proof']]
 for(const [src,dst] of recipes){
   const source=scene.nodes.find(n=>n.id===src&&n.tool==='T7'),target=scene.nodes.find(n=>n.id===dst&&n.tool==='T9')
   if(!source||!target||target.broken?.includes('conditions')||scene.edges.some(e=>e.to===dst+'.conditions'))continue
   const keys=[['terms',['terms']],['vanish',['ratio','error']]]
   const items=keys.map(([id])=>target.config.nodes?.find(n=>n.id===id&&n.kind==='assumption'))
   if(items.some(x=>!x)||items.some(x=>x.requires))continue
   const candidate=clone(scene)
   const graph=candidate.nodes.find(n=>n.id===dst)
   keys.forEach(([id,facts])=>graph.config.nodes.find(n=>n.id===id).requires=facts.map(id=>({id,method:'analytic'})))
   candidate.edges.push(edge(src+'.conditions',dst+'.conditions','data',{id:'v142-condition-'+dst}))
   try{validate(candidate);scene.nodes=candidate.nodes;scene.edges=candidate.edges;summary.push('新增 '+src+'.conditions → '+dst+'.conditions；已有笔迹、内容和对象 ID 未变。')}
   catch{needsReview.push('原证明图已有定制，未自动接条件线；请在副本手动绑定。')}
 }
}
export function migrateScene(raw,{upgradeConditions=false}={}){
 const scene=clone(raw),summary=[],needsReview=[];
 assert(scene&&[1,2].includes(scene.schemaVersion),'仅支持 MathBoard 1.1 至 1.4.2 已公开格式');
 if(scene.schemaVersion===2){
   validate(scene);
   if(upgradeConditions)linkLegacyConditions(scene,summary,needsReview);
   summary.push('文档格式 2（1.2 / 1.3 / 1.4），已复核绑定 ID、方向及精度。');
   if(scene.study||scene.nodes.some(n=>n.type==='atg'))summary.push('含表达工具或学习记录（扩展 1），请使用 1.4 及以上版本打开。')
   if(scene.ink)summary.push('手写格式 1：'+scene.ink.strokes.length+' 笔、'+scene.ink.sources.length+' 条来源、'+scene.ink.annotations.length+' 条批注。未恢复临时选区授权。');
   return {scene,summary,needsReview};
 }
 assert(scene.study===undefined,'学习记录需要格式 2');
 assert(!Object.hasOwn(scene,'ink'),'手写笔迹必须使用文档格式 2；请保留原稿核对版本');
 assert(Array.isArray(scene.nodes)&&Array.isArray(scene.edges)&&scene.nodes.length<=1500&&scene.edges.length<=2500,'旧稿对象或连接格式/数量无效');
 const lookup=new Map(scene.nodes.map(n=>[n.id,n]));
 const data=scene.edges.filter(e=>e.kind==='data');
 const vectors=[];
 for(const n of scene.nodes){
   assert(!['function','science','atg'].includes(n.type)&&n.refs===undefined&&n.orientation===undefined,'旧稿包含新版字段，请核查 schemaVersion');
   if(n.type==='calculation')assert(['multiply','transpose','determinant'].includes(n.operation),'未知旧版运算');
   if(n.type==='matrix')matrixShape(n.rows);
   if(n.type==='vector'||n.type==='vectorPlot'){
     const v=n.type==='vector'?n.values:n.v;
     assert(Array.isArray(v)&&v.length>0&&v.length<=matrixLimit,'旧向量尺寸无效');
   }
   if(n.type==='functionPlot'&&n.curves!==undefined)assert(Array.isArray(n.curves)&&n.curves.length<=8,'旧曲线组格式无效');
   if(n.type==='vector'){n.orientation='column';vectors.push(n.id)}
   migrateSources(n,summary);
 }
 if(vectors.length)summary.push('旧向量默认列方向 n×1：'+vectors.join('、')+'。');
 for(const e of data){
   const target=lookup.get(nodeOf(e.to));
   if(target?.type==='vectorPlot'&&e.to===target.id+'.vector'){
     e.to=target.id+'.parameter-vector';
     summary.push(e.id+'：旧参数 vector 改用独立标量端口，避免和新版向量输入冲突。');
   }
 }
 const incoming=new Map(data.map(e=>[e.to,e]));
 const output=new Map();
 const column={type:'vector',orientation:'column'},row={type:'vector',orientation:'row'};
 const matrix={type:'matrix'},scalar={type:'scalar'},unknown={type:'unknown'};
 function append(type,near,extra){
   const added=node(type,near.x,near.y+near.h+32,extra);
   const free=makeRoom(scene,added);
   added.y=free.y;
   scene.nodes.push(added);
   return added.id;
 }
 for(const id of assertAcyclic(scene)){
   const n=lookup.get(id);
   if(n.type!=='calculation'){
     output.set(id,n.type==='vector'||n.type==='vectorPlot'?column:{type:n.type});
     continue;
   }
   const link=port=>incoming.get(n.id+'.'+port);
   const read=port=>link(port)?output.get(nodeOf(link(port).from))??unknown:unknown;
   const a=read('left'),b=read('right');
   if(n.operation==='determinant'){output.set(id,scalar);continue}
   if(n.operation==='transpose'){
     if(a.type==='vector'){
       // A 1.1 transpose(vector) produced a genuine 1×n *matrix*, usable by
       // determinant and subsequent matrix products. Keep that concrete
       // type via outer([1],v), not a hidden implicit type conversion.
       const unit=append('vector',n,{values:[1],orientation:'column',locked:true,name:'迁移 · 单位分量'});
       n.operation='outer';
       link('left').to=id+'.right';
       scene.edges.push(edge(unit+'.value',id+'.left','data'));
       summary.push(id+'：旧式转置输出为单行矩阵；显式改为外积 [1] ⊗ v，单位向量 '+unit+'。');
       needsReview.push(id+'：已保留原单行矩阵类型；若只需要行向量，可新建「转置」。');
     }else if(a.type==='unknown')needsReview.push(id+'：旧转置缺少来源，连接前请核查输出方向。');
     output.set(id,matrix);continue;
   }
   if(a.type==='vector'&&b.type==='vector'){
     n.operation='dot';output.set(id,scalar);
     summary.push(id+'：两个旧向量的隐式乘积已改为显式点积。');
   }else if(a.type==='matrix'&&b.type==='matrix')output.set(id,matrix);
   else if((a.type==='vector'&&b.type==='matrix')||(a.type==='matrix'&&b.type==='vector')){
     const left=a.type==='vector',desired=left?row:column;
     if((left?a:b).orientation!==desired.orientation){
       const current=link(left?'left':'right');
       const adapter=append('calculation',n,{operation:'transpose',name:'迁移 · 显式转置'});
       scene.edges.push(edge(current.from,adapter+'.left','data'));
       current.from=adapter+'.value';
       summary.push(id+'：旧乘法按位置隐式指定方向，增加显式转置 '+adapter+' → '+(left?'行':'列')+'向量。');
     }
     output.set(id,desired);
   }else{
     needsReview.push(id+'：旧乘法缺少可判定类型的输入，保留原式与现有连线，请核查方向。');
     output.set(id,unknown);
   }
 }
 scene.schemaVersion=2;
 validate(scene);
 const computed=evaluateScene(scene);
 const implicit=computed.dependencies.filter(d=>d.implicit);
 for(const d of implicit)summary.push('同名引用固定到对象 ID：'+d.from+' → '+d.to);
 for(const d of computed.dependencies.filter(d=>!d.implicit)){
   const dest=lookup.get(nodeOf(d.to));
   if(dest&&['scalar','functionPlot','matrix','vector','vectorPlot'].includes(dest.type)&&d.to!==dest.id+'.matrix')
     summary.push('保留显式绑定（优先于同名参数）：'+d.from+' → '+d.to);
 }
 for(const [key,message] of Object.entries(computed.errors))needsReview.push(key+'：'+message);
 summary.unshift('1.1 → 1.2 副本：保留 '+raw.nodes.length+' 个原对象。log 为十进制，ln 为自然对数；乘除及隐式乘法同级，从左至右。');
 return {scene,summary,needsReview};
}
