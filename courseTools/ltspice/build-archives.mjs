// Rebuild the read-only teaching snapshots from the native LTspice handoff.
// This checks engine provenance and data, but does not invoke a solver.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, mkdirSync, writeFileSync, renameSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ltspiceCircuitTemplates} from '../../app/external-assets/ltspice-templates.mjs';
import {parseLtspiceBatch,parseLtspiceLog} from '../../app/external-assets/ltspice-ascii.mjs';
const work=fileURLToPath(new URL('../../',import.meta.url));
const input=path.resolve(process.argv[2]??path.join(work,'evidence-ltspice-20261219/native-8TXYqh'));
const out=path.join(work,'app/public/circuit-results');
const catalog=JSON.parse(readFileSync(path.join(work,'app/public/circuit-catalog.json'),'utf8'));
const records=JSON.parse(readFileSync(path.join(input,'records.json'),'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const baseName=/^[a-z0-9][a-z0-9-]{0,31}$/;
const expected=catalog.circuits.flatMap(c=>c.ltspiceSpec.snapshots.map(s=>({c,s})));
assert.equal(expected.length,17,'expected 16 archived cases including .asc; PLC DO has two variants');
assert.deepEqual(records.map(r=>r.id).sort(),expected.map(({s})=>s.key).sort(),'archive result identity mismatch');
const built=[];
for(const {c,s} of expected){
 const {key}=s,record=records.find(r=>r.id===key),template=ltspiceCircuitTemplates.find(t=>t.circuitId===c.id);
 assert(baseName.test(key)&&baseName.test(c.id));
 const request=template.build(s.params),sourceFmt=request.source.type;
 assert.equal(record.filename,key+'.'+sourceFmt,key+' source filename');
 assert.equal(record.analysis,request.analysis.kind==='ac'?'ac':'tran',key+' analysis kind');
 assert.deepEqual(request.effectiveParams,s.params,key+' snapshot identity');
 for(const [k,v] of Object.entries(record.params??{})){
  if(Object.hasOwn(s.params,k))assert.equal(s.params[k],v,key+' recorded param '+k);
  else assert.equal(Number(v.toExponential(6)),request.derivedParams?.[k],key+' derived param '+k);
 }
 const originalSource=readFileSync(path.join(input,record.filename));
 const originalNetlist=sourceFmt==='asc'?readFileSync(path.join(input,key+'.net')):originalSource;
 const raw=readFileSync(path.join(input,key+'.raw'));
 const log=readFileSync(path.join(input,key+'.log'));
 assert.equal(sha(originalSource),record.sourceHash,key+' recorded source SHA-256');
 assert.equal(record.sourceHash,request.source.sha256,key+' current registered source SHA-256');
 assert.equal(sha(originalNetlist),record.netlistHash,key+' netlist SHA-256');
 assert.equal(sha(raw),record.rawHash,key+' RAW SHA-256');
 assert.equal(raw.length,record.bytes,key+' RAW length');
 const parsed=parseLtspiceBatch(raw,{channelMap:template.channelMap,channels:template.channels,analysis:request.analysis,maxPoints:request.analysis.kind==='ac'?4096:1200});
 const {result,points}=parsed;
 const {engine,meas}=parseLtspiceLog(log,request.measurements);
 assert.equal(engine,'LTspice 26.1.1 for Windows',key+' engine');
 assert(result.complete,key+' complete analysis');
 if(record.uniqueTimes!==undefined)assert.equal(record.uniqueTimes,result.sourceCount-result.duplicates,key+' original distinct time/frequency');
 const statistics=Object.fromEntries(Object.entries(result.extrema).map(([id,e])=>[id,{min:{t:e.minAt,value:e.min},max:{t:e.maxAt,value:e.max}}]));
 const measurements=Object.fromEntries(meas.map(({id,label,unit,value})=>[id,{label,unit,value,origin:'LTspice .meas'}]));
 const provenance={
  kind:'archived-native',engine,templateVersion:request.templateVersion,sourceFormat:sourceFmt,
  sourceHash:record.sourceHash,netlistHash:record.netlistHash,rawHash:record.rawHash,logHash:sha(log),
  recordedAt:record.started,params:request.effectiveParams,analysis:request.analysis,
  ...(record.originalSha256?{handedOffSourceHash:record.originalSha256}:{})
 };
 const asset={
  format:'external-v1',state:'completed',circuitId:c.id,sourceId:template.id,title:template.title,engine,
  origin:'LTspice 已核原生归档 · 非实测',jobId:'raw-'+record.rawHash,timeUnit:result.axis.unit,
  analysis:request.analysis,channels:template.channels,
  samples:points.map((point,index)=>({i:index+1,...point})),params:request.effectiveParams,effectiveParams:request.effectiveParams,
  ...(request.derivedParams?{derivedParams:request.derivedParams}:{}),
  sourcePoints:result.sourceCount,transmittedPoints:points.length,
  range:{start:result.start,end:result.end},statistics,measurements,provenance
 };
 built.push({key,asset,summary:{key,engine,sourceFormat:sourceFmt,sourcePoints:asset.sourcePoints,transmittedPoints:asset.transmittedPoints,
  range:asset.range,statistics,measurements,sourceHash:provenance.sourceHash,netlistHash:provenance.netlistHash,rawHash:provenance.rawHash}});
}
mkdirSync(out,{recursive:true});
for(const {key,asset} of built){
 const file=path.join(out,key+'.json'),tmp=file+'.tmp';
 writeFileSync(tmp,JSON.stringify(asset)+'\n');
 renameSync(tmp,file);
}
console.log(JSON.stringify({verified:built.length,archives:built.map(a=>a.summary)},null,2));
