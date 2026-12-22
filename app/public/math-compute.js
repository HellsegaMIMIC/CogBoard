// Lazy mathematical adapters. Node kinds and operation formulae stay in
// this package; the graph only understands the common compute protocol.
import {parseExpression,rewriteSymbol,symbolOK} from './expressions.js';
import {matrixLimit,matrixShape,computeRequest,engineInfo} from './engine.js';
import {operations,scienceOperations} from './compute-protocol.js';

const own=(x,k)=>Object.hasOwn(x,k),err=m=>{throw Error(m)};
const isScientific=n=>n.type==='science'||(n.type==='calculation'&&['solve','leastSquares'].includes(n.operation));
const isNamed=n=>n?.type==='function'||n?.type==='scalar';
const expressions=new Map(), labels=/[\x00-\x1f<>]/;
const ref=(p)=>p.split('.')[0];
const options=(allowX,parameter)=>parameter?{allowX,parameter,equation:false}:{allowX};
const compile=(source,allowX,parameter)=>{
 const key=(allowX?'1':'0')+(parameter??'')+':'+source;
 if(expressions.has(key))return expressions.get(key);
 const p=parseExpression(source,options(allowX,parameter));
 if(expressions.size>=512)expressions.delete(expressions.keys().next().value);
 expressions.set(key,p);
 return p;
};
const context=(field,h)=>{
 try{return h()}catch(e){throw Error(field+'：'+e.message)}
};
function cell(source,field){
 if(typeof source==='number'){
   if(!Number.isFinite(source)||Math.abs(source)>1e100)err(field+'必须是绝对值不超过 10¹⁰⁰ 的有限数');
   return null;
 }
 if(typeof source!=='string')err(field+'必须是数字或表达式');
 return context(field,()=>compile(source,false));
}
function projection(v){
 if(v===undefined)return;
 if(!Array.isArray(v)||v.length!==2||v[0]===v[1]||v.some(x=>!Number.isInteger(x)||x<0||x>=matrixLimit))err('分量投影应为两个不同的下标（界面 1–'+matrixLimit+'）');
}
const validList=(v)=>Array.isArray(v)&&v.length>=1&&v.length<=matrixLimit;
const stripCurve=(c)=>typeof c==='string'?{source:c}:c;
const validParam=s=>s==='x'||symbolOK(s);
const isNumericScience=op=>op==='integrate'||op==='gradient';
function validateScience(n){
 if(!scienceOperations.includes(n.operation))err('不支持的科学运算');
 if(!['approx','exact'].includes(n.precision))err('请明确科学运算的精度模式');
 if(isNumericScience(n.operation)&&n.precision!=='approx')err('数值积分与自动微分需要近似模式');
 // First structural boundary. The backend also parses a bounded expression
 // grammar of its own before handing individual operations to a library.
 function checkSource(v,field){
   if(typeof v==='string'&&v.trim().length&&v.length<=512&&/^[a-zA-Z0-9_π.+*/^()−×÷·\s-]+$/.test(v))return;
   err(field+'需要不超过 512 字符的数学表达式');
 }
 function checkCell(v,field){
   if(Number.isFinite(v))return;
   checkSource(v,field);
 }
 if((n.operation!=='symbolicDet'||n.source!==undefined)&&n.source!=='')checkSource(n.source,'输入');
 if(n.operation==='symbolicDet'||n.rows!==undefined){
   matrixShape(n.rows);
   n.rows.forEach((r,i)=>r.forEach((v,j)=>checkCell(v,'第 '+(i+1)+' 行、第 '+(j+1)+' 列')));
 }
 if((n.variable!==undefined||['differentiate','integrate'].includes(n.operation))&&!validParam(n.variable))err('自变量名无效');
 if(n.operation==='integrate'||n.lower!==undefined)checkCell(n.lower,'下限');
 if(n.operation==='integrate'||n.upper!==undefined)checkCell(n.upper,'上限');
 if(n.operation==='gradient'||n.variables!==undefined||n.point!==undefined){
   if(!Array.isArray(n.variables)||!Array.isArray(n.point)||n.variables.length>matrixLimit||
       n.variables.length!==n.point.length||n.variables.some(v=>!validParam(v))||new Set(n.variables).size!==n.variables.length||
       n.point.some(x=>!Number.isFinite(x)&&!(n.operation==='differentiate'&&n.precision==='exact'&&typeof x==='string')))err('变量名须互异，并和有限坐标一一对应');
   if(n.operation==='differentiate'&&n.precision==='exact')
     n.point.forEach(x=>{if(typeof x==='string'){if(x.length>96)err('精确坐标最多 96 字符');checkSource(x,'精确坐标');}});
   if(n.operation==='gradient'&&n.variables.length!==2)err('梯度需要两个变量及对应的两个坐标');
 }
}
function convert(n){
 const parts=[];
 const add=(p,field)=>{if(p)parts.push({p,field})};
 switch(n.type){
   case 'scalar':
     if(!symbolOK(n.symbol))err('参数名以英文字母开头，最多 32 个字符；不能使用 x、常量或函数名');
     add(cell(n.source,'参数 '+n.symbol),'参数 '+n.symbol);
     break;
   case 'function':{
     if(!symbolOK(n.symbol))err('函数名以英文字母开头，不可用 x、常量或内置函数名');
     if(!validParam(n.parameter)||n.parameter===n.symbol)err('形参需为 x 或合法变量名，不能与函数名相同');
     if(typeof n.source!=='string')err('函数右侧需要文字表达式');
     if(n.probe!==undefined&&(!Number.isFinite(n.probe)||Math.abs(n.probe)>1e6))err('请填写 −1000000 到 1000000 的有限读数位置');
     const field='函数 '+n.symbol;
     return {parts:[{p:context(field,()=>compile(n.source,true,n.parameter)),field}],curves:[{label:n.symbol,source:n.source}]};
   }
   case 'science':validateScience(n);break;
   case 'matrix':
     matrixShape(n.rows);
     n.rows.forEach((r,i)=>r.forEach((v,j)=>{
       const f='第 '+(i+1)+' 行、第 '+(j+1)+' 列';add(cell(v,f),f);
     }));break;
   case 'vector': case 'vectorPlot':{
     projection(n.projection);
     if(n.type==='vector'&&n.orientation!==undefined&&!['row','column'].includes(n.orientation))err('向量方向只能为行或列');
     const v=n.type==='vector'?n.values:n.v;
     if(!validList(v))err('向量必须有 1–'+matrixLimit+' 个分量');
     v.forEach((x,i)=>{const f='第 '+(i+1)+' 个分量';add(cell(x,f),f)});
     break;
   }
   case 'functionPlot':{
     if(n.probe!==undefined&&(!Number.isFinite(n.probe)||Math.abs(n.probe)>1e6))err('读数位置 x 需要 −1000000 到 1000000 的有限数');
     if(n.k!==undefined&&(!Number.isFinite(n.k)||Math.abs(n.k)>1e6))err('旧版参数 k 需要 −1000000 到 1000000 的有限数');
     if(n.expr!==undefined&&typeof n.expr!=='string')err('旧版表达式需为文字');
     if(n.curves!==undefined&&(!Array.isArray(n.curves)||n.curves.length<1||n.curves.length>8))err('一个函数图支持 1–8 条曲线');
     const curves=(n.curves??[{source:n.expr}]).map(stripCurve);
     return {parts:curves.map((c,i)=>{
       const field='曲线 '+(i+1);
       if(!c||Object.getPrototypeOf(c)!==Object.prototype||Object.keys(c).some(k=>!['source','label'].includes(k)))err(field+'格式有误，仅接受表达式和曲线名称');
       if(c.label!==undefined&&(typeof c.label!=='string'||c.label.length>60||labels.test(c.label)))err(field+'名称含非法字符或超过 60 字');
       if(typeof c.source!=='string')err(field+'需要文字表达式');
       return {p:context(field,()=>compile(c.source,true)),field};
     }),curves};
   }
   case 'calculation':
     if(!operations.includes(n.operation))err('不支持的线性代数运算');
     projection(n.projection);break;
 }
 return {parts,curves:null};
}
// The implicit identifier namespace never shadows reserved structural ports.
const parameterPort=(n,symbol)=>n.type==='vectorPlot'&&['matrix','vector'].includes(symbol)?'parameter-'+symbol:symbol;
function declaredInputs(n,meta=convert(n)){
 const symbols=new Set(meta.parts.flatMap(x=>x.p.symbols));
 const calls=new Set(meta.parts.flatMap(x=>x.p.calls??[]));
 const inputs=[];
 for(const symbol of symbols){
   if(calls.has(symbol))err('「'+symbol+'」同时被当作标量和函数使用；乘法请写 *');
   inputs.push({id:parameterPort(n,symbol),symbol,label:symbol+' · 标量',accepts:['scalar'],required:!(n.type==='functionPlot'&&n.k!==undefined&&symbol==='k')});
 }
 for(const symbol of calls)inputs.push({id:parameterPort(n,symbol),symbol,label:symbol+' · 函数',accepts:['function'],required:true});
 if(n.type==='calculation'){
   const linear=['matrix','vector'], vector=['vector'], matrix=['matrix'];
   const pair=(l,r,la='左侧输入',lb='右侧输入')=>{
     inputs.push({id:'left',label:la,accepts:l,required:true});
     if(r)inputs.push({id:'right',label:lb,accepts:r,required:true});
   };
   switch(n.operation){
     case 'determinant':pair(matrix,null,'方阵');break;
     case 'softmaxRows':pair(matrix,null,'无量纲分数矩阵');break;
     case 'correlate1d':pair(vector,vector,'一维信号','一维卷积核');break;
     case 'transpose':pair(linear,null,'转置对象');break;
     case 'solve':case 'leastSquares':pair(matrix,vector,'系数矩阵 A','常数列向量 b');break;
     case 'outer':case 'dot':pair(vector,vector);break;
     case 'scale':pair(['scalar'],linear,'标量系数','缩放对象');break;
     default:pair(linear,linear);
   }
 }
 if(n.type==='vectorPlot'){
   inputs.push({id:'matrix',label:'变换矩阵',accepts:['matrix'],required:false});
   inputs.push({id:'vector',label:'原始向量',accepts:['vector'],required:false});
 }
 if(n.type==='science'&&n.operation!=='symbolicDet')inputs.push({id:'source',label:'解析式来源',accepts:['expression'],required:false});
 return inputs;
}

