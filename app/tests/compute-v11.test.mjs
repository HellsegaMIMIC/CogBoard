import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExpression,parseFunction,symbolOK} from '../public/expressions.js';
import {evaluateScene,portSchema,assertAcyclic,validateComputeNode,renameScalarReferences} from '../public/compute.js';
import {matrixShape,parseMatrixPaste,transform,multiply,transpose,determinant} from '../public/numeric.js';
import {computeRequest} from '../public/engine.js';
import {empty,node,edge,validate,snapshot,prepare,remove} from '../public/core.js';

const add=(doc,type,id,fields)=>doc.nodes.push(node(type,0,0,{id,...fields}));
const connect=(doc,from,to)=>doc.edges.push(edge(from,to,'data'));
const math=(source,x=0,params={})=>parseExpression(source,{allowX:true}).run(name=>name==='x'?x:params[name]);
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10,x+' != '+y);
const scene=()=>empty('新版计算回归');

test('safe expression language, constants, functions, labels and domain reporting',()=>{
 const expr=parseExpression('f(x) = p*x^2+q',{allowX:true});
 assert.deepEqual(expr.symbols,['p','q']);assert.equal(expr.label,'f');
 assert.equal(expr.run(k=>({p:2,q:1,x:3})[k]),19);
 assert.equal(math('2x',4),8); assert.equal(math('2(x+1)',4),10); assert.equal(math('exp(-x)',0),1);
 assert.equal(math('(x+1)(x-1)',4),15);assert.equal(math('2sin(x)',Math.PI/2),2);
 assert.equal(math('2^3^2'),512);assert.equal(math('-2^2'),-4);assert.equal(math('2^-2'),.25);
 assert.equal(math('2e-3'),.002);near(math('2e'),2*Math.E);
 assert.equal(math('ln(x)+abs(-4)+sqrt(9)',1),7);assert.equal(math('log(100)'),2);
 assert.ok(Number.isNaN(math('ln(x)',0))); assert.ok(Number.isNaN(math('sqrt(x)',-2)));
 assert.ok(Number.isNaN(math('1/0')));assert.ok(Number.isNaN(math('exp(10000)')));
 assert.equal(parseFunction('1/(x-k)').fn.denominators[0](5,1),4);
 for(const invalid of ['alert(1);','Math.sin(x)','a.b','x=7','1..2','x[0]','x=>1','@p','p++','sin','\\href{}','()','9'.repeat(241)])
   assert.throws(()=>parseExpression(invalid,{allowX:true}),/位|字符/);
 for(const reserved of ['e','pi','x','sqrt','constructor','_p','a-b'])assert.equal(symbolOK(reserved),false);
 assert.equal(symbolOK('p_gain2'),true);
});

test('rectangular shapes, paste with spaces/tabs, exact integer determinant and 4×5 by 5×3',()=>{
 const diagonal=parseMatrixPaste(' diag(1, 1, 2) ');
 assert.deepEqual(transform(diagonal,[3,4,5]),[3,4,10]);assert.equal(determinant(diagonal),2);
 assert.deepEqual(parseMatrixPaste('1\t2\t3\n4\t5\t6'),[[1,2,3],[4,5,6]]);
 assert.deepEqual(parseMatrixPaste('\t2\t\n3\t\t4\n'),[[0,2,0],[3,0,4]]);
 assert.deepEqual(parseMatrixPaste('[[1,"gain"],[2,0]]'),[[1,'gain'],[2,0]]);
 assert.deepEqual(transform([[1,2,3],[4,5,6]],[1,0,-1]),[-2,-2]);
 assert.deepEqual(transpose([[1,2,3],[4,5,6]]),[[1,4],[2,5],[3,6]]);
 assert.equal(determinant([[1,2,3],[4,5,6],[7,8,9]]),0);
 assert.equal(determinant([[0,1,0],[1,0,0],[0,0,3]]),-3);
 const A=[[1,2,3,4,5],[5,4,3,2,1],[-1,0,1,2,3],[2,2,2,2,2]],B=[[2,0,1],[-1,3,0],[1,1,1],[0,1,-1],[2,-2,1]];
 assert.deepEqual(multiply(A,B),[[13,3,5],[11,15,7],[5,-3,1],[8,6,4]]);
 assert.throws(()=>multiply([1,2,3],[2,2,2]),/点积.*外积/);
 assert.equal(computeRequest({operation:'dot',inputs:[{type:'vector',value:[1,2,3]},{type:'vector',value:[2,2,2]}]}).value,12);
 assert.throws(()=>matrixShape([[1,2],[4]]),/第 2 行/);
 assert.throws(()=>determinant(A),/4×5.*行数和列数/);
 assert.throws(()=>transform(A,[2,2]),/4×5.*2×1.*5 个分量/);
 assert.throws(()=>multiply(B,B),/5×3.*5×3.*列数.*行数/);
 assert.throws(()=>validateComputeNode({type:'matrix',rows:[Array(21).fill(1)]}),/20/);
});

