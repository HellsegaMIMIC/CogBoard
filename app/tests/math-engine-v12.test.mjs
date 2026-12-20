// Uses the product modules exactly as served. Only test oracles are independent.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import katex from 'katex';
import {computeRequest,engineEvidence} from '../public/engine.js';
import {parseExpression,parseFunction,rewriteSymbol} from '../public/expressions.js';
import {evaluateScene} from '../public/compute.js';
import {parseMatrixPaste} from '../public/numeric.js';
import {empty,node,edge} from '../public/core.js';
const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).dependencies.mathjs;
let serial=0;
const scalar=value=>({type:'scalar',value});
const vector=(value,orientation='column')=>({type:'vector',value,orientation});
const matrix=value=>({type:'matrix',value});
function request(operation,...inputs) {
 const requestId='engine-probe-'+(++serial);
 const result=computeRequest({operation,inputs,precision:'approx',revision:8,requestId});
 assert.equal(result.revision,8);
 assert.equal(result.requestId,requestId);
 assert.equal(result.engine,'Math.js');
 assert.equal(result.version,version);
 assert.equal(result.precision,'approx');
 if(!result.ok) assert.ok(result.error.code&&result.error.message);
 assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
 return result;
}
function run(operation,...inputs) {
 const result=request(operation,...inputs);
 assert.ok(result.ok,result.error?.message);
 return result;
}
const near=(actual,expected,tolerance=1e-10)=>assert.ok(Math.abs(actual-expected)<=tolerance*Math.max(1,Math.abs(expected)),actual+' ≠ '+expected);
const at=(src,x)=>parseFunction(src).fn(x);

test('A1/A2 Math.js typed adapter, explicit vectors, det, dot/outer/add/scale; no fallback',()=>{
 assert.deepEqual(parseMatrixPaste('diag(p,2,sin(3))'),[['p',0,0],[0,2,0],[0,0,'sin(3)']]);
 const a=matrix([[1,2,3],[4,5,6]]), v=vector([1,2]);
 const product=run('multiply',a,vector([1,0,-1]));
 assert.deepEqual(product.value,[-2,-2]);
 assert.deepEqual(product.shape,[2,1]);
 assert.equal(product.orientation,'column');
 const mismatch=request('multiply',v,a);
 assert.equal(mismatch.error.code,'SHAPE');
 assert.match(mismatch.error.message,/2×1.*2×3.*转置/);
 const row=run('transpose',v);
 assert.deepEqual(row.value,v.value);
 assert.equal(row.orientation,'row');
 assert.deepEqual(row.shape,[1,2]);
 const left=run('multiply',row,a);
 assert.deepEqual(left.value,[9,12,15]);
 assert.deepEqual(left.shape,[1,3]);
 assert.equal(left.orientation,'row');
 assert.equal(run('transpose',row).orientation,'column');
 assert.equal(request('multiply',row,v).error.code,'TYPE');
 assert.equal(request('add',row,v).error.code,'SHAPE');
 assert.equal(request('dot',v,vector([1])).error.code,'SHAPE');
 assert.equal(run('dot',v,vector([-2,3])).value,4);
 assert.deepEqual(run('outer',v,vector([-2,3,5])).value,[[-2,3,5],[-4,6,10]]);
 assert.deepEqual(run('add',v,v).value,[2,4]);
 assert.deepEqual(run('scale',scalar(0.5),row).value,[0.5,1]);
 assert.deepEqual(run('scale',a,scalar(-2)).value,[[-2,-4,-6],[-8,-10,-12]]);
 assert.deepEqual(run('multiply',matrix([[2]]),matrix([[3]])).value,[[6]]);
 assert.deepEqual(run('multiply',matrix([[2]]),vector([3])).value,[6]);
 assert.deepEqual(run('multiply',matrix([[1],[2]]),vector([3,4],'row')).value,[[3,4],[6,8]]);
 assert.equal(run('determinant',matrix([[7]])).value,7);
 assert.equal(run('determinant',matrix([[2,4],[1,2]])).value,0);
 assert.equal(run('determinant',matrix([[1e-17,0,0],[0,1,0],[0,0,1]])).value,1e-17);
 assert.equal(request('determinant',a).error.code,'SHAPE');
 assert.equal(request('transpose',vector([1],'invalid')).error.code,'DIRECTION');
 assert.equal(request('transpose',{...v,shape:[1,2]}).error.code,'SHAPE');
 assert.equal(request('transpose',matrix([[1,2],[0]])).error.code,'SHAPE');
 assert.equal(request('scale',scalar(Infinity),v).error.code,'DOMAIN');
 assert.equal(request('scale',scalar(1e308),v).error.code,'RANGE');
 assert.equal(computeRequest({operation:'determinant',inputs:[a],precision:'exact'}).error.code,'PRECISION');
 assert.equal(request('execute',a).error.code,'OPERATION');
});

