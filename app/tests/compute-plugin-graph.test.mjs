import {test} from 'node:test';
import assert from 'node:assert/strict';
import {empty,node,edge,prepare,validate,copySet,paste,snapshot,byId} from '../public/core.js';
import {checkDataCompatibility,evaluateScene,portSchema} from '../public/compute.js';
import {loadCounts,toolDescriptors,toolFor} from '../public/tool-catalog.js';
import {importWaveformCSV} from '../public/waveform-tool.js';
import {freezeSource} from '../public/source-snapshot.js';

const transact=(doc,...ops)=>prepare(doc,{requestId:'typed-graph-test',docId:doc.docId,baseRevision:doc.revision,ops}).scene;
const connect=(id,from,to)=>({op:'connect',id,kind:'data',from,to});
function rcDoc(){
 const s=empty('Typed RC graph'),rc=node('rc',20,20,{id:'RC',time:Math.log(3)/2});
 const plot=node('vectorPlot',900,20,{id:'Plot',unit:'V'});
 const matrix=node('matrix',20,700,{id:'Id',rows:[[1,0],[0,1]]});
 s.nodes.push(rc,plot,matrix);
 return validate(s);
}

test('V05: RC→vectorPlot remains a live, read-only voltage, with an independent matrix and fail-closed disconnect',()=>{
 const s=rcDoc();
 const live=transact(s,connect('rc-vector','RC.value','Plot.vector'),connect('map','Id.value','Plot.matrix'));
 const initial=evaluateScene(live);
 assert.ok(Math.abs(initial.values.RC[0]-.3849001794597505)<1e-12);
 assert.ok(Math.abs(initial.values.RC[1]-.1924500897298753)<1e-12);
 assert.deepEqual(initial.values.Plot,initial.values.RC);
 assert.equal(initial.results.Plot.unit,'V');
 assert.equal(portSchema(byId(live,'RC'),live,initial).outputs[0].readOnly,true);
 const modified=transact(live,{op:'setCell',id:'Id',row:0,col:0,value:2});
 const next=evaluateScene(modified);
 assert.deepEqual(next.values.RC,initial.values.RC);
 assert.deepEqual(next.values.Plot,[2*initial.values.RC[0],initial.values.RC[1]]);
 assert.throws(()=>transact(modified,{op:'update',id:'RC',changes:{value:[3,4]}}),/未知字段/);
 const cut=transact(modified,{op:'disconnect',id:'rc-vector'});
 const invalid=evaluateScene(cut);
 assert.equal(invalid.values.Plot,undefined);
 assert.match(invalid.errors.Plot,/丢失|断开/);
 assert.equal(byId(snapshot(cut),'Plot').inputMode,'unknown');
 const reopened=validate(JSON.parse(JSON.stringify(cut)));
 assert.equal(evaluateScene(reopened).values.Plot,undefined);
 const restored=transact(reopened,connect('rc-vector-return','RC.value','Plot.vector'));
 assert.deepEqual(evaluateScene(restored).values.Plot,next.values.Plot);
 assert.deepEqual(evaluateScene(live).values.Plot,initial.values.Plot);
});

test('V05: wrong unit/shape, double source and data cycle rejected; visual edge alone is not data',()=>{
 const doc=rcDoc();
 byId(doc,'Plot').unit='A';
 assert.throws(()=>transact(doc,connect('wrong-unit','RC.value','Plot.vector')),/单位冲突/);
 byId(doc,'Plot').unit='V';
 const live=transact(doc,connect('right-unit','RC.value','Plot.vector'));
 assert.throws(()=>transact(live,connect('dup','RC.value','Plot.vector')),/已有绑定/);
 const incompatible=structuredClone(live);
 byId(incompatible,'Id').rows=[[1,2,3],[1,2,3]];
 assert.throws(()=>transact(incompatible,connect('wrong-shape','Id.value','Plot.matrix')),/维度不匹配/);
 assert.throws(()=>transact(doc,connect('cycle','Plot.value','Plot.vector')),/循环依赖/);
 doc.edges=[edge('RC.right','Plot.left','visual')];
 assert.deepEqual(evaluateScene(doc).values.Plot,[1,2]);
 assert.equal(evaluateScene(doc).dependencies.length,0);
 assert.throws(()=>checkDataCompatibility({type:'series',unit:'V',timeUnit:'ms'},{accepts:['series'],unit:'V',timeUnit:'s'}),/时间单位冲突/);
});

