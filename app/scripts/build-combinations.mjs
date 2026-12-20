import {writeFile,mkdir} from 'node:fs/promises'
import {empty,node,edge,validate} from '../public/core.js'
import {standaloneAtg} from '../public/atg-runtime.js'
import {evaluateScene} from '../public/compute.js'
import {combinations} from '../public/atg-combinations.js'
const specs={
 geometry:{
  nodes:[
   ['source','T4','点集',0,0,{mode:'points',points:[{id:'a',x:0,y:0},{id:'b',x:2,y:0},{id:'c',x:2,y:1},{id:'d',x:0,y:1}]}],
   ['measure','T4','全点集边界',530,0,{}],
   ['subsetA','T4','A 组几何',530,440,{selection:['a','b','c','d']}],
   ['subsetB','T4','B 组几何',530,880,{selection:['a','b']}],
   ['nA','scalar','A 组档数',530,1320,{symbol:'da',source:'4'}],
   ['nB','scalar','B 组档数',810,1320,{symbol:'db',source:'2'}],
   ['costA','scalar','A 组成本',1090,460,{symbol:'wa',source:'ha*ln(da)/ln(2)'}],
   ['costB','scalar','B 组成本',1090,900,{symbol:'wb',source:'hb*ln(db)/ln(2)'}],
   ['total','scalar','合计',1450,680,{symbol:'sumCost',source:'wa+wb'}],
  ],edges:[['source.points','measure.points'],['source.points','subsetA.points'],['source.points','subsetB.points'],
           ['subsetA.delta','costA.ha'],['subsetB.delta','costB.hb'],['nA.value','costA.da'],['nB.value','costB.db'],
           ['costA.value','total.wa'],['costB.value','total.wb']]
 },
 metric:{
   nodes:[['scalar','scalar','数值来源',0,0,{symbol:'qa',source:'27/2'}],
     ['first','T6','三进度量',340,0,{p:3,q:3}],['second','T6','二进度量',340,440,{p:2,q:3}]],
   edges:[['scalar.value','first.a'],['scalar.value','second.a']]
 },
 bounds:{
  nodes:[
   ['index','T2','共享索引',0,0,{ports:[{id:'x',name:'x',d:2,group:'g'},{id:'y',name:'y',d:2,group:'g'}]}],
   ['geometry','T4','共享点集与几何条件',0,440,{mode:'cost',points:[{id:'x',x:0,y:0},{id:'y',x:1,y:0}]}],
   ['ordinary','T8','分解及残差',530,0,{operation:'decomposition',Y:[[1,0],[0,1]],Z:[[0,0],[0,1]],G:[[256,0],[0,0]],L:[['1/4',0],[0,0]],solve:'Z',b:2,q:8}],
   ['plane','T8','独立平面规则',1060,0,{mode:'theorem',rule:'plane',source:'linked',b:2,q:8,solve:'check'}],
   ['rank','T8','独立切分秩规则',1060,440,{mode:'theorem',rule:'rank',source:'linked',b:2,q:8,solve:'check',cutBasis:'ports',cut:['x']}]],
  edges:[['index.groups','geometry.groups'],['index.tensor','ordinary.Y'],
      ...['plane','rank'].flatMap(id=>[['index.tensor',id+'.Y'],['geometry.geometry',id+'.geometry'],
          ...['Z','G','L'].map(k=>['ordinary.out'+k,id+'.'+k])])]
 },
 tensor:{
  nodes:[['constraint','T2','索引约束',0,0,{}],['slice','T1','切片',530,0,{}],
         ['rank','T1','独立展开秩视图',530,440,{measureRank:true}]],
  edges:[['constraint.tensor','slice.tensor'],['constraint.tensor','rank.tensor']]
 },
 network:{
  nodes:[['net','T3','张量网络',0,0,{}],['table','T1','独立表格',530,0,{}]],
  edges:[['net.tensor','table.tensor']]
 },
 transform:{
  nodes:[['input','T1','数据源',0,0,{tensor:{axes:['axis'],shape:[2],values:[3,5]}}],
         ['change','T5','模式乘积',530,0,{matrix:[[1,0],[0,1]]}],['table','T1','结果视图',1060,0,{}]],
  edges:[['input.tensor','change.tensor'],['change.tensor','table.tensor']]
 },
 inference:{
  nodes:[['growth','T7','解析条件源',0,0,{mode:'budget',n:16,m:'n^2',b:'1',q:'n',epsilon:'1/n'}],
         ['graph','T9','条件与命题',530,0,{focus:'condition',nodes:[
          {id:'condition',title:'项数增长条件',kind:'assumption',requires:[{id:'terms',method:'analytic'}]},
          {id:'claim',title:'仅当该条件成立时采用此分支',kind:'lemma'},
         ],edges:[{from:'condition',to:'claim',kind:'logic'}],removed:[]}]],
  edges:[['growth.conditions','graph.conditions']]
 },
}
const out=new URL('../public/combinations/',import.meta.url)
await mkdir(out,{recursive:true})
for(const [name,{nodes,edges}] of Object.entries(specs)){
 const s=empty(combinations[name]);s.docId='combo-'+name
 s.nodes=nodes.map(([id,tool,label,x,y,diff])=>tool==='scalar'?node('scalar',x,y,{id,group:'parts',name:label,...diff}):node('atg',x,y,{id,tool,group:'parts',name:label,config:{...standaloneAtg(tool),...diff}}))
 s.edges=edges.map(([from,to],i)=>edge(from,to,'data',{id:'e-'+(i+1)}))
 validate(s)
 const result=evaluateScene(s)
 if(Object.keys(result.errors).length)throw Error(name+': '+JSON.stringify(result.errors))
 await writeFile(new URL(name+'.json',out),JSON.stringify(s,null,2)+'\n')
}
