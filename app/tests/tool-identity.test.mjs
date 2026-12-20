import test from 'node:test'
import assert from 'node:assert/strict'
import {entryIdentity,nodeIdentity,roles} from '../public/tool-identity.js'
import {ensureTools} from '../public/tool-catalog.js'
import {computeAtg,validateAtg,atgPorts,standaloneAtg} from '../public/atg-runtime.js'
import {empty,node,edge,validate} from '../public/core.js'
import {evaluateScene} from '../public/compute.js'
test('one static entry per public identity, including narrow mode keys and hard-separated actions',()=>{
 for(const [id,title,role,pack] of [
  ['pan','平移画布','command','basics'],['formula','静态公式','static','basics'],
  ['waveform','CSV 采样源','source','external'],['circuitBench','电路模型','model','circuitLab'],
  ['externalPlot','双通道示波器','instrument','external'],['T4-points','点集编辑','source','tensor'],['T4-cost','分组成本','compute','tensor'],
  ['T7-budget','渐近条件计算','compute','tensor'],['T8-theorem','下界条件核验','verify','tensor'],['snapshot','冻结快照','readonly','internal']
 ]){
  const d=entryIdentity(id);assert.equal(d.title,title);assert.equal(d.role,role);assert.equal(d.pack,pack);assert.ok(roles[d.role]?.label)
 }
 assert.equal(entryIdentity('constructor'),undefined)
 assert.equal(entryIdentity('pan').action,'switch');assert.equal(entryIdentity('waveform').action,'file');
 assert.equal(entryIdentity('snapshot').action,'internal')
})
test('instance, style and positions do not classify nodes; T1 uses real wire and broken state',()=>{
 const n={id:'a1',type:'atg',tool:'T1',name:'电路模型 <script>',color:'#f00',x:50000,config:{}}
 const text=nodeIdentity(n);assert.equal(text.title,'张量数据');assert.equal(text.role,'source')
 const fake=nodeIdentity(n,{scene:{edges:[edge('other.right','a1.left','visual')]}})
 assert.equal(fake.title,'张量数据')
 const data=nodeIdentity(n,{scene:{edges:[edge('src.value','a1.tensor','data')]}})
 assert.equal(data.title,'张量查看器');assert.equal(data.role,'view')
 assert.equal(nodeIdentity({...n,broken:['tensor']}).state,'invalid')
 assert.equal(nodeIdentity({...n,inputSnapshots:{tensor:{label:'frozen'}}}).title,'张量数据')
 assert.equal(nodeIdentity({...n,name:'张量浏览器'}).displayInstance,'')
 assert.equal(nodeIdentity({type:'scalar',name:'A'},{scene:{edges:[]}}).role,'source')
})
test('unrecognized future mode is a non-computing card: bounded data, old edges and legacy fallback stay literal',async()=>{
 await ensureTools(['atg','function','externalPlot'])
 const board=empty(),future={...standaloneAtg('T7'),mode:'future-v2',options:{future:true}}
 const n=node('atg',0,0,{tool:'T7',config:future}),plot=node('externalPlot',500,0)
 board.nodes.push(n,plot);board.edges.push(edge(n.id+'.samples',plot.id+'.seriesA','data'))
 validate(board)
 const r=evaluateScene(board)
 assert.equal(r.values[n.id],undefined)
 assert.match(r.errors[n.id],/模式未识别/)
 assert.equal(atgPorts(n).outputs.every(o=>o.available===false),true)
 assert.match(r.values[plot.id].issues[0].message,/上游/)
 assert.deepEqual(n.config,future)
 assert.equal(nodeIdentity(n).title,'渐近比较')
 assert.equal(nodeIdentity(n).modeStatus,'unknown')
 assert.equal(nodeIdentity({...n,config:{mode:'legacy'}}).modeStatus,'legacy')
 assert.throws(()=>computeAtg(n,{}),/模式未识别/)
 assert.throws(()=>validateAtg({...n,config:JSON.parse('{"mode":"future-v2","__proto__":{}}')}),/无效配置键/)
 const bad={...n,config:{...standaloneAtg('T7'),mode:'compare',left:''}}
 assert.throws(()=>validateAtg(bad))
})
