import test from 'node:test';
import assert from 'node:assert/strict';
import {empty,node,edge,remove,validate,prepare} from '../public/core.js';
import {evaluateScene,portSchema} from '../public/compute.js';
import {computeRequest} from '../public/engine.js';
import {createNnRecipe,nnCourses} from '../public/nn-courses.js';
import {aggregate} from '../public/external-tools.js';
import {validateTraining} from '../public/nn-tools.js';
const make=key=>createNnRecipe(key,{node,edge,empty});
test('every starter card is insertable alone and graph feedback remains disallowed',()=>{
 const s=empty();
 for(const type of ['nnDataset','nnNetwork','nnTrainer','nnGraph','nnProbe'])s.nodes.push(node(type,10,50));
 validate(s);
 assert.equal(s.edges.length,0);
 const s2=empty(),probe=node('nnProbe',0,0),probe2=node('nnProbe',400,0);
 s2.nodes=[probe,probe2];
 s2.edges=[edge(probe.id+'.value',probe2.id+'.signal','data'),edge(probe2.id+'.value',probe.id+'.signal','data')];
 assert.throws(()=>validate(s2),/循环依赖/);
});
test('existing Math.js adapter supports stable row Softmax and general signal/kernels',()=>{
 const r=computeRequest({operation:'softmaxRows',inputs:[{type:'matrix',value:[[10000,10000,9999],[1,-1,2]]}]});
 assert.equal(r.engine,'Math.js');assert.equal(r.ok,true);
 assert.equal(r.value[0][0],r.value[0][1]);assert.ok(Math.abs(r.value[0][2]-1/(2*Math.E+1))<1e-15);
 assert.ok(r.value.every(row=>Math.abs(row.reduce((a,b)=>a+b,0)-1)<1e-15));
 const conv=(a,b)=>computeRequest({operation:'correlate1d',inputs:[{type:'vector',value:a,orientation:'row'},{type:'vector',value:b,orientation:'column'}]});
 assert.deepEqual(conv([2,3,-2,1],[1,-2]).value,[-4,7,-4]);
 assert.equal(conv([2,3],[1,3,8]).error.code,'SHAPE');
});
test('all lesson recipes are actual documented native cards; deleting teaching note never changes data edges or results',()=>{
 for(const c of nnCourses){
  const s=make(c.id);validate(s);assert.equal(s.nodes.length,c.count);assert.equal(s.edges.length,c.edges);
  const r=evaluateScene(s),ref=JSON.stringify(r.values);
  assert.equal(r.pending.length,0);
  remove(s,s.nodes.filter(n=>n.type==='sticky').map(n=>n.id));validate(s);
  assert.equal(s.edges.length,c.edges);assert.equal(JSON.stringify(evaluateScene(s).values),ref);
 }
 const s=make('nn-convolution'),probe=s.nodes.find(n=>n.type==='nnProbe');
 assert.deepEqual(evaluateScene(s).values[probe.id],[0,1,2,-1,-2]);
 s.nodes[1].values=[1,-1];assert.deepEqual(evaluateScene(s).values[probe.id],[0,-1,-2,1,2]);
});
test('neural tools accept the same config in an authorized board batch; AI cannot inject a training result',()=>{
 const s=empty(),id='nn-editor-check';
 const n=prepare(s,{requestId:'nn-test-create',docId:s.docId,baseRevision:s.revision,ops:[{op:'create',type:'nnNetwork',id,x:0,y:0,config:{inputSize:1,layers:[{size:1,activation:'linear'}]}}]}).scene;
 assert.equal(n.nodes[0].config.inputSize,1);
 assert.throws(()=>prepare(s,{requestId:'nn-test-forge',docId:s.docId,baseRevision:s.revision,ops:[{op:'create',type:'nnTrainer',id,x:0,y:0,training:{fake:true}}]}),/未知字段 training/);
 assert.throws(()=>validateTraining({signature:'x',step:1,engine:'PyTorch',version:'test',history:[],checkpoint:{}}),/训练记录历史/);
});
test('generic probe re-emits existing numeric inputs with shape rather than copying a value into the board',()=>{
 const s=empty(),matrix=node('matrix',0,0,{rows:[[2,3],[5,7]]}),p=node('nnProbe',400,0,{config:{path:'1.0'}});
 s.nodes=[matrix,p];s.edges=[edge(matrix.id+'.value',p.id+'.signal','data')];validate(s);
 let r=evaluateScene(s);
 assert.equal(r.values[p.id],5);assert.equal(portSchema(p,s,r).outputs[0].type,'scalar');
 matrix.rows[1][0]=11;r=evaluateScene(s);assert.equal(r.values[p.id],11);
});
test('training plot adapter validates index steps and never misrepresents steps as seconds',()=>{
 const v={format:'indexed-v1',title:'demo',engine:'PyTorch',axis:{kind:'step',unit:'step'},lines:[{id:'loss',label:'损失',unit:'1',points:[[0,.7],[20,.1]]}]};
 assert.deepEqual(aggregate(v).axis,{kind:'step',unit:'step'});
 assert.throws(()=>aggregate({...v,lines:[{...v.lines[0],points:[[0,.7],[.5,.1]]}]}),/步/);
});
