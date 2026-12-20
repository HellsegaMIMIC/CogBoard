import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {CIRCUIT_LIST,FOUNDATION_CIRCUITS,LTSPICE_NATIVE_SOURCES,nativeCircuitSpec,circuitParamKey} from '../public/circuit-catalog-data.js';
import {ltspiceCircuitTemplates} from '../external-assets/ltspice-templates.mjs';
import {loadLtSnapshot,matchSnapshot,validateLtRecord} from '../public/lt-circuit-state.js';

const template=id=>ltspiceCircuitTemplates.find(t=>t.circuitId===id);
const archive=id=>JSON.parse(readFileSync(new URL('../public/circuit-results/'+id+'.json',import.meta.url),'utf8'));
const ascText=(id,p)=>template(id).build(p).source.text.toString('utf8');
const close=(a,b,tol=1e-9)=>assert(Math.abs(a-b)<=tol,`${a} expected near ${b} (±${tol})`);
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=/^[a-f0-9]{64}$/;

test('all 27 built-in cases (16 classic/PLC + 8 F01-F08 + 3 external) use canonical .asc sources with interactive SVGs and 28 exact matching archived variants',()=>{
 assert.equal(CIRCUIT_LIST.length,16);
 assert.equal(FOUNDATION_CIRCUITS.length,8);
 assert.deepEqual(LTSPICE_NATIVE_SOURCES.map(c=>c.id).sort(),['ltspice-dual-rc','ltspice-rc','ltspice-rlc-step']);
 assert.equal(ltspiceCircuitTemplates.length,27);
 assert.equal(new Set(ltspiceCircuitTemplates.map(t=>t.id)).size,27);
 assert.equal(CIRCUIT_LIST.flatMap(c=>c.ltspiceSpec.snapshots).length,17);
 assert.equal(FOUNDATION_CIRCUITS.flatMap(c=>c.ltspiceSpec.snapshots).length,8);
 assert.equal(LTSPICE_NATIVE_SOURCES.flatMap(c=>c.snapshots).length,3);
 const seen=new Set();
 const allSpecs=[...CIRCUIT_LIST.map(c=>[c.id,nativeCircuitSpec(c.id)]),...FOUNDATION_CIRCUITS.map(c=>[c.id,nativeCircuitSpec(c.id)]),...LTSPICE_NATIVE_SOURCES.map(s=>[s.circuitId,s])];
 for(const [cid,spec] of allSpecs){
  const t=template(cid);
  assert.equal(spec.id,t.id);
  assert.equal(spec.sourceType,'asc');
  assert.ok(spec.schematic?.url===`/circuit-results/${cid}-schematic.svg`);
  assert.ok(existsSync(new URL('../public'+spec.schematic.url,import.meta.url)));
  assert.equal(t.build().source.type,'asc');
  assert.equal(spec.schematic.sourceHash,t.build().source.sha256);
  for(const ref of spec.snapshots){
   assert.equal(ref.url,'/circuit-results/'+ref.key+'.json');
   const a=archive(ref.key), build=t.build(ref.params);
   assert.equal(a.circuitId,cid); assert.equal(a.sourceId,spec.id);
   assert.equal(a.engine,'LTspice 26.1.1 for Windows');
   assert.equal(a.provenance.kind,'archived-native');
   assert.equal(a.provenance.sourceFormat,'asc');
   assert.equal(a.state,'completed');
   assert.deepEqual(a.params,build.effectiveParams);
   assert.deepEqual(a.analysis,build.analysis);
   assert.deepEqual(a.channels,spec.channels);
   assert.notEqual(a.jobId,'');
   assert.equal(a.provenance.sourceHash,build.source.sha256);
   assert.notEqual(a.provenance.sourceHash,a.provenance.netlistHash);
   for(const k of ['netlistHash','rawHash','logHash'])assert.match(a.provenance[k],hash);
   assert(!seen.has(a.provenance.rawHash)); seen.add(a.provenance.rawHash);
   assert.equal(a.samples.length,a.transmittedPoints);
   assert(a.sourcePoints>=a.transmittedPoints);
   for(const [i,s] of a.samples.entries()){
    assert.equal(s.i,i+1);
    if(i>0)assert(s.t>a.samples[i-1].t);
    assert.deepEqual(Object.keys(s.values).sort(),spec.channels.map(ch=>ch.id).sort());
    assert(Object.values(s.values).every(Number.isFinite));
   }
   assert.equal(a.range.start,a.samples[0].t);
   assert.equal(a.range.end,a.samples.at(-1).t);
   close(a.range.end,a.analysis.end,1e-11);
  }
 }
});