test('V03/V05: independent doubling tool discovers typed edge, preserves unit, clones and reopens through normal model',()=>{
 const s=empty('独立工具'), d=node('double',0,0,{id:'TimesTwo'}),v=node('scalar',400,0,{id:'Seed',source:3,unit:'V'});
 s.nodes.push(d,v);
 const live=transact(s,connect('dto','Seed.value','TimesTwo.value'));
 const read=evaluateScene(live);
 assert.equal(read.values.TimesTwo,6);
 assert.equal(read.results.TimesTwo.unit,'V');
 assert.equal(toolDescriptors().find(t=>t.type==='double').group,'test-double');
 assert.ok(toolFor('double').compute);
 assert.equal(loadCounts()['test-double'],1);
 const copy=empty('复制');
 paste(copy,copySet(live,['Seed','TimesTwo']),200,200);
 const reopened=validate(JSON.parse(JSON.stringify(copy)));
 const duplicate=reopened.nodes.find(n=>n.type==='double');
 assert.notEqual(duplicate.id,d.id);
 assert.equal(evaluateScene(reopened).values[duplicate.id],6);
 assert.equal(reopened.edges[0].from.split('.')[0],reopened.nodes.find(n=>n.type==='scalar').id);
 const changed=transact(live,{op:'update',id:'Seed',changes:{source:7}});
 assert.equal(evaluateScene(changed).values.TimesTwo,14);
 assert.equal(evaluateScene(reopened).values[duplicate.id],6);
});

test('V05: RC capture is a hidden immutable typed source; no dependency remains on the original voltage',()=>{
 const doc=rcDoc();
 const live=transact(doc,connect('live-rc','RC.value','Plot.vector'));
 const liveValue=evaluateScene(live).values.RC.slice();
 const frozen=freezeSource(live,live.edges[0]);
 assert.equal(frozen.type,'snapshot');
 assert.equal(toolDescriptors().some(x=>x.type==='snapshot'),false);
 assert.equal(frozen.sample.unit,'V');
 assert.equal(frozen.sample.source,'RC.value');
 assert.equal(frozen.sample.revision,doc.revision+1);
 const changed=transact(live,{op:'update',id:'RC',changes:{initial:[0,1]}});
 const reopened=validate(JSON.parse(JSON.stringify(changed))), read=evaluateScene(reopened);
 assert.notDeepEqual(read.values.RC,liveValue);
 assert.deepEqual(read.values.Plot,liveValue);
 assert.deepEqual(read.values[frozen.id],liveValue);
 assert.equal(read.results[frozen.id].provenance,'snapshot');
 assert.equal(read.dependencies.some(link=>link.from==='RC.value'),false);
 assert.equal(read.dependencies.some(link=>link.from===frozen.id+'.value'),true);
 assert.throws(()=>transact(reopened,{op:'update',id:frozen.id,changes:{sample:{...frozen.sample,value:[3,4]}}}),/只读来源/);
});

test('V09: frozen sampling metadata and raw samples are independent of RC and display units',()=>{
 const doc=rcDoc();
 const p=importWaveformCSV('time_s,B_V\n0,0\n0.000549306,0.1924500897\n0.002,0.0664282655',{kind:'synthetic',name:'Ideal example.csv'});
 doc.nodes.push(node('waveform',300,650,{id:'Trace',...p}));
 const earlier=evaluateScene(validate(doc));
 const output=portSchema(byId(doc,'Trace'),doc,earlier).outputs[0];
 assert.equal(output.type,'series'); assert.equal(output.unit,'V'); assert.equal(output.timeUnit,'s');
 assert.equal(earlier.results.Trace.provenance,'snapshot');
 const mod=structuredClone(doc);
 byId(mod,'Trace').displayTimeUnit='us';
 byId(mod,'RC').initial=[0,1];
 const after=evaluateScene(validate(JSON.parse(JSON.stringify(mod))));
 assert.notDeepEqual(after.values.RC,earlier.values.RC);
 assert.deepEqual(after.values.Trace,earlier.values.Trace);
 assert.notEqual(after.values.Trace,p.snapshot);
});
