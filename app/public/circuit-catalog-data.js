// Single declarative source of truth for circuit experiments (browser + Node).
import {normalizeLtspiceParams,ltspiceParamKey} from './circuit-parameters.js';
async function loadRaw(){
 if(typeof window!=='undefined'&&typeof fetch==='function'){
  const r=await fetch('/circuit-catalog.json',{cache:'no-store'});
  if(!r.ok)throw Error('无法读取电路实验目录 circuit-catalog.json');
  return r.json();
 }
 const {readFileSync}=await import('node:fs');
 return JSON.parse(readFileSync(new URL('./circuit-catalog.json',import.meta.url),'utf8'));
}

const raw=await loadRaw();
if(!raw||!Array.isArray(raw.circuits))throw Error('circuit-catalog.json 格式无效');
const seen=new Set();
for(const c of [...raw.circuits,...(raw.foundationCircuits??[])]){
 if(!c||typeof c.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,31}$/.test(c.id)||seen.has(c.id))
  throw Error('无效或重复的电路实验编号：'+c?.id);
 seen.add(c.id);
}

export const CATALOG=Object.freeze(raw);
export const CIRCUIT_LIST=Object.freeze(raw.circuits.map(c=>Object.freeze({...c})));
export const FOUNDATION_CIRCUITS=Object.freeze((raw.foundationCircuits??[]).map(c=>Object.freeze({...c})));
export const ALL_BENCH_CIRCUITS=Object.freeze([...CIRCUIT_LIST,...FOUNDATION_CIRCUITS]);
export const circuitMeta=id=>ALL_BENCH_CIRCUITS.find(c=>c.id===id)||CIRCUIT_LIST[0];
export const LTSPICE_NATIVE_SOURCES=Object.freeze([...(raw.nativeSources??[])]);
export const nativeCircuitSpec=id=>ALL_BENCH_CIRCUITS.find(c=>c.id===id||c.ltspice===id)?.ltspiceSpec??LTSPICE_NATIVE_SOURCES.find(x=>x.id===id);
export const circuitParameters=id=>nativeCircuitSpec(id)?.params??{};
export const normalizeCircuitParams=(id,input)=>normalizeLtspiceParams(nativeCircuitSpec(id),input);
export const circuitParamKey=(id,input)=>ltspiceParamKey(nativeCircuitSpec(id),input);
export const snapshotRefs=id=>nativeCircuitSpec(id)?.snapshots??[];
export const declarativeSpec=id=>{
 const c=CIRCUIT_LIST.find(x=>x.id===id);
 return c&&c.engine==='declarative'?c:null;
};
