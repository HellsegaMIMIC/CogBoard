import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,node,edge,validate,prepare,copySet,paste} from '../public/core.js'
import {freezeSource} from '../public/source-snapshot.js'
import {evaluateScene} from '../public/compute.js'
import {openDocument} from '../public/open-guard.js'
test('Freeze RC voltage as an independent typed 2×1 V observation; source and display remain separate',async()=>{
 const s=empty();s.nodes=[node('rc',0,0,{id:'R'}),node('vectorPlot',800,0,{id:'V'})];s.edges=[edge('R.value','V.vector','data')];
 validate(s);
 const snapshot=freezeSource(s,s.edges[0]);
 const result=evaluateScene(validate(s));
 assert.deepEqual(result.values.V,[1,0]);
 assert.equal(result.results[snapshot.id].unit,'V');assert.equal(result.results[snapshot.id].readOnly,true);
 s.nodes[0].time=1;
 const newValue=evaluateScene(validate(s));
 assert.notDeepEqual(newValue.values.R,[1,0]);assert.deepEqual(newValue.values.V,[1,0]);
 assert.throws(()=>prepare(s,{docId:s.docId,baseRevision:s.revision,requestId:'no',ops:[{op:'update',id:snapshot.id,changes:{sample:{}}}]}));
 const reopened=(await openDocument(JSON.parse(JSON.stringify(s)))).scene;
 assert.deepEqual(evaluateScene(reopened).values.V,[1,0]);
 const copy=empty();paste(copy,copySet(reopened,[snapshot.id,'V']),0,0);
 assert.deepEqual(evaluateScene(validate(copy)).values[copy.nodes.find(n=>n.type==='vectorPlot').id],[1,0]);
})
test('Unavailable future package data stays unmodified; illegal fields are not accepted as missing',async()=>{
 const b=empty();b.nodes=[node('rc',0,0,{toolVersion:91})];const raw=JSON.stringify(b);
 const r=await openDocument(JSON.parse(raw),{original:new Blob(['  '+raw+'\n'])});
 assert.equal(r.missing.length,1);assert.equal(await r.original.text(),'  '+raw+'\n');
 const wrong=JSON.parse(raw);wrong.nodes[0].initial=['bad',0];
 await assert.rejects(openDocument(wrong),/范围/);
 wrong.nodes[0].initial=[1,0];wrong.nodes[0].script='/unknown.js';
 await assert.rejects(openDocument(wrong),/不允许/);
});
