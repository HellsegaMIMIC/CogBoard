// Exercise the board's transaction, typed-edge, topology and migration paths.
// No library import is used as the result under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {empty,node,edge,validate,prepare,copySet,paste,byId,snapshot,remove} from '../public/core.js';
import {evaluateScene,portSchema,setScienceResolver} from '../public/compute.js';
import {migrateScene} from '../public/migration.js';
import {runScience} from '../science-service.mjs';

function add(s,type,id,props={}){
 const item=node(type,0,0,{...props,id});
 s.nodes.push(item);
 return item;
}
function bind(s,from,to,props={}){
 const link=edge(from+'.value',to,'data',props);
 s.edges.push(link);
 return link;
}
function batch(s,...ops){
 return prepare(s,{docId:s.docId,baseRevision:s.revision,requestId:'graph-test-'+s.revision,ops}).scene;
}
const edit=(id,changes)=>({op:'update',id,changes});
const value=(s,id)=>evaluateScene(s).values[id];
const sample=(s,id)=>snapshot(s,{ids:[id]}).nodes[0].samples[0].value;
const json=s=>JSON.parse(JSON.stringify(s));

function functions(){
 const s=empty('命名函数');
 add(s,'scalar','out',{symbol:'out',source:'g(2)'});
 add(s,'function','G',{symbol:'g',parameter:'t',source:'f(t)+1'});
 add(s,'function','F',{symbol:'f',source:'p*x^2'});
 add(s,'scalar','P',{symbol:'p',source:2});
 add(s,'functionPlot','chart',{expr:'g(x)',curves:['g(x)','f(x)'],probe:2});
 bind(s,'G','chart.g');
 add(s,'matrix','M',{rows:[['p','f(3)'],['g(1)','out+1']]});
 return validate(s);
}

test('A4 graph resolves forward calls; rename updates bound functions, cells and chart, rejects captures and cycles atomically',()=>{
 const s=functions(),before=json(s);
 assert.equal(s.schemaVersion,2);
 assert.equal(byId(s,'F').precision,'approx');
 assert.deepEqual(byId(s,'G').refs,{f:'F'});
 assert.deepEqual(byId(s,'F').refs,{p:'P'});
 assert.equal(sample(s,'G'),9);
 assert.equal(value(s,'out'),9);
 assert.deepEqual(value(s,'M'),[[2,18],[3,10]]);
 const changed=batch(s,edit('P',{symbol:'gain',source:3}),edit('F',{symbol:'square'}),edit('G',{symbol:'next'}));
 assert.equal(sample(changed,'G'),13);
 assert.equal(sample(changed,'chart'),13);
 assert.equal(value(changed,'out'),13);
 assert.equal(byId(changed,'F').source,'gain*x^2');
 assert.equal(byId(changed,'G').source,'square(t)+1');
 assert.deepEqual(byId(changed,'chart').curves,['next(x)','square(x)']);
 assert.equal(byId(changed,'chart').expr,'next(x)');
 assert.equal(changed.edges[0].to,'chart.next');
 assert.deepEqual(byId(changed,'G').refs,{square:'F'});
 assert.deepEqual(value(changed,'M'),[[3,27],[4,14]]);
 assert.deepEqual(migrateScene(json(changed)).scene,changed);
 assert.throws(()=>batch(s,edit('F',{source:'g(x)'})),/循环依赖.*g.*f.*g/);
 assert.throws(()=>batch(s,edit('P',{source:'f(1)'})),/循环依赖/);
 assert.throws(()=>batch(s,edit('P',{symbol:'f'})),/重复/);
 assert.throws(()=>batch(s,edit('F',{symbol:'t'})),/已使用/);
 assert.throws(()=>batch(s,edit('P',{refs:{f:'G'}})),/未知字段/);
 assert.deepEqual(s,before);
 const numeric=batch(s,edit('out',{source:'p(2)'}));
 assert.match(evaluateScene(numeric).errors.out,/函数.*标量/);
 assert.equal(value(numeric,'out'),undefined);
 byId(s,'G').locked=true;
 assert.throws(()=>batch(s,edit('F',{symbol:'square'})),/锁定/);
 assert.throws(()=>batch(s,{op:'delete',id:'F'}),/锁定/);
});

