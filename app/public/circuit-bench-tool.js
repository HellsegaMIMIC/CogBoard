import {CIRCUIT_LIST,ALL_BENCH_CIRCUITS} from './circuit-catalog-data.js';
import {defaults,makeModel,sampleSeries,clamp,circuitMeta} from './circuit-model.js';

import {ltState,ltParams,validateLtRecord,SAFE_ASC_FILE} from './lt-circuit-state.js';

const validIds=new Set(ALL_BENCH_CIRCUITS.map(c=>c.id));
const legacyIds=new Set(CIRCUIT_LIST.map(c=>c.id));
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const ui=()=>import('./circuit-bench-ui.js').then(m=>m.circuitBenchUI);

function validate(n){
 const isCustom=n.circuitId==='custom';
 if(typeof n.circuitId!=='string'||(!validIds.has(n.circuitId)&&!isCustom))throw Error('无效的电路研习台编号');
 if(!n.ltspice&&(n.circuitId==='06-asc'||isCustom||!legacyIds.has(n.circuitId)))throw Error('原理图 .asc 案例需 LTspice 标记');
 if(n.ltspice!==undefined&&n.ltspice!==true)throw Error('无效的 LTspice 标记');
 if(n.ascFile!==undefined){
  if(!n.ltspice||typeof n.ascFile!=='string'||(n.ascFile&&!SAFE_ASC_FILE.test(n.ascFile)))throw Error('无效的 .asc 工程文件名');
 }
 if(n.probes!==undefined){
  if(!Array.isArray(n.probes)||n.probes.length>16||!n.probes.every(k=>typeof k==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,65}$/.test(k)))
   throw Error('电路探针清单无效');
 }
 if(n.ltResults!==undefined){
  if(!n.ltspice||!Array.isArray(n.ltResults)||n.ltResults.length>2)throw Error('电路结果记录超限');
  for(const e of n.ltResults)validateLtRecord(e,n.circuitId);
 }
 if(n.ltspice&&!isCustom)ltParams(n.circuitId,n.params);
 if(n.params!==undefined){
  if(!plain(n.params)||Object.keys(n.params).length>16)throw Error('电路参数格式无效');
  for(const [k,v] of Object.entries(n.params)){
   if(!/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(k))throw Error('电路参数名无效');
   if(typeof v==='number'&&!Number.isFinite(v))throw Error('电路参数必须为有限数');
   if(!['number','string','boolean'].includes(typeof v))throw Error('电路参数类型不受支持');
   if(typeof v==='string'&&v.length>32)throw Error('电路参数值过长');
  }
 }
 if(typeof n.time!=='number'||!Number.isFinite(n.time)||n.time<0||n.time>100)throw Error('电路时刻必须为非负有限数');
 if(n.selectedPart!==undefined&&(typeof n.selectedPart!=='string'||n.selectedPart.length>40))throw Error('选中元件名过长');
}

function ports(n){
 return {
  inputs:[],
  outputs:[
   {id:'series',label:n?.ltspice?'LTspice 波形':'历史解析波形',type:'series',readOnly:true},
   {id:'state',label:'电路状态 · 仅显示',type:'circuit-state',readOnly:true},
   {id:'voltage',label:'当前节点电压',type:'scalar',readOnly:true}
  ]
 };
}

function compute(n,ctx){
 if(n.ltspice){
  const state=ltState(n,ctx);
  ctx?.setState?.({series:state.series,state,voltage:state.status!=='stale'&&state.timeUnit==='s'&&state.channels[0]?.unit==='V'?state.voltage:null,mode:state.mode});
  return {engine:state.mode,type:'circuit-bench',readOnly:true,value:state.voltage};
 }
 const id=validIds.has(n.circuitId)?n.circuitId:'01';
 const p=defaults(id,n.params);
 const m=makeModel(id,p);
 const t=clamp(Number(n.time)||0,0,m.duration);
 const sample=m.sample(t);
 const series=sampleSeries(id,p,t,241);
 const primary=typeof sample.v==='number'&&Number.isFinite(sample.v)?sample.v:0;
 const meta=circuitMeta(id);
 const state={
  format:'circuit-state-v1',
  circuitId:id,
  title:meta.title,
  params:p,
  time:t,
  duration:m.duration,
  selectedPart:n.selectedPart||'',
  sample,
  channels:m.channels,
  values:m.values(sample),
  formula:m.formula,
  mode:'旧板 · '+(m.mode||'解析模型'),
  ltspice:meta.ltspice
 };
 ctx?.setState?.({series,state,voltage:primary,mode:state.mode});
 return {
  engine:'旧板 · CircuitLab 解析（非 LTspice）',
  type:'circuit-bench',
  readOnly:true,
  value:primary
 };
}

function readOutput(_n,st,portId){
 if(!st)return {type:'unknown',value:null};
 if(portId==='series')return {type:'series',readOnly:true,engine:st.mode,value:st.series};
 if(portId==='state')return {type:'circuit-state',readOnly:true,engine:st.mode,value:st.state};
 if(portId==='voltage')return {type:'scalar',unit:'V',readOnly:true,engine:st.mode,value:st.voltage};
 return {type:'unknown',value:null};
}

export const tools={
 circuitBench:{
  validate,
  ports,
  compute,
  readOutput,
  loadUI:ui,
  instructions:'LTspice 教学案例和存档结果。输出 series、state 和实际 V 通道。未迁移旧板保留原历史解析来源。'
 }
};
