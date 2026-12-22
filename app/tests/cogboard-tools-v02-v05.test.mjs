import test from 'node:test'
import assert from 'node:assert/strict'
import {commands,searchTools,packTools} from '../public/workspace-ui.js'
import {entryIdentity} from '../public/tool-identity.js'
import {atgEntries,atgEntryConfig,manifest} from '../public/tool-manifest.js'
import {makeWorkspace,workspaceStorage} from '../public/workspace.js'
import {ensureTools} from '../public/tool-catalog.js'
import {empty,node,validate} from '../public/core.js'
import {evaluateScene,portSchema} from '../public/compute.js'
import {standaloneAtg} from '../public/atg-runtime.js'

test('R4: stable identities, package scopes and cross-package search deduplicate',()=>{
 assert.equal(commands.filter(x=>x.group!=='nn').length,45)
 assert.equal(new Set(commands.map(x=>x.id)).size,commands.length)
 assert.deepEqual(packTools('learning'),['nnDataset','nnNetwork','nnTrainer','nnGraph','nnProbe'])
 assert.ok(commands.every(x=>entryIdentity(x.id)))
 assert.ok(!commands.some(x=>x.id==='snapshot'))
 assert.ok(manifest.some(d=>d.type==='snapshot'&&d.hiddenInCatalog))
 assert.deepEqual(packTools('circuit'),['rc','waveform'])
 assert.deepEqual(packTools('circuitLab'),['circuitBench','circuit3d'])
 assert.deepEqual(packTools('external'),['waveform','externalSource','externalPlot'])
 assert.equal(searchTools({text:'矩阵'}).filter(x=>x.id==='matrix').length,1)
 assert.deepEqual(searchTools({text:'RC'}).map(x=>x.id).sort(),['circuitBench','externalSource','rc'])
 for(const [old,id] of [['电路原理图','circuitBench'],['采样曲线','waveform'],['外部仿真源','externalSource'],['波形示波器','externalPlot'],['公式','formula']]){
  assert.equal(searchTools({text:old}).filter(x=>x.id===id).length,1)
 }
 assert.deepEqual(searchTools({text:'T4'}).map(x=>x.id),['T4','T4-points','T4-cost'])
 assert.deepEqual(searchTools({text:'T4',role:'source'}).map(x=>x.id),['T4-points'])
 assert.deepEqual(searchTools({role:'model',pack:'circuitLab'}).map(x=>x.id),['circuitBench'])
 assert.deepEqual(searchTools({text:'公式',pack:'math'}).map(x=>x.id),['formula'])
 assert.deepEqual(searchTools({text:'波形示波器',pack:'circuit'}).map(x=>x.id),['externalPlot'])
 assert.equal(searchTools({text:'矩阵',pack:'math'}).filter(x=>x.id==='matrix').length,1)
})
test('R5: all thirteen ATG entry configurations create valid single native nodes; no invented theorem',async()=>{
 await ensureTools(['atg'])
 const domain=empty()
 const byID=new Map()
 for(const entry of atgEntries){
  const n=node('atg',0,0,{tool:entry.variant,config:atgEntryConfig(entry.id,standaloneAtg(entry.variant))})
  assert.equal(n.config.mode,entry.mode)
  domain.nodes.push(n);byID.set(entry.id,n)
 }
 validate(domain)
 assert.equal(domain.edges.length,0)
 const evaluated=evaluateScene(domain)
 for(const e of atgEntries)assert.equal(evaluated.errors[byID.get(e.id).id],undefined,e.id)
 const ports=id=>portSchema(byID.get(id),domain,evaluated).outputs.map(x=>x.id)
 const result=id=>evaluated.atg[byID.get(id).id]
 assert.deepEqual(ports('T4-points'),['points'])
 assert.ok(ports('T4').includes('perimeter')&&!ports('T4').includes('cost'))
 assert.ok(ports('T4-cost').includes('cost')&&ports('T4-cost').includes('geometry'))
 assert.ok(ports('T7').includes('samples')&&!ports('T7').includes('budget'))
 assert.ok(ports('T7-budget').includes('budget')&&!ports('T7-budget').includes('samples'))
 assert.ok(Object.values(result('T7-budget').conditions.facts).every(x=>x.state==='unknown'))
 assert.ok(ports('T8').includes('residualNorm')&&!ports('T8').includes('lower'))
 assert.ok(ports('T8-theorem').includes('lower')&&!ports('T8-theorem').includes('rankBound'))
 assert.equal(result('T8-theorem').ok,false)
 assert.equal(result('T8-theorem').rules.planar.state,'unknown')
 assert.equal(result('T8-theorem').lower,null)
 assert.match(result('T8-theorem').summary,/T2.*T4/)
})
test('R4/R5: previous preference keys and new modes survive custom layout save',()=>{
 let data
 const storage={getItem:key=>{assert.equal(key,workspaceStorage);return data},setItem:(k,v)=>{assert.equal(k,workspaceStorage);data=v}}
 const a=makeWorkspace(commands,storage)
 a.select('circuit')
 a.pin('T4',true);a.pin('T4-points',true);a.pin('T4-cost',true);a.pin('T7-budget',true);a.pin('T8-theorem',true)
 a.move('T7-budget',-1);a.customize('数学实验布局')
 const reopened=makeWorkspace(commands,storage)
 assert.deepEqual(reopened.current(),a.current())
 assert.equal(reopened.current().title,'数学实验布局')
 assert.equal(reopened.known.get('T7-budget').mode,'budget')
 assert.equal(reopened.known.get('T8-theorem').mode,'theorem')
 assert.equal(reopened.known.get('T4').mode,'measure')
 assert.throws(()=>a.pin('snapshot',true),/不可用/)
})

test('R5/V05: older bounds template keeps independent plane and rank rules with its twelve edges',async()=>{
 const {readFile}=await import('node:fs/promises')
 const fixture=JSON.parse(await readFile(new URL('../public/combinations/bounds.json',import.meta.url),'utf8'))
 const original=structuredClone(fixture)
 validate(fixture)
 assert.equal(fixture.nodes.length,5);assert.equal(fixture.edges.length,12)
 const e=evaluateScene(fixture)
 assert.equal(e.atg.plane.rules.planar.enabled,true)
 assert.equal(e.atg.plane.rules.rank.enabled,false)
 assert.equal(e.atg.rank.rules.planar.enabled,false)
 assert.equal(e.atg.rank.rules.rank.enabled,true)
 assert.ok(Math.abs(e.atg.plane.lower-(-16.25772328964195))<1e-10)
 assert.ok(Math.abs(e.atg.rank.rankBound-1.5038285589104083)<1e-10)
 assert.deepEqual(fixture,original)
})
