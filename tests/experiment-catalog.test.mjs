import test from 'node:test'
import assert from 'node:assert/strict'
import {nnCourses} from '../app/public/nn-courses.js'
import {experimentCards} from '../app/public/experiment-catalog-ui.js'
import {makeOrigin,markExperiment} from '../app/public/experiment-origin.js'
import {planContrast,planArchiveComparison} from '../app/public/experiment-transactions.js'
import {node,edge,empty,validate,copySet,paste,prepare} from '../app/public/core.js'
import {preflight} from '../app/public/open-guard.js'

test('uniform catalog has 27 actual templates (including workspace .asc), explicit data-line counts and no duplicated tensor access',async()=>{
 const items=await experimentCards();
 assert.equal(items.filter(c=>!nnCourses.some(x=>x.id===c.id)).length,27);assert.equal(new Set(items.map(c=>c.id)).size,items.length);
 assert.deepEqual(items.filter(c=>nnCourses.some(x=>x.id===c.id)).map(c=>c.id),nnCourses.map(c=>c.id));
 const ws=items.find(c=>c.id==='exp-ltspice-workspace');
 assert.ok(ws&&ws.count===2&&ws.edges===1);
 const circuits=items.filter(c=>c.caseId)
 assert.equal(circuits.length,16);assert.ok(circuits.every(c=>c.dependency.includes('LTspice')&&!c.lt))
 assert.ok(['03','04','12','06-asc'].every(id=>circuits.some(c=>c.caseId===id)))
 assert.ok(circuits.every(c=>c.count===3&&c.edges===2&&c.parts.length===2))
 const atg=items.filter(c=>c.id.startsWith('exp-atg-'))
 assert.deepEqual(atg.map(c=>[c.template,c.count,c.edges]),[['geometry',9,9],['bounds',5,12],['tensor',3,2],['network',2,1],['transform',3,2],['inference',2,1],['metric',3,2]])
 assert.ok(atg.every(c=>c.graph.length===c.edges&&!c.disabled))
 assert.ok(atg.find(c=>c.template==='geometry').parts.some(p=>/标量参数 ×5/.test(p)))
});
test('node receipts round-trip, rename/undo independent, copy only complete batches and never a forced group',()=>{
 const original=empty(),first=[node('text',0,0,{text:'甲'}),node('text',300,70,{text:'乙'})];
 const second=[node('text',0,800,{text:'甲'}),node('text',300,870,{text:'乙'})];
 markExperiment(first,makeOrigin('example-1','第一次'));markExperiment(second,makeOrigin('example-1','第一次'))
 original.nodes.push(...first,...second);original.edges.push(edge(first[0].id+'.right',first[1].id+'.left'));
 preflight(JSON.parse(JSON.stringify(validate(original))));
 assert.notEqual(first[0].experimentOrigin.batch,second[0].experimentOrigin.batch);
 first[0].name='A';assert.equal(first[0].experimentOrigin.title,'第一次');
 const after=structuredClone(original);
 paste(after,copySet(original,[first[0].id]));const solo=after.nodes.at(-1);assert.equal(solo.experimentOrigin,undefined)
 paste(after,copySet(original,first.map(n=>n.id)));const [a,b]=after.nodes.slice(-2)
 assert.equal(a.experimentOrigin.batch,b.experimentOrigin.batch);
 assert.ok(![first[0],second[0]].some(x=>x.experimentOrigin.batch===a.experimentOrigin.batch));
 assert.ok(after.edges.some(e=>e.from===a.id+'.right'&&e.to===b.id+'.left'));assert.equal(a.group,null)
 validate(after)
 const forged=structuredClone(original);forged.nodes[1].experimentOrigin.title='another';
 assert.throws(()=>preflight(forged),/批次/)
 const polluted=structuredClone(original);polluted.nodes[1].experimentOrigin.module='x';
 assert.throws(()=>preflight(polluted),/执行型|未知字段/)
 assert.throws(()=>prepare(original,{docId:original.docId,baseRevision:0,requestId:'try',ops:[{op:'update',id:first[0].id,changes:{experimentOrigin:first[0].experimentOrigin}}]}),/未知字段/)
});
test('contrast plans preserve unrelated, frozen, shared and ownerless channels',()=>{
 const bench={id:'model'},plot={id:'plot',type:'externalPlot'},old={id:'old',type:'externalSource',sourceId:'ltplc'},extra={id:'another',type:'externalPlot'};
 const scene={nodes:[bench,plot,old,extra],edges:[]};
 assert.deepEqual(planContrast(scene,bench,'ltplc'),{kind:'add-pair',reason:null,reused:1,added:2})
 scene.edges.push(edge('model.series','plot.seriesA','data'));
 assert.equal(planContrast(scene,bench,'ltplc').kind,'add-source')
 scene.edges.push(edge('old.series','plot.seriesB','data'));
 assert.equal(planContrast(scene,bench,'ltplc').kind,'separate')
 assert.match(planContrast(scene,bench,'ltplc').reason,/归属/)
 old.experimentOrigin={owner:'model'};
 assert.equal(planContrast(scene,bench,'ltplc').kind,'rerun')
 scene.edges.push(edge('old.series','another.seriesB','data'));
 assert.match(planContrast(scene,bench,'ltplc').reason,/还在其他/)
 scene.edges.pop();
 plot.frozen=[];assert.match(planContrast(scene,bench,'ltplc').reason,/冻结/);delete plot.frozen
 old.sourceId='thermal';assert.equal(planContrast(scene,bench,'ltplc').kind,'separate')
 assert.equal(scene.edges.length,2)
});
test('current archive comparison never replaces CSV/shared/frozen and deduplicates existing B',()=>{
 const a={id:'m'},csv={id:'c',type:'waveform'},arc={id:'r',type:'externalSource',ltArchive:{jobId:'old'}},other={id:'x',type:'externalSource'};
 const p=(id,fields)=>({id,type:'externalPlot',...fields});
 const x={nodes:[a,csv,arc,other,p('owned'),p('manual'),p('frozen',{frozen:[]}),p('locked',{locked:true})],edges:[
   edge('m.series','manual.seriesA','data'),edge('c.series','manual.seriesB','data'),
   edge('m.series','frozen.seriesA','data'),edge('m.series','locked.seriesA','data')
 ]};
 assert.equal(planArchiveComparison(x,'m','old').kind,'new');
 x.edges.push(edge('m.series','owned.seriesA','data'));
 assert.deepEqual(planArchiveComparison(x,'m','old'),{kind:'open',plot:'owned'});
 x.edges.push(edge('x.series','owned.seriesB','data'),edge('x.series','frozen.seriesB','data'));
 assert.equal(planArchiveComparison(x,'m','old').kind,'new');
 x.edges=x.edges.filter(e=>e.to!=='owned.seriesB');x.edges.push(edge('r.series','owned.seriesB','data'));
 assert.deepEqual(planArchiveComparison(x,'m','old'),{kind:'duplicate',plot:'owned'});
 assert.equal(x.edges.find(e=>e.to==='manual.seriesB').from,'c.series');
});