const vectorShape=(len,o)=>o==='row'?[1,len]:[len,1];
const unknown={type:'unknown'},matrix={type:'matrix'},column={type:'vector',orientation:'column'};
function layout(n,ctx){
 const read=port=>ctx.source(port)??unknown;
 switch(n.type){
   case 'scalar':return {type:n.type,shape:[1,1],unit:n.unit};
   case 'matrix':return {type:n.type,shape:matrixShape(n.rows),unit:n.unit};
   case 'function':return {type:n.type,unit:n.unit};
   case 'vector':return {type:n.type,unit:n.unit,orientation:n.orientation??'column',shape:vectorShape(n.values.length,n.orientation)};
   case 'functionPlot':return {type:'functionGroup',unit:n.unit};
   case 'science':return n.operation==='gradient'?column:{type:n.precision==='exact'?'expression':'scalar'};
   case 'vectorPlot':{
     const v=ctx.source('vector')??{...column,shape:vectorShape(n.v.length,'column'),unit:n.unit};
     const a=ctx.source('matrix');
     return a?{...column,shape:a.shape?[a.shape[0],1]:undefined,unit:productUnit(a,v)}:v;
   }
   case 'calculation':{
     const a=read('left'),b=read('right');
     if(n.operation==='determinant')return {type:'scalar',shape:[1,1],unit:a.unit&&a.shape?powerUnit(a.unit,a.shape[0]):undefined};
     if(n.operation==='dot')return {type:'scalar',shape:[1,1],unit:productUnit(a,b)};
     if(n.operation==='outer')return {...matrix,shape:a.shape&&b.shape?[vecLength(a),vecLength(b)]:undefined,unit:productUnit(a,b)};
     if(['solve','leastSquares'].includes(n.operation))return {...column,shape:a.shape?[a.shape[1],1]:undefined,unit:ratioUnit(b,a)};
     if(n.operation==='softmaxRows')return {type:'matrix',shape:a.shape};
     if(n.operation==='correlate1d'){
       const len=a.shape&&b.shape?vecLength(a)-vecLength(b)+1:0;
       return {type:'vector',orientation:a.orientation,shape:len>0?vectorShape(len,a.orientation):undefined,unit:productUnit(a,b)};
     }
     if(n.operation==='scale')return {type:b.type,shape:b.shape,orientation:b.orientation,unit:productUnit(a,b)};
     if(n.operation==='multiply'){
       const shape=a.shape&&b.shape?[a.shape[0],b.shape[1]]:undefined,unit=productUnit(a,b);
       if(a.type==='matrix'&&b.type==='matrix')return {...matrix,shape,unit};
       if(a.type==='matrix'&&b.type==='vector')return b.orientation==='column'?{...column,shape,unit}:{...matrix,shape,unit};
       if(a.type==='vector'&&b.type==='matrix')return a.orientation==='row'?{type:'vector',orientation:'row',shape,unit}:{...matrix,shape,unit};
       return unknown;
     }
     if(n.operation==='transpose'&&a.type==='vector')return {type:'vector',unit:a.unit,shape:a.shape?.slice().reverse(),orientation:a.orientation==='row'?'column':'row'};
     if(n.operation==='transpose')return {type:a.type,unit:a.unit,shape:a.shape?.slice().reverse()};
     return {type:a.type,unit:a.unit,shape:a.shape,orientation:a.orientation};
   }
   default:return unknown;
 }
}
const vecLength=a=>a.shape[0]*a.shape[1];
const productUnit=(a,b)=>a.unit&&b.unit?a.unit+'·'+b.unit:a.unit??b.unit;
const ratioUnit=(a,b)=>!b.unit?a.unit:a.unit===b.unit?undefined:(a.unit??'1')+'/'+b.unit;
const powerUnit=(unit,power)=>power===1?unit:unit+'^'+power;
function constraints(n,ctx,inputs){
 const a=ctx.source('left'), b=ctx.source('right'), m=ctx.source('matrix'),v=ctx.source('vector');
 const byId=id=>inputs.find(p=>p.id===id);
 // Guard both directions during connect, with static metadata when available.
 // Validate again against evaluated values before executing.
 if(n.type==='vectorPlot'){
   byId('vector').orientation=m?'column':undefined;
   if(n.unit!==undefined)byId('vector').unit=n.unit;
   if(m?.shape)byId('vector').shape=[m.shape[1],1];
   if(v?.shape&&v.orientation==='column')byId('matrix').shape=[null,v.shape[0]];
 }
 if(n.type==='calculation'){
   const left=byId('left'),right=byId('right');
   if(n.operation==='multiply'){
     if(a?.shape)right.shape=[a.shape[1],null];
     if(b?.shape)left.shape=[null,b.shape[0]];
   }
   if(n.operation==='add'){
     if(a?.shape)right.shape=a.shape;
     if(b?.shape)left.shape=b.shape;
     if(a)right.unit=a.unit??null;
     if(b)left.unit=b.unit??null;
   }
   if(['solve','leastSquares'].includes(n.operation)){
     right.orientation='column';
     if(a?.shape)right.shape=[a.shape[0],1];
     if(b?.shape&&b.orientation==='column')left.shape=[b.shape[0],null];
   }
   if(n.operation==='dot'){
     const length=(p)=>p?.shape?vecLength(p):undefined;
     if(length(a))right.size=length(a);
     if(length(b))left.size=length(b);
   }
 }
 return inputs;
}
function ports(n,ctx){
 const {type,shape,orientation,unit}=ctx.response?.ok?ctx.response:layout(n,ctx);
 const output={id:'value',label:type==='function'?'函数':type==='functionGroup'?'函数组':'计算输出',type,...(shape?{shape}:{}),...(orientation?{orientation}:{}),...(unit?{unit}:{})};
 const inputs=constraints(n,ctx,declaredInputs(n,ctx.meta).map(p=>p.accepts.includes('matrix')?{...p,maxShape:[matrixLimit,matrixLimit]}:p));
 return {inputs,outputs:[output,...(n.type==='matrix'?[{...output,id:'matrix',label:'矩阵输出（旧版）',legacy:true}]:[])]};
}
function scienceDescriptor(n,input){
 const {id,operation}=n, inputs={};
 const typed=(type,value)=>({type,value});
 if(n.type==='calculation'){
   const rows=input('left'), rhs=input('right');
   if(rhs.orientation==='row')err('常数项 b 应为列向量；请先显式转置');
   inputs.rows=typed('matrix',rows.value);
   inputs.rhs={...typed('vector',rhs.value),orientation:'column'};
   return {id,operation,precision:'approx',inputs};
 }
 if(operation==='symbolicDet')inputs.rows=typed('matrix',n.rows);
 else {
   const source=input('source',false)?.value??n.source;
   if(!source)err('请连接解析式或输入本地表达式');
   inputs.source=typed('expression',source);
 }
 if(operation==='differentiate'||operation==='integrate')inputs.variable=typed('expression',n.variable);
 if(operation==='integrate'){
   for(const k of ['lower','upper'])inputs[k]=typed(typeof n[k]==='string'?'expression':'scalar',n[k]);
 }
 if(operation==='gradient'||((operation==='differentiate'||(n.precision==='approx'&&operation!=='integrate'))&&n.variables?.length)){
   inputs.variables=typed('vector',n.variables);
   inputs.point=typed('vector',n.point);
 }
 return {id,operation,precision:n.precision,inputs};
}