test('A5/A7 deleting, disconnecting or pasting cannot silently retarget a name',()=>{
 const s=empty();
 add(s,'scalar','one',{symbol:'cost',source:'4'});
 add(s,'scalar','two',{symbol:'override',source:'8'});
 add(s,'scalar','three',{symbol:'amount',source:'cost+1'});
 add(s,'vector','v',{values:['cost','amount']});
 bind(s,'two','three.cost',{id:'overrideLink'});
 validate(s);
 assert.deepEqual(value(s,'v'),[4,9]);
 const cut=batch(s,{op:'disconnect',id:'overrideLink'});
 assert.equal(byId(cut,'three').refs.cost,null);
 assert.match(evaluateScene(validate(json(cut))).errors.three,/断开/);
 const tied=batch(cut,{op:'connect',kind:'data',id:'real',from:'one.value',to:'three.cost'});
 assert.deepEqual(value(tied,'v'),[4,5]);
 const removed=batch(tied,{op:'delete',id:'one'});
 const reused=batch(removed,{op:'create',id:'one',type:'scalar',x:0,y:0,symbol:'cost',source:'90'});
 assert.match(evaluateScene(reused).errors.v,/断开/);
 assert.match(evaluateScene(reused).errors.three,/断开/);
 const graph=functions();
 paste(graph,copySet(graph,graph.nodes.map(n=>n.id)));
 validate(graph);
 const [out,g,f,p,chart]=graph.selection.map(k=>byId(graph,k));
 assert.equal(g.refs[f.symbol],f.id);
 assert.equal(f.refs[p.symbol],p.id);
 assert.equal(out.refs[g.symbol],g.id);
 assert.ok(graph.edges.some(e=>e.from===g.id+'.value'&&e.to===chart.id+'.'+g.symbol));
 const next=batch(graph,edit(p.id,{source:'7'}));
 assert.equal(sample(next,chart.id),29);
 assert.equal(sample(next,'chart'),9);
 const other=empty();
 add(other,'scalar','P',{symbol:'p',source:'1000'});
 paste(other,copySet(graph,['F']));
 assert.match(evaluateScene(validate(other)).errors[other.selection[0]],/断开/);
});

test('A2/A5 static ports match mixed one-column/one-row product types and reusable projections',()=>{
 const s=empty();
 add(s,'matrix','A',{rows:[[2],[3]]});
 add(s,'vector','v',{values:[4,-1],orientation:'row'});
 add(s,'calculation','prod',{operation:'multiply'});
 add(s,'calculation','det',{operation:'determinant'});
 bind(s,'A','prod.left');bind(s,'v','prod.right');bind(s,'prod','det.left');
 validate(s);
 assert.equal(portSchema(byId(s,'prod'),s).outputs[0].type,'matrix');
 assert.deepEqual(value(s,'prod'),[[8,-2],[12,-3]]);
 assert.equal(value(s,'det'),0);
 const t=empty();
 add(t,'scalar','param',{symbol:'bias',source:'z'});
 add(t,'vector','v',{values:[1,2]});
 add(t,'vectorPlot','plot',{v:['bias',1]});
 add(t,'calculation','dot',{operation:'dot'});
 bind(t,'v','plot.vector',{id:'vdata'});
 bind(t,'plot','dot.left');bind(t,'v','dot.right');bind(t,'dot','param.z');
 validate(t);
 assert.equal(value(t,'param'),5);
 assert.deepEqual(snapshot(t,{ids:['plot']}).nodes[0].inputVector,[1,2]);
 assert.throws(()=>batch(t,{op:'disconnect',id:'vdata'}),/循环依赖/);
 assert.equal(value(t,'param'),5);
});

test('A6 examples and 1.1 aliases migrate as copies; legacy row products, inner products and logs preserve values',()=>{
 for(const file of ['../../examples/linear.json','../../examples/rc.json','./fixtures/v11-migration.json']){
   const raw=JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8')),before=json(raw);
   const {scene,summary,needsReview}=migrateScene(raw);
   assert.deepEqual(raw,before);
   assert.equal(scene.schemaVersion,2);assert.deepEqual(needsReview,[]);
   assert.deepEqual(migrateScene(json(scene)).scene,scene);
   for(const old of raw.nodes){
     const item=byId(scene,old.id);
     for(const k of ['x','y','w','h','type','locked','hidden','initial','time','latex','step','name','group'])
       assert.deepEqual(item[k],old[k]);
   }
   if(file.includes('migration')){
     assert.deepEqual(value(scene,'rowProduct'),[9,12,15]);
     assert.equal(value(scene,'inner'),12);
     assert.equal(value(scene,'sum'),3);
     assert.equal(sample(scene,'curve'),4);
     assert.equal(byId(scene,'sum').refs.natural,'natural');
     assert.ok(summary.some(x=>x.includes('显式转置')));
     assert.ok(summary.some(x=>x.includes('显式点积')));
     assert.ok(summary.some(x=>x.includes('显式绑定')));
     console.log(JSON.stringify({migration:summary}));
   }
 }
 const broken={...empty(),schemaVersion:1};
 add(broken,'scalar','old',{source:'p(+1'});
 const before=json(broken);
 assert.throws(()=>migrateScene(broken),/不能安全迁移/);
 assert.deepEqual(broken,before);
});

