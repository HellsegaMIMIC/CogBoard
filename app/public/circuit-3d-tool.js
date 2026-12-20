import {ALL_BENCH_CIRCUITS} from './circuit-catalog-data.js';
import {CIRCUIT_LIST,defaults,makeModel,clamp} from './circuit-model.js';

const validIds=new Set(ALL_BENCH_CIRCUITS.map(c=>c.id));
const legacyIds=new Set(CIRCUIT_LIST.map(c=>c.id));
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const ui=()=>import('./circuit-3d-ui.js').then(m=>m.circuit3dUI);

function validate(n){
 if(typeof n.circuitId!=='string'||(!validIds.has(n.circuitId)&&n.circuitId!=='custom'))throw Error('无效的 3D 元件板电路编号');
 if(!n.ltspice&&(n.circuitId==='06-asc'||n.circuitId==='custom'||!legacyIds.has(n.circuitId)))throw Error('原理图 .asc 案例需 LTspice 标记');
 if(n.ltspice!==undefined&&n.ltspice!==true)throw Error('无效的 LTspice 标记');
 if(n.params!==undefined&&!plain(n.params))throw Error('3D 元件板参数格式无效');
 if(typeof n.time!=='number'||!Number.isFinite(n.time)||n.time<0||n.time>100)throw Error('3D 元件板时刻无效');
 if(n.selectedPart!==undefined&&(typeof n.selectedPart!=='string'||n.selectedPart.length>40))throw Error('选中元件名过长');
 if(n.showTags!==undefined&&typeof n.showTags!=='boolean')throw Error('标牌开关须为布尔值');
}

function ports(){
 return {
  inputs:[{id:'state',label:'电路实时状态',accepts:['circuit-state']}],
  outputs:[]
 };
}

function compute(n,ctx){
 const upstream=ctx.input('state',false)?.value;
 if(upstream&&upstream.format==='circuit-state-v1'){
  return {engine:'Three.js 3D 示意',type:'circuit-3d',readOnly:true,value:{...upstream,linked:true}};
 }
 if(n.ltspice)return {engine:'Three.js · 静态布局',type:'circuit-3d',readOnly:true,
  value:{format:'circuit-state-v1',circuitId:n.circuitId,ltspiceMode:true,status:'missing',params:n.params??{},time:0,duration:0,selectedPart:n.selectedPart||'',sample:null,linked:false}};
 const id=validIds.has(n.circuitId)?n.circuitId:'01';
 const p=defaults(id,n.params);
 const m=makeModel(id,p);
 const t=clamp(Number(n.time)||0,0,m.duration);
 const sample=m.sample(t);
 return {
  engine:'Three.js 3D 示意',
  type:'circuit-3d',
  readOnly:true,
  value:{format:'circuit-state-v1',circuitId:id,params:p,time:t,duration:m.duration,selectedPart:n.selectedPart||'',sample,linked:false}
 };
}

export const tools={
 circuit3d:{
  validate,
  ports,
  compute,
  loadUI:ui,
  instructions:'Three.js 离线程序化 3D 电路元件板，可独立浏览 01–12 课实物布局，或接入 circuitBench.state 随开关/参数/时刻实时联动。'
 }
};