function compute(n,ctx,run){
 const {id,local,requestId,revision,input,inputs,meta:m,accept}=ctx;
 const {curves,previews,diagnostics,vectors,results,errors}=ctx.result;
 const request=(operation,args)=>computeRequest({operation,inputs:args,revision,requestId,precision:'approx'});
 const resolved=p=>new Map([...p.symbols,...(p.calls??[])].map(k=>[k,input(parameterPort(n,k)).value]));
 const getCell=(source,field)=>{
   if(typeof source==='number')return source;
   const p=compile(source,false);
   return context(field,()=>{
     const params=resolved(p),v=p.run(k=>params.get(k));
     if(!Number.isFinite(v))err('计算未定义或超出范围；请检查除数、函数定义域及参数');
     return v===0?0:v;
   });
 };
 // Compute and attach all diagnostics to one typed response. Publishing a
 // side-array hint before the graph accepts the result would let Math.js's
 // multiply metadata overwrite the determinant used to render the grid.
 const detHint=(matrix,report)=>{
   if(matrix.shape[0]!==matrix.shape[1])return report;
   const d=request('determinant',[matrix]);
   return {...report,...(d.ok?{determinant:d.value}:{determinantError:d.error.message}),determinantEngine:d.engine,determinantVersion:d.version};
 };
 if(isScientific(n)){
   const descriptor=scienceDescriptor(n,input), response=ctx.science(descriptor);
   if(response){
     const {unit}=layout(n,ctx);
     accept({...response,...(response.type==='vector'?{orientation:response.orientation??'column'}:{}),...(unit?{unit}:{})});
   }
   return;
 }
 return run({n,ctx,id,m,curves,previews,diagnostics,vectors,results,errors,request,getCell,resolved,detHint,input,inputs,accept,requestId,revision,local});
}
const runs={
 scalar:({n,id,previews,getCell})=>{
   previews[id]=typeof n.source==='number'?String(n.source):compile(n.source,false).tex;
   return {type:'scalar',value:getCell(n.source,'参数 '+n.symbol),shape:[1,1],unit:n.unit};
 },
 vector:({n,getCell})=>{
   const value=n.values.map((v,i)=>getCell(v,'第 '+(i+1)+' 个分量')),orientation=n.orientation??'column';
   return {type:'vector',value,orientation,shape:vectorShape(value.length,orientation),unit:n.unit};
 },
 vectorPlot:({n,local,id,input,vectors,getCell,request,detHint,requestId,revision})=>{
   const v=input('vector',false)??{...local,type:'vector',orientation:'column',
     value:n.v.map((x,i)=>getCell(x,'第 '+(i+1)+' 个分量')),shape:[n.v.length,1],unit:n.unit};
   const a=input('matrix',false);
   vectors[id]=v.value;
   if(a){
     if(v.orientation==='row')err('变换图需要列向量，请先将行向量显式转置');
     const response=request('multiply',[a,v]),diagnostics=detHint(a,response.diagnostics);
     return {...response,unit:productUnit(a,v),...(diagnostics?{diagnostics}:{})};
   }
   return {...v,requestId,revision,operation:'vectorPlot'};
 },
 matrix:({n,local,getCell,detHint})=>{
   const value=n.rows.map((r,i)=>r.map((v,j)=>getCell(v,'第 '+(i+1)+' 行、第 '+(j+1)+' 列')));
   const response={...local,type:'matrix',value,shape:matrixShape(value),unit:n.unit};
   const diagnostics=detHint(response);
   return {...response,...(diagnostics?{diagnostics}:{})};
 },
 calculation:({n,ctx,input,inputs,request})=>{
   const args=[input('left')];
   if(inputs.has('right'))args.push(input('right'));
   if(n.operation==='softmaxRows'&&args[0].unit&&args[0].unit!=='1')err('逐行 Softmax 的输入须为无量纲');
   if(n.operation==='add'&&(args[0].unit??null)!==(args[1].unit??null))err('单位冲突：不能相加不同单位的量');
   return {...request(n.operation,args),unit:layout(n,ctx).unit};
 },
 function:runCurves,functionPlot:runCurves,science:()=>undefined
};
function runCurves({n,ctx,id,m,curves,errors,resolved}){
  const named=n.type==='function',param=named?n.parameter:'x',probe=n.probe??Math.PI/2;
  curves[id]=m.parts.map(({p,field},i)=>{
    const panel={source:m.curves[i].source,label:m.curves[i].label||p.label||String.fromCharCode(102+i),tex:p.tex,symbols:p.symbols,calls:p.calls??[]};
    try{
      const params=resolved(p);
      const lookup=(x,k)=>k===param?x:params.get(k);
      // The shared expression adapter bounds per-sample nesting and call count.
      const run=x=>Number.isFinite(x)?p.run(k=>lookup(x,k)):NaN;
      run.denominators=p.denominators.map(d=>x=>d(k=>lookup(x,k)));
      // Preserve known poles for an attached, untransformed curve f(x).
      if(!run.denominators.length&&p.calls?.length===1&&panel.source.replace(/\s/g,'')===p.calls[0]+'('+param+')')
        run.denominators=params.get(p.calls[0]).denominators;
      const sample=run(probe);
      return {...panel,run,sample:Number.isFinite(sample)?sample:null};
    }catch(e){
      const msg=field+'：'+e.message;
      errors[id]??=msg;
      return {...panel,run:()=>NaN,sample:null,error:msg};
    }
  });
  if(errors[id])err(errors[id]);
  if(named){
    ctx.setFunction(curves[id][0].run);
    return {type:'function',shape:[1,1],unit:n.unit,value:{symbol:n.symbol,parameter:n.parameter,source:n.source,probe,sample:curves[id][0].sample}};
  }
  return {type:'functionGroup',shape:[curves[id].length,1],value:curves[id].map(c=>({source:c.source,probe,sample:c.sample}))};

}
const rewriters={
 scalar:(n,r)=>[['source',r(n.source)]],
 function:(n,r)=>[['source',r(n.source,true,n.parameter)]],
 matrix:(n,r)=>[['rows',n.rows.map(row=>row.map(v=>r(v)))]],
 vector:(n,r)=>[['values',n.values.map(v=>r(v))]],
 vectorPlot:(n,r)=>[['v',n.v.map(v=>r(v))]],
 functionPlot:(n,r)=>n.curves===undefined?[['expr',r(n.expr,true)]]:[
   ...(n.expr===stripCurve(n.curves[0]).source?[['expr',r(n.expr,true)]]:[]),
   ['curves',n.curves.map(c=>typeof c==='string'?r(c,true):{...c,source:r(c.source,true)})]
 ]
};
const identifiers={
 read:n=>isNamed(n)?{id:n.symbol,type:n.type}:null,
 validate:s=>{if(!symbolOK(s))err('名称以英文字母开头，不可使用 x、常量或内置函数名')},
 port:parameterPort,
 shadows:(n,s)=>n.type==='function'&&n.parameter===s,
 rewrite:(n,from,to)=>rewriters[n.type]?.(n,(value,allowX=false,parameter)=>rewriteSymbol(value,from,to,options(allowX,parameter)))??[]
};
function validate(n){
 convert(n);
 if(n.unit!==undefined&&!(typeof n.unit==='string'&&n.unit.length<=24&&/^[\p{L}\p{N}·*/^%° -]+$/u.test(n.unit)&&n.unit.trim()))err('单位标记格式无效');
}
function curveSnapshot(n,out,{result}){
 const x=n.probe??Math.PI/2;
 out.samples=(result.curves[n.id]??[]).map(c=>({source:c.source,x,value:c.sample}));
}
function vectorSnapshot(n,out,{scene,result}){
 const value=result.values[n.id];
 if(Array.isArray(value))out.Av=value;
 const linked=port=>scene.edges.find(e=>e.kind==='data'&&e.to===n.id+'.'+port)?.from.split('.')[0]??null;
 out.matrixId=linked('matrix');
 out.vectorId=linked('vector');
 out.inputMode=out.vectorId?'connected':n.broken?.includes('vector')?'unknown':'local';
 out.transformMode=out.matrixId?'connected':n.broken?.includes('matrix')?'unknown':'identity';
 if(result.vectors[n.id])out.inputVector=result.vectors[n.id];
}
const entries={
 'matrix':{
   willTruncate:(n,changes)=>Array.isArray(changes.rows)&&
     n.rows.some((row,i)=>row.some((v,j)=>v!==''&&v!==null&&(!Array.isArray(changes.rows[i])||j>=changes.rows[i].length))),
   setCell(n,{row,col,value}){
     if(!Number.isInteger(row)||!Number.isInteger(col)||row<0||col<0||row>=n.rows.length||col>=n.rows[0].length)
       err('矩阵下标无效：请先读取当前尺寸');
     n.rows[row][col]=value;
   }
 },
 'vector':{willTruncate:(n,changes)=>Array.isArray(changes.values)&&n.values.length>changes.values.length},
 'vectorPlot':{snapshot:vectorSnapshot},
 'function':{snapshot:curveSnapshot},'functionPlot':{snapshot:curveSnapshot}
};
export const mathComputations=Object.fromEntries(Object.entries(runs).map(([type,run])=>[type,{
 ports,validate,prepare:convert,identifiers,
 compute:(n,ctx)=>compute(n,ctx,run),
 isScientific,
 origin:(n,meta,failed)=>((failed&&!isScientific(n)&&n.type==='calculation')||meta?.parts?.length)?engineInfo:null,
 dormant:(n,t,map)=>n.type==='vectorPlot'&&!!t.symbol&&!!map.get('vector')?.e,
 pinMissing:(n,t)=>n.type==='functionPlot'&&n.k!==undefined&&t.id==='k'&&t.accepts[0]==='scalar',
 defaultInput:(n,t)=>n.type==='functionPlot'&&n.k!==undefined&&t?.id==='k'&&t.accepts[0]==='scalar'
   ?{value:n.k,type:'scalar',shape:[1,1]}:undefined,
 loadUI:()=>import('./math-tool-ui.js').then(m=>m.mathToolUI[type]),
 fields:['unit'],
 ...entries[type]
}]));
