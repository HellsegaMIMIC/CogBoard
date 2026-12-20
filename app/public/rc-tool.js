// Fixed RC model and tool implementation. No renderer, document I/O, or timers.
import {math,countCall,engineInfo} from './engine.js';
import {equalParams,ltParams,sampleAt,specFor,validateLtRecord} from './lt-circuit-state.js';

// Fixed 1 kΩ branches, 1 μF shunts, zero input. Keep t (ms) distinct from animation speed.
export const R = 1000, C = 1e-6;
const decay=exponent=>{countCall('exp');return math.exp(exponent)};
export function modes([a,b], time) {
  const tau = time/(1000*R*C);
  return [(a+b)*0.5*decay(-tau),(a-b)*0.5*decay(-3*tau)];
}
export function rcState(initial, time) {
  const [s,d] = modes(initial,time);
  return [s+d,s-d];
}
export function bridgeCurrent([a,b]) {
  return (a-b)/R; // amperes, positive from node A to node B
}

function number(x,low,high,label) {
  if(!Number.isFinite(x)||x<low||x>high) throw Error(label+' 必须在 '+low+' 到 '+high+' 之间');
}
function validate(n) {
  if(n.ltspice!==undefined&&n.ltspice!==true)throw Error('无效的 LTspice 标记');
  if(n.ltResults!==undefined){
   if(!n.ltspice||!Array.isArray(n.ltResults)||n.ltResults.length>2)throw Error('双节点 RC 的结果记录无效');
   for(const e of n.ltResults)validateLtRecord(e,'ltspice-dual-rc');
  }
  if(Object.hasOwn(n,'unit')||Object.hasOwn(n,'broken')) throw Error('未知字段：RC 的电压单位固定，且没有可断开的输入');
  if(!Array.isArray(n.initial)||n.initial.length!==2) throw Error('初态需要两个数');
  n.initial.forEach(v=>number(v,-1,1,'初态'));
  number(n.time,0,5,'时间');
  number(n.speed,.1,10,'播放速度');
  if(!Number.isInteger(n.step)||n.step<0||n.step>3) throw Error('推导步骤无效');
}
function voltage(n) {
  return {
    type:'vector', orientation:'column', shape:[2,1], readOnly:true, quantity:'voltage',
    unit:'V', order:['A','B'], time:n.time, timeUnit:'ms',
    timeMeaning:'elapsed physical time since initial, not playback speed',
    tau:n.time/(1000*R*C), timeConstantMs:1000*R*C
  };
}
function compute(n){
 const meta=voltage(n);
 if(!n.ltspice)return {...engineInfo,...meta,operation:'rcState',value:rcState(n.initial,n.time)};
 const entry=n.ltResults?.[0];
 const identity=specFor('ltspice-dual-rc');
 const params=ltParams('ltspice-dual-rc',{a:n.initial[0],b:n.initial[1]});
 if(!entry||!equalParams(params,entry.params))throw Error(entry?'参数已改，须用 LTspice 重新运行':'暂无已核验的双节点 LTspice 结果，请手动运行');
 const row=sampleAt(entry.series.samples,n.time/1000);
 const keys=identity.defaultProbes?.length===2?identity.defaultProbes:['a','b'];
 if(!row||keys.length!==2||!keys.every(k=>Number.isFinite(row.values[k])))throw Error('该采样时刻没有可用的 A / B 电压');
 return {...meta,engine:'LTspice 仿真 · 非实测',operation:'sampledRC',value:keys.map(k=>row.values[k])};
}
export const tools=Object.freeze({rc:Object.freeze({
  defaults:()=>({initial:[1,0],time:0,speed:1,step:0}),
  validate,
  ports:n=>({inputs:[],outputs:[{id:'value',label:'当前电压 · A、B（V）· 只读列向量',...voltage(n)}]}),
  compute,
  loadUI:()=>import('./optional-rc.js').then(m=>m.ui),
  instructions:'双节点 A、B，value 为 V 的 2×1 列向量；新卡由 LTspice 求解，仅在匹配初态结果中读数。旧板历史解析兼容，speed 不改变物理时间。'
})});