test('A4/A6 compiled legacy semantics, composition with lexical formals, real domain and typesetting',()=>{
 const cases=[['2x',3,6],['2/3x',9,6],['x(x+1)',3,12],['2sin(x)',Math.PI/2,2],
  ['(x+1)(x-1)',4,15],['2^-2',0,0.25],['-2^2',0,-4],['2^3^2',0,512],['2e-3',1,0.002],
  ['2e',1,2*Math.E],['π+pi',0,2*Math.PI],['log(100)+ln(e)',0,3],
  ['sin(asin(x))+cos(acos(x))+tan(atan(x))',0.5,1.5],['sqrt(x)+abs(-x)',4,6],['exp(x)',2,Math.exp(2)]];
 for(const [src,x,y] of cases){
   const p=parseFunction(src);
   near(p.fn(x),y);
   katex.renderToString(p.tex,{throwOnError:true});
 }
 for(const s of ['ln(0)','exp(10000)','log(-1)','acos(3)','asin(-2)','1/0','1/(1/0)','atan(1/0)','sqrt(-1)^0','1/x','tan(π/2)','1/cos(pi/2)','1/sin(π)','1/tan(2π)'])
   assert.ok(Number.isNaN(at(s,0)),s);
 const tangent=parseFunction('tan(x)').fn;
 for(const k of [-9,-5,-3,-1,1,3,5,9]) {
   const x=k*Math.PI/2, bits=new BigUint64Array(new Float64Array([x]).buffer);
   assert.ok(Number.isNaN(tangent(x)),'exact pole '+x);
   for(const change of [-1n,1n]){
     const neighbor=new Float64Array(new BigUint64Array([bits[0]+change]).buffer)[0];
     const sample=tangent(neighbor);
     assert.ok(Number.isFinite(sample),'finite neighboring real at '+neighbor);
     near(sample,Math.tan(neighbor));
   }
 }
 const f=parseExpression('p*t^2',{allowX:true,parameter:'t'});
 const g=parseExpression('g(x)=f(x)+1',{allowX:true});
 assert.deepEqual(f.symbols,['p']);
 assert.deepEqual(g.calls,['f']);
 for(const p of [2,3,6.25,-0.375]){
   const call=t=>f.run(s=>({p,t})[s]);
   near(g.run(s=>({x:2,f:call})[s]),p*4+1);
 }
 assert.equal(rewriteSymbol('p+pp+p*(4)','p','gain'),'gain+pp+gain*(4)');
 assert.equal(rewriteSymbol('g(x)=f(x)+1','f','h',{allowX:true}),'g(x)=h(x)+1');
 assert.equal(rewriteSymbol('p*t^2','t','gain',{allowX:true,parameter:'t'}),'p*t^2');
 assert.throws(()=>parseExpression('f(2)').run(()=>4),/找不到函数/);
});

test('AST whitelist, scoped identifiers and work budget',()=>{
 for(const source of ['import(x)','constructor(x)','eval(2)','Function(1)','x=2','x!=0','1;2','window.a',
   'x[0]','sqrt()','2!','1:10','[[1]]','parse(1)','a?.b','x^','1 2','0xFF(1,2)','{a:1}',
   'a=>1','1e500','('.repeat(29)+'1'+')'.repeat(29),'1+'.repeat(65)+'1']) {
   assert.throws(()=>parseExpression(source,{allowX:true}),undefined,source);
 }
 const unit=parseExpression('cm+inch');
 assert.deepEqual(unit.symbols,['cm','inch']);
 assert.equal(unit.run(k=>({cm:2,inch:3})[k]),5);
 assert.ok(Number.isNaN(unit.run()));
 // Calling a name shared with a library method only consults declared bindings.
 assert.throws(()=>parseExpression('factorial(500)').run(),/找不到函数/);
 assert.equal(parseExpression('factorial(5)').run(()=>x=>x+1),6);
 const recursive=parseExpression('f(1)');
 const recurse=()=>recursive.run(()=>recurse);
 assert.throws(recurse,/复合过深/);
 assert.equal(at('x^2',3),9);
});