test('A6 1.1 adjacent parameter parentheses, numeric exponent, local k and chained row/matrix operations',()=>{
 const old={...empty(),schemaVersion:1};
 add(old,'scalar','scale',{symbol:'p',source:'3'});
 add(old,'functionPlot','curve',{curves:['p(x+1)+1/2x','2e3(x+1)','k(x-1)'],k:4,probe:4});
 delete add(old,'vector','v',{values:[1,2]}).orientation;
 add(old,'matrix','A',{rows:[[1,2],[3,4]]});
 for(const [id,op] of [['left','multiply'],['next','multiply'],['tv','transpose'],['rp','multiply']])add(old,'calculation',id,{operation:op});
 for(const [a,b] of [['v','left.left'],['A','left.right'],['A','next.left'],['left','next.right'],['v','tv.left'],['tv','rp.left'],['A','rp.right']])bind(old,a,b);
 const {scene,needsReview}=migrateScene(old);
 assert.deepEqual(byId(scene,'curve').curves,['p*(x+1)+1/2x','2e3(x+1)','k*(x-1)']);
 assert.deepEqual(evaluateScene(scene).curves.curve.map(c=>c.sample),[17,10000,12]);
 assert.deepEqual(value(scene,'left'),[7,10]);
 assert.deepEqual(value(scene,'next'),[27,61]);
 assert.deepEqual(value(scene,'tv'),[[1,2]]);
 assert.deepEqual(value(scene,'rp'),[[7,10]]);
 assert.ok(needsReview.some(note=>note.includes('单行矩阵')));
 const later=batch(scene,{op:'create',id:'K',type:'scalar',symbol:'k',source:'90',x:0,y:0});
 assert.equal(evaluateScene(later).curves.curve[2].sample,12);
});

test('A1/A3/A5 real science descriptors, exact live reuse, numeric result fanout, stale rejection and safe disconnection',async t=>{
 const s=empty('跨引擎连线');
 add(s,'science','src',{source:'x^2/3'});
 add(s,'science','d',{operation:'differentiate',source:''});
 add(s,'science','num',{operation:'exact',precision:'approx',source:'',variables:['x'],point:[3]});
 add(s,'science','I',{operation:'integrate',precision:'approx',source:'sin(x)',lower:0,upper:'pi'});
 add(s,'scalar','sum',{symbol:'total',source:'a+b'});
 add(s,'matrix','A',{rows:[[2,1],[1,-1]]});add(s,'vector','b',{values:[5,1]});
 add(s,'calculation','solve',{operation:'solve'});add(s,'vectorPlot','back');
 for(const [a,b] of [['src','d.source'],['d','num.source'],['num','sum.a'],['I','sum.b'],['A','solve.left'],['b','solve.right'],['A','back.matrix'],['solve','back.vector']])bind(s,a,b);
 validate(s);
 const bad=structuredClone(s);
 bind(bad,'src','sum.a');bad.edges=bad.edges.filter(e=>e.from!=='num.value');
 assert.throws(()=>validate(bad),/类型不匹配/);
 const cache=new Map();
 t.after(()=>setScienceResolver(null));
 // Deliberately let stale records through the test cache. The graph has a
 // second revision check, independent of science-client's cache key.
 setScienceResolver((doc,d)=>cache.get(d.id));
 const sequence=[];
 for(let i=0;i<5;i++){
   const r=evaluateScene(s);if(!r.pending.length)break;
   sequence.push(r.pending.map(d=>d.id));
   for(const descriptor of r.pending){
     const request={...descriptor,revision:s.revision,requestId:'graph-'+descriptor.id};
     const response=await runScience(request);
     assert.ok(response.ok,JSON.stringify(response));
     cache.set(descriptor.id,response);
   }
 }
 assert.deepEqual(sequence,[['src','I','solve'],['d'],['num']]);
 const actual=evaluateScene(s);
 assert.deepEqual({...actual.errors},{});
 assert.equal(actual.values.src,'x^2/3');assert.equal(actual.values.d,'2*x/3');
 assert.equal(actual.results.d.type,'expression');assert.equal(actual.results.num.type,'scalar');
 assert.equal(actual.values.num,2);assert.ok(Math.abs(actual.values.sum-4)<1e-10);
 assert.deepEqual(actual.values.back,[5,1]);
 assert.equal(actual.results.solve.orientation,'column');
 assert.equal(actual.results.sum.engine,'Math.js');
 console.log(JSON.stringify({layers:sequence,results:actual.results}));
 const next=batch(s,edit('src',{source:'x^3'}));
 assert.equal(value(next,'src'),undefined);
 assert.equal(value(next,'sum'),undefined);
 assert.ok(evaluateScene(next).pending.some(d=>d.id==='src'));
 const cut=structuredClone(s);
 remove(cut,[cut.edges.find(e=>e.to==='d.source').id]);
 assert.match(evaluateScene(cut).errors.d,/请连接解析式/);
});

test('A1 graph rejects unsupported precision, over-capacity science requests and arbitrary fields',()=>{
 const s=empty();
 add(s,'science','I',{operation:'integrate',precision:'exact',lower:0,upper:'pi'});
 assert.throws(()=>validate(s),/近似/);
 const over=empty();
 for(let i=0;i<65;i++)add(over,'science','req'+i);
 assert.throws(()=>validate(over),/64/);
 const f=functions();
 assert.throws(()=>batch(f,edit('F',{precision:'exact'})),/未知字段/);
 assert.throws(()=>batch(f,edit('F',{source:'alert(2)'})),/不支持|字符|第/);
});
