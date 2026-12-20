// Shared pure parameter validation; no I/O, program selection, or solver.
const plain=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const wrong=message=>{throw Object.assign(new TypeError(message),{code:'BAD_PARAMS',publicMessage:message})};
export function normalizeLtspiceParams(spec,input={}){
 if(!spec||!plain(input))wrong('LTspice 参数须为普通对象');
 const rules=spec.params??{};
 for(const k of Reflect.ownKeys(input)){
  const d=Object.getOwnPropertyDescriptor(input,k);
  if(typeof k!=='string'||!Object.hasOwn(rules,k)||!d?.enumerable||!Object.hasOwn(d,'value'))
   wrong('未知或非法的 LTspice 参数：'+String(k).slice(0,48));
 }
 const out={};
 for(const [k,p] of Object.entries(rules)){
  const v=Object.hasOwn(input,k)?input[k]:p.default;
  if(p.type==='enum'){
   if(!p.values?.some(x=>Object.is(x,v)))wrong((p.label??k)+' 不在 LTspice 白名单选项内');
  }else if(p.type==='number'){
   if(typeof v!=='number'||!Number.isFinite(v)||v<p.min||v>p.max||(p.integer===true&&!Number.isSafeInteger(v)))
    wrong((p.label??k)+' 必须使用 '+p.min+'–'+p.max+' 范围内的有限'+(p.integer?'整数':'数值')+(p.unit?'（'+p.unit+'）':''));
  }else wrong('受信参数方案格式有误');
  // One numerical precision for request identity and the actual SPICE deck.
  // This prevents two near-identical UI proposals claiming different native
  // setups when they encode identical parameter values in the netlist.
  out[k]=Object.is(v,-0)?0:typeof v==='number'&&p.type==='number'?Number(v.toExponential(6)):v;
 }
 for(const [k,p] of Object.entries(rules)){
  if(p.visibleIf&&!Object.entries(p.visibleIf).every(([key,value])=>Object.is(out[key],value))&&!Object.is(out[k],p.default))
   wrong((p.label??k)+' 只在手动条件下生效；切换至手动保持，或复位该项');
 }
 for(const rule of spec.constraints??[]){
  if(rule.kind==='minGap'){
   if(!(out[rule.upper]-out[rule.lower]>=rule.gap-1e-12))wrong(rule.message);
  }else wrong('受信参数组合约束格式有误');
 }
 return out;
}
export const ltspiceParamKey=(spec,input)=>JSON.stringify(normalizeLtspiceParams(spec,input));
