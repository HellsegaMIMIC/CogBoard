import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const root=resolve(process.env.MB_AUDIT_ROOT||resolve(import.meta.dirname,'..'));
const app=join(root,'app','public');
const {ensureTools}=await import(pathToFileURL(join(app,'tool-catalog.js')));
const {evaluateScene}=await import(pathToFileURL(join(app,'compute.js')));
test('V05 01C: dual-input vector result and matrix determinant must both remain visible',async()=>{
 const d=JSON.parse(await readFile(join(root,'board','01','01C.json'),'utf8'));
 await ensureTools(d.nodes.map(n=>n.type));
 const matrix=d.nodes.find(n=>n.id==='M'),exp=d.nodes.find(n=>n.id==='experiment');
 exp.time=0;
 const [a,b]=exp.initial,[[m11,m12],[m21,m22]]=matrix.rows;
 const target=[m11*a+m12*b,m21*a+m22*b],det=m11*m22-m12*m21;
 const computed=evaluateScene(d);
 assert.deepEqual(computed.values.plot,target);
 assert.deepEqual(computed.diagnostics.plot.inputShapes,[[2,2],[2,1]]);
 assert.equal(computed.diagnostics.M.determinant,det);
 assert.equal(computed.diagnostics.plot.determinant,det,'Matrix determinant was lost at vector projection; never display a real number as “out of range”.');
});