test('A1/A5 real application graph carries provenance and shared bindings into renewed results',()=>{
 const scene=empty('kernel audit');
 function add(type,id,props){scene.nodes.push(node(type,0,0,{id,...props}))}
 add('scalar','p',{symbol:'p',source:'2'});
 add('function','f',{symbol:'f',parameter:'t',source:'p*t^2',probe:2});
 add('function','g',{symbol:'g',parameter:'x',source:'f(x)+1',probe:2});
 add('functionPlot','plot',{curves:[{source:'g(x)'}],probe:2});
 add('matrix','A',{rows:[['p',1],[0,1]]});
 add('vector','v',{values:[1,2]});
 add('calculation','Av',{operation:'multiply'});
 add('vectorPlot','grid',{v:[3,1]});
 for(const [from,to] of [['A','Av.left'],['v','Av.right'],['A','grid.matrix'],['v','grid.vector']])
   scene.edges.push(edge(from+'.value',to,'data'));
 const report=[];
 for(const p of [2,3]){
   scene.revision++;
   scene.nodes[0].source=String(p);
   const r=evaluateScene(JSON.parse(JSON.stringify(scene)));
   assert.equal(r.error,undefined,r.error);
   assert.deepEqual({...r.errors},{});
   assert.equal(r.curves.plot[0].sample,4*p+1);
   assert.deepEqual(r.values.Av,[p+2,2]);
   assert.deepEqual(r.values.grid,r.values.Av);
   for(const id of ['p','f','g','plot','A','Av','grid']){
     assert.equal(r.results[id].engine,'Math.js');
     assert.equal(r.results[id].version,version);
     assert.equal(r.results[id].revision,scene.revision);
   }
   report.push({p,sample:r.curves.plot[0].sample,Av:r.results.Av,grid:r.values.grid});
 }
 const evidence=engineEvidence();
 for(const method of ['parse','compile','evaluate','det','multiply'])assert.ok(evidence.calls[method]>0,method);
 console.log(JSON.stringify({platform:process.platform,arch:process.arch,node:process.version,report,evidence}));
});

test('Deterministic independent oracles: 140 rectangular products, 96 small determinants, 150 composed samples',()=>{
 let seed=0x1200a4;
 const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32};
 const len=(n=7)=>1+Math.floor(next()*n);
 const rows=(m,n)=>Array.from({length:m},()=>Array.from({length:n},()=>len(17)-9));
 // Deliberately separate, tiny cofactor oracle; never used in production.
 const oracle=a=>a.length===1?a[0][0]:a[0].reduce((sum,v,j)=>sum+(-1)**j*v*oracle(a.slice(1).map(r=>r.filter((_,i)=>i!==j))),0);
 for(let i=0;i<140;i++){
   const m=len(),n=len(),k=len();
   const a=rows(m,n),b=rows(n,k);
   const expected=a.map(r=>b[0].map((_,j)=>r.reduce((sum,v,t)=>sum+v*b[t][j],0)));
   assert.deepEqual(run('multiply',matrix(a),matrix(b)).value,expected);
 }
 for(let i=0;i<96;i++){
   const n=len(5),a=rows(n,n);
   assert.equal(run('determinant',matrix(a)).value,oracle(a));
 }
 const p=parseExpression('q*sin(x)^2+log(abs(x)+1)-cos(x)/(x^2+1)',{allowX:true});
 for(let i=0;i<150;i++){
   const q=next()*20-10,x=next()*12-6;
   near(p.run(k=>({q,x})[k]),q*Math.sin(x)**2+Math.log10(Math.abs(x)+1)-Math.cos(x)/(x*x+1));
 }
});