test('every declared non-fixed parameter changes trusted .asc bytes for a suitable selected variant',()=>{
 for(const t of ltspiceCircuitTemplates){
  for(const [field,rule] of Object.entries(t.params)){
   const context=rule.visibleIf??{}, base=t.build(context);
   const variants=rule.type==='enum'?rule.values.filter(v=>!Object.is(v,rule.default)):
    [rule.min,rule.max,(rule.default+rule.min)/2,(rule.default+rule.max)/2].filter(v=>v!==rule.default);
   assert(variants.length,`${t.circuitId}.${field} should not expose a fixed control`);
   assert(variants.some(v=>{
    let other;
    try{other=t.build({...context,[field]:v})}catch(e){if(e.code==='BAD_PARAMS')return false;throw e}
    if(other.source.sha256===base.source.sha256)return false;
    assert.equal(other.source.sha256,sha(other.source.text));
    return true;
   }),`${t.circuitId}.${field} never changed trusted .asc`);
  }
 }
});

test('05 distinguishes the fixed sequence, each manually held switch and disconnected pull-up in .asc',()=>{
 const fixed=ascText('05');
 assert.match(fixed,/SYMATTR InstName VA\r?\nSYMATTR Value PULSE\(3\.3 0 1\.000000e-6 /);
 assert.match(fixed,/SYMATTR InstName VB\r?\nSYMATTR Value PULSE\(3\.3 0 3\.000000e-6 /);
 assert.throws(()=>ascText('05',{a:1}),{code:'BAD_PARAMS'});
 const a=ascText('05',{mode:'manual',a:1}),b=ascText('05',{mode:'manual',b:1}),pull0=ascText('05',{mode:'manual',pull:0});
 assert.match(a,/SYMATTR InstName VA\r?\nSYMATTR Value 3\.3/);
 assert.match(a,/SYMATTR InstName VB\r?\nSYMATTR Value 0/);
 assert.match(b,/SYMATTR InstName VA\r?\nSYMATTR Value 0/);
 assert.match(b,/SYMATTR InstName VB\r?\nSYMATTR Value 3\.3/);
 assert.doesNotMatch(pull0,/SYMATTR InstName Rup\b/);
 assert.deepEqual(template('05').defaultProbes,['bus','ga','gb']);
});

test('03 re-times its reviewed PWL and .meas in .asc, 04 resistance is shared by the two native branches',()=>{
 const base=ascText('03'),s=ascText('03',{bounce:.002,r:22000,c:1e-6});
 assert.match(base,/!\.meas tran close1 FIND V\(sense\) AT=1\.24m/);
 assert.match(s,/!\.meas tran close1 FIND V\(sense\) AT=1\.120000e-3/);
 assert.match(s,/!\.meas tran open1 FIND V\(sense\) AT=1\.300000e-3/);
 assert.match(s,/SYMATTR InstName R1\r?\nSYMATTR Value 2\.200000e\+4/);
 assert.match(s,/SYMATTR InstName C1\r?\nSYMATTR Value 1\.000000e-6/);
 const a=archive('03'),d=archive('04'),newR=ascText('04',{r:470});
 close(a.measurements.close1.value,.7041,6e-5); close(a.measurements.open1.value,.5076,6e-5);
 assert.match(newR,/SYMATTR InstName R7\r?\nSYMATTR Value 4\.700000e\+2/);
 assert.match(newR,/SYMATTR InstName Rsource\r?\nSYMATTR Value 4\.700000e\+2/);
 for(const id of ['sink_drop','source_drop']){
  assert.equal(d.measurements[id].unit,'V');
  close(d.measurements[id].value,1.3973,6e-5);
 }
});

test('06 square and 15% pulse each resolve to a 15 ms .asc analysis; 06-asc remains separate',()=>{
 const square=template('06').build(),pulse=template('06').build({wave:'pulse'}),asc=template('06-asc').build();
 assert.match(square.source.text.toString('utf8'),/PULSE\(0 3\.3 0 10n 10n 2\.500000e-3 5\.000000e-3\)/);
 assert.match(pulse.source.text.toString('utf8'),/PULSE\(0 3\.3 5\.000000e-4 10n 10n 7\.500000e-4 5\.000000e-3\)/);
 assert.equal(square.duration,.015); assert.equal(pulse.duration,.015);
 assert.notEqual(square.source.sha256,pulse.source.sha256);
 assert.equal(asc.netlist,null); assert.equal(asc.source.type,'asc');
 assert.equal(sha(asc.source.text),asc.source.sha256);
 const a=archive('06-asc'),normal=archive('06');
 assert.equal(a.provenance.sourceFormat,'asc');
 assert.notEqual(a.provenance.sourceHash,a.provenance.netlistHash);
 assert.notEqual(a.provenance.rawHash,normal.provenance.rawHash);
 assert.equal(nativeCircuitSpec('06-asc').schematic.sourceHash,a.provenance.sourceHash);
 assert.equal(nativeCircuitSpec('06').schematic.sourceHash,normal.provenance.sourceHash);
 close(normal.statistics.out.max.value,3.04968182451139,1e-6);
 close(a.measurements.shortpeak.value,.598212543559,1e-9);
 close(a.measurements.longpeak.value,2.85339580132,1e-9);
 close(a.measurements.delay50.value,.000693147180658,1e-12);
});

test('Reject unknown, accessor, unsafe, out-of-bounds and infeasible values; preserve literal zero',()=>{
 for(const v of ['0',-1,NaN,Infinity])assert.throws(()=>ascText('07',{vin:v}),{code:'BAD_PARAMS'});
 assert.match(ascText('07',{vin:0}),/SYMATTR InstName Vdrive\r?\nSYMATTR Value PWL\(0 0 2m 0\.000000e\+0 4m 0\.000000e\+0\)/);
 assert.throws(()=>ascText('07',{vin:0,raw:'.include /private/file'}),{code:'BAD_PARAMS'});
 assert.throws(()=>ascText('06-asc',{path:'substitute.asc'}),{code:'BAD_PARAMS'});
 assert.throws(()=>ascText('07',Object.defineProperty({},'vin',{enumerable:true,get(){throw Error('getter executed')}})),{code:'BAD_PARAMS'});
 assert.throws(()=>ascText('10',{hi:1.2,lo:2.1}),{code:'BAD_PARAMS'});
 assert.notEqual(circuitParamKey('06',{}),circuitParamKey('06',{wave:'pulse'}));
 assert.equal(circuitParamKey('07',{vin:-0}),circuitParamKey('07',{vin:0}));
 assert.equal(circuitParamKey('11',{c:1.00000003e-7}),circuitParamKey('11',{c:1e-7}));
});

test('11 reports rounded resistance actually printed in .asc and strict transient endpoint; 12 keeps all 4001 complex points',()=>{
 for(const damping of [.08,1,2.5]){
  const x=template('11').build({damping}),txt=x.source.text.toString('utf8');
  const r=Number(/SYMATTR InstName R1\r?\nSYMATTR Value ([^\r\n]+)/.exec(txt)[1]);
  assert.equal(r,x.derivedParams.r);
  const end=Number(/!\.tran 0 ([^ \r\n]+)/.exec(txt)[1]);
  assert.equal(end,x.analysis.end);
 }
 assert.equal(archive('11').range.end,.001390842);
 const a=archive('12');
 assert.deepEqual(a.analysis,{kind:'ac',start:7990000,end:8010000,points:4001});
 assert.equal(a.timeUnit,'Hz'); assert.equal(a.channels[0].unit,'A'); assert.equal(a.channels[0].complex,true);
 for(const [i,p] of a.samples.entries()){
  assert.equal(p.t,7990000+5*i); assert.equal(p.complex.itest.length,2);
  close(p.values.itest,Math.hypot(...p.complex.itest),1e-12);
 }
 assert.equal(a.statistics.itest.max.t,7999995);
 close(a.statistics.itest.max.value,.025025195038697275,1e-9);
});

test('PLC two DO variants stay distinct; DI input divider and surge plotting stay native and correctly labeled',()=>{
 const a=archive('plc-do'),b=archive('plc-do-off'),di=archive('plc-di'),surge=archive('plc-surge');
 assert.equal(a.sourceId,b.sourceId); assert.notEqual(a.provenance.rawHash,b.provenance.rawHash);
 assert.equal(a.params.flyback,1); assert.equal(b.params.flyback,0);
 close(a.statistics.vd.max.value,24.94094,1e-4);
 close(b.statistics.vd.max.value,40.08225,1e-4);
 assert.deepEqual(a.defaultProbes,['vd','drv']);
 assert.ok(a.channels.some(c=>c.id==='i_l1'&&c.unit==='A'));
 assert.equal(di.channels.find(c=>c.id==='vin').label.includes('÷ 10'),true);
 close(di.statistics.vin.max.value,2.4,1e-9);
 close(surge.statistics.vbus.max.value,32.59832,1e-4);
 assert.equal(surge.statistics.vsrc.max.value,45);
});

test('frontend adapter loads every shipped asset and requires exact canonical conditions before treating it as a snapshot',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  const key=/^\/circuit-results\/([a-z0-9-]+)\.json$/.exec(url)?.[1];
  assert.ok(key);
  return {ok:true,json:async()=>archive(key)};
 });
 for(const [cid,spec] of [...CIRCUIT_LIST.map(c=>[c.id,nativeCircuitSpec(c.id)]),...LTSPICE_NATIVE_SOURCES.map(s=>[s.circuitId,s])]){
  for(const ref of spec.snapshots){
   const bundle=await loadLtSnapshot(cid,ref);
   assert.equal(bundle.state,'snapshot');
   assert.equal(bundle.result.extrema.itest?.maxAt,cid==='12'?7999995:undefined);
   validateLtRecord({params:ref.params,series:bundle},cid);
   assert.equal(matchSnapshot(cid,ref.params),ref);
   assert.equal(matchSnapshot(cid,{...ref.params,unexpected:1}),null);
  }
 }
 assert.equal(matchSnapshot('06',template('06').build({wave:'pulse'}).effectiveParams),null);
});
