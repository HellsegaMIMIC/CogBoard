import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join,resolve} from 'node:path';
const root=resolve(process.env.MB_AUDIT_ROOT||resolve(import.meta.dirname,'..'));
const app=join(root,'app');
const {createCatalog,MissingTool}=await import(pathToFileURL(join(app,'public/tool-catalog.js')));
const descriptor=(id,opts={})=>({id,type:id,title:id,version:1,group:'test',depends:[],...opts});
const present=()=>({a:{},b:{}});
test('R03/V03 · atomically create from a trusted loader only',async()=>{
 const tools=createCatalog([descriptor('a'),descriptor('b')],{
   test:async()=>({a:{}}),
 });
 await assert.rejects(tools.load('a'),MissingTool);
 assert.deepEqual(tools.active(),[],'An incomplete group left half-registered tools');
});
test('R03/V03 · concurrent first demand uses one loader initialization',async()=>{
 let init=0;
 const tools=createCatalog([descriptor('a'),descriptor('b')],{test:async()=>{init++;await new Promise(r=>setTimeout(r,5));return present()}});
 assert.deepEqual(tools.active(),[]);assert.deepEqual(tools.counts(),{});
 const [first,second,b]=await Promise.all([tools.load('a'),tools.load('a'),tools.load('b')]);
 assert.strictEqual(first,second);
 assert.ok(b!==first);
 await tools.load('a');
 assert.equal(init,1);assert.equal(tools.counts().test,1);
});
test('R03/V03 · duplicate IDs, unknown version/group/dependency',()=>{
 const l={test:present};
 assert.throws(()=>createCatalog([descriptor('a'),descriptor('a')],l),/无效|重复/);
 assert.throws(()=>createCatalog([descriptor('a',{version:999})],l),/不支持|无效/);
 assert.throws(()=>createCatalog([descriptor('a',{group:'not-registered'})],l),/未知|受信/);
 assert.throws(()=>createCatalog([descriptor('a',{depends:['ghost']})],l),/未知/);
});
test('R03/V03 · URLs and scripts are not tool descriptions and unknown ID cannot load',async()=>{
 const l={test:present};
 for(const k of ['url','module','script'])
  assert.throws(()=>createCatalog([descriptor('a',{[k]:'https://example.invalid/never-read.js'})],l));
 const valid=createCatalog([descriptor('a')],l);
 await assert.rejects(valid.load('https://example.invalid/never-read.js'),MissingTool);
 await assert.rejects(valid.load('unregistered'),MissingTool);
 assert.deepEqual(valid.counts(),{});
});
test('R03/V03 · rejects direct same-group dependency cycle',()=>{
 assert.throws(()=>createCatalog([descriptor('a',{depends:['b']}),descriptor('b',{depends:['a']})],{test:present}),/循环/);
});
test('R03/V03 · group dependency lifting cannot create new cycles',()=>{
 const descriptors=[descriptor('a1',{group:'groupA',depends:['b1']}),descriptor('a2',{group:'groupA'}),
                    descriptor('b1',{group:'groupB'}),descriptor('b2',{group:'groupB',depends:['a2']})];
 assert.throws(()=>createCatalog(descriptors,{groupA:()=>({a1:{},a2:{}}),groupB:()=>({b1:{},b2:{}})}),/循环/);
});