test('same parameter recalculates multiple objects; explicit determinant source, dimension and syntax diagnostics',()=>{
 const doc=scene();
 add(doc,'functionPlot','Function',{curves:[{source:'f(x)=p*x^2+q'},{source:'g(x)=sqrt(x)'},{source:'2x+ln(x)+abs(-1)'}],probe:3});
 add(doc,'matrix','A',{rows:[[1,0,0],[0,1,0],[0,0,'p']]});
 add(doc,'vector','V',{values:[3,4,5]});
 add(doc,'calculation','Av',{operation:'multiply'});
 add(doc,'calculation','Det',{operation:'determinant'});
 add(doc,'scalar','downstream',{symbol:'result',source:'2*d'});
 add(doc,'scalar','P',{symbol:'p',source:'2'});
 add(doc,'scalar','Q',{symbol:'q',source:'1'});
 connect(doc,'A.value','Av.left');connect(doc,'V.value','Av.right');
 connect(doc,'A.value','Det.left');connect(doc,'Det.value','downstream.d');
 validate(doc);
 const r=evaluateScene(doc);
 assert.deepEqual(r.values.Av,[3,4,10]);assert.equal(r.values.downstream,4);
 assert.equal(r.curves.Function[0].sample,19);assert.ok(Number.isNaN(r.curves.Function[1].run(-1)));
 assert.equal(r.diagnostics.A.determinant,2);
 assert.ok(r.dependencies.some(e=>e.from==='P.value'&&e.to==='A.p'&&e.implicit));
 assert.deepEqual(portSchema(doc.nodes[3],doc,r).outputs[0].shape,[3,1]);
 assert.equal(snapshot(doc,{ids:['Av']}).nodes[0].value[2],10);
 const batch={requestId:'real-op',docId:doc.docId,baseRevision:0,ops:[{op:'update',id:'P',changes:{source:'3'}}]};
 const after=prepare(doc,batch).scene,
   actual=snapshot(after,{ids:['A','Av','Function']});
 assert.equal(actual.nodes.find(n=>n.id==='Function').samples[0].value,28);
 assert.deepEqual(actual.nodes.find(n=>n.id==='Av').value,[3,4,15]);
 assert.throws(()=>prepare(after,batch),/冲突/);
 const shadow=structuredClone(after);
 shadow.nodes.find(n=>n.id==='A').rows=[[1,2,3],[4,5,6],[7,8,'sqrt(-1)']];
 assert.match(evaluateScene(shadow).errors.A,/第 3 行、第 3 列.*未定义/);
 assert.equal(evaluateScene(doc).curves.Function[0].sample,19);
});

test('rename, explicit aliases, scope after deletion and cycle errors preserve valid state',()=>{
 const doc=scene();
 add(doc,'scalar','p',{symbol:'p',source:'2'});
 add(doc,'scalar','q',{symbol:'q',source:'5'});
 add(doc,'matrix','A',{rows:[['p',2],['q',1]]});
 add(doc,'functionPlot','F',{curves:[{source:'f(x)=p x'}],probe:3});connect(doc,'q.value','F.p');validate(doc);
 renameScalarReferences(doc,'p','gain_2');doc.nodes[0].symbol='gain_2';
 assert.deepEqual(doc.nodes[2].rows,[['gain_2',2],['q',1]]);
 assert.equal(doc.nodes[3].curves[0].source,'f(x)=p x');
 assert.equal(evaluateScene(doc).curves.F[0].sample,15);
 const serialized=JSON.parse(JSON.stringify(doc));assert.equal(evaluateScene(validate(serialized)).curves.F[0].sample,15);
 const before=structuredClone(doc);
 const added={...doc.nodes[0],id:'candidate',symbol:'other',source:'gain_2+1'};
 doc.nodes.push(added);
 const batch={requestId:'cycle',docId:doc.docId,baseRevision:0,ops:[{op:'update',id:'p',changes:{source:'other'}}]};
 assert.throws(()=>prepare(doc,batch),/循环依赖.*gain_2.*other.*gain_2/);
 assert.equal(doc.nodes[0].source,'2');
 assert.throws(()=>renameScalarReferences(doc,'p','q'),/重复/);
 const self=structuredClone(before);self.nodes[0].source='gain_2+1';assert.throws(()=>assertAcyclic(self),/gain_2 → gain_2/);
 remove(doc,['q']);assert.match(evaluateScene(doc).errors.F,/找不到参数「p」/);
 assert.match(evaluateScene(doc).errors.A,/第 2 行、第 1 列.*找不到参数「q」/);
 assert.equal(evaluateScene(before).curves.F[0].sample,15);
});

test('independent graph cycle check and evaluation handle the structural maximum of 1500 nodes',()=>{
 const doc=scene();
 for(let i=0;i<1500;i++)add(doc,'scalar','n'+i,{symbol:'p'+i,source:i===1499?'1':'p'+(i+1)+'+1'});
 assert.equal(evaluateScene(doc).values.n0,1500);
});
