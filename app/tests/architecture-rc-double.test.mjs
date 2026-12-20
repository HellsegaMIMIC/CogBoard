import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,access} from 'node:fs/promises'
import {node,empty,edge,validate,snapshot,copySet,paste,prepare} from '../public/core.js'
import {evaluateScene} from '../public/compute.js'
import {createCatalog,ensureTools,toolFor} from '../public/tool-catalog.js'
import {makeToolClock} from '../public/tool-clock.js'

const close=(a,b,eps=1e-9)=>assert.ok(Math.abs(a-b)<=eps,a+' ≠ '+b)
const find=(s,id)=>s.nodes.find(n=>n.id===id)
const json=scene=>JSON.parse(JSON.stringify(scene))
const fixture=async name=>{
  const uri=new URL('../public/courses/'+name+'.json',import.meta.url)
  const paths=process.env.MB_ARCH_SOURCE?[new URL(name+'.json',new URL(process.env.MB_ARCH_SOURCE.endsWith('/')?process.env.MB_ARCH_SOURCE:process.env.MB_ARCH_SOURCE+'/', 'file:')),uri]:[uri]
  return JSON.parse(await readFile(await (async()=>{for(const p of paths)try{await access(p);return p}catch{}throw Error('missing fixture '+name)})(),'utf8'))
}
test('V03 trusted load deduplication and negative catalog IDs/dependencies',async()=>{
  const desc=(type,extra={})=>({id:type,type,version:1,group:'fine',...extra})
  let initialized=0;
  const calls={fine:async()=>{initialized++;return {plain:{}}}}
  const catalog=createCatalog([desc('plain')],calls)
  assert.deepEqual(catalog.active(),[])
  await Promise.all([catalog.load('plain'),catalog.load('plain')])
  const impl=catalog.implementation('plain')
  assert.ok(impl)
  assert.equal(await catalog.load('plain'),impl)
  assert.equal(initialized,1)
  assert.deepEqual(catalog.counts(),{fine:1})
  assert.throws(()=>createCatalog([desc('plain'),desc('plain')],calls),/重复/)
  assert.throws(()=>createCatalog([desc('plain',{depends:['second']}),desc('second',{depends:['plain']})],calls),/循环/)
  assert.throws(()=>createCatalog([desc('plain',{depends:['gone']})],calls),/未知依赖/)
  assert.throws(()=>createCatalog([desc('plain',{version:98})],calls),/不受支持/)
  assert.throws(()=>createCatalog([desc('plain',{module:'https://example.invalid/x.js'})],calls),/无效/)
  await assert.rejects(ensureTools(['https://example.invalid/x.js']),/未安装或未注册/)
})
test('V03 add a new graph tool, bind 3→6, copy/remap, re-open and invalidate on disconnection',async()=>{
  await ensureTools(['double','scalar'])
  const doc=empty(),source=node('scalar',0,0,{source:'3',symbol:'p',unit:'V'}),two=node('double',270,0)
  doc.nodes.push(source,two);doc.edges.push(edge(source.id+'.value',two.id+'.value','data'))
  validate(doc)
  const check=(s,id)=>{
    const record=find(snapshot(s),id)
    assert.equal(record.value,6);assert.equal(record.ports.outputs[0].type,'scalar');assert.equal(record.ports.outputs[0].unit,'V')
  }
  check(doc,two.id);check(validate(json(doc)),two.id)
  const clone=copySet(doc,[source.id,two.id]);paste(doc,clone,350,20);
  const added=doc.nodes.find(n=>n.type==='double'&&n.id!==two.id)
  assert.ok(added);assert.ok(doc.edges.some(e=>e.to===added.id+'.value'&&e.from!==source.id+'.value'))
  check(validate(doc),added.id)
  const gone=json(doc);gone.edges=gone.edges.filter(e=>e.to!==two.id+'.value')
  assert.equal(evaluateScene(gone).values[two.id],undefined)
  assert.ok(evaluateScene(gone).errors[two.id])
  assert.throws(()=>validate({...gone,nodes:gone.nodes.map(n=>n.id===two.id?{...n,value:999}:n)}),/未知字段/)
})
test('V04 originals 01A, 01B, 01C calculations survive graph load and reopen',async()=>{
  for(const name of ['01A','01B','01C']){
    const doc=await fixture(name),original=json(doc)
    await ensureTools(doc.nodes.map(n=>n.type))
    validate(doc)
    assert.deepEqual(doc,original)
    const result=evaluateScene(doc),replay=evaluateScene(validate(json(doc)))
    assert.deepEqual(result.values,replay.values)
    for(const n of doc.nodes.filter(n=>n.type==='rc')){
      const e=Math.exp(-n.time), f=Math.exp(-3*n.time),[a,b]=n.initial;
      const want=[(a*(e+f)+b*(e-f))/2,(a*(e-f)+b*(e+f))/2]
      const actual=result.values[n.id]
      for(let i=0;i<2;i++)close(actual[i],want[i])
    }
  }
})
test('V04/05 RC precision, dimensional metadata and no readout/port writes',async()=>{
  await ensureTools(['rc','vectorPlot','matrix'])
  const doc=empty(), t=Math.log(3)/2, rc=node('rc',0,0,{time:t}), plot=node('vectorPlot',820,0)
  const m=node('matrix',0,500,{rows:[[2,0],[0,3]]})
  doc.nodes.push(rc,plot,m);doc.edges.push(edge(rc.id+'.value',plot.id+'.vector','data'),edge(m.id+'.value',plot.id+'.matrix','data'))
  validate(doc)
  const records=snapshot(doc).nodes,rec=records.find(n=>n.id===rc.id),port=rec.ports.outputs[0]
  const [a,b]=rec.value;close(a,.3849001794597505);close(b,.19245008972987526)
  assert.equal(port.unit,'V');assert.equal(port.timeUnit,'ms');assert.equal(port.tau,t);assert.equal(port.timeConstantMs,1)
  assert.equal(port.readOnly,true);assert.deepEqual(port.order,['A','B']);assert.deepEqual(port.shape,[2,1]);
  close(find({nodes:records},plot.id).Av[0],2*a)
  close(find({nodes:records},plot.id).Av[1],3*b)
  const changed=json(doc)
  changed.nodes[0].speed=8;changed.nodes[2].rows[0][0]=7
  const after=evaluateScene(validate(changed))
  assert.deepEqual(after.values[rc.id],rec.value);close(after.values[plot.id][0],7*a)
  for(const key of ['value','ports','quantity','tau','timeUnit','unit','broken']){
    const attempt=json(doc);attempt.nodes[0][key]=key==='unit'?'mV':key==='broken'?['x']:[2,4]
    assert.throws(()=>validate(attempt),/未知字段/)
  }
  const zero=json(doc);zero.nodes[0].time=0
  assert.deepEqual(evaluateScene(validate(zero)).values[rc.id],[1,0])
})
test('V04 clock fences, two circuits, pause at frame, switch cleanup, stale callback',async()=>{
  await ensureTools(['rc']);const {clock:profile}=await toolFor('rc').loadUI()
  let ts=0,ids=0,rev=0,painted=0,saved=0,refreshed=0,busy=false,started=0
  const queued=new Map(),nodes=new Map(),request=fn=>{queued.set(++ids,fn);return ids},cancel=id=>queued.delete(id)
  const make=(id,speed)=>{const n={id,time:0,speed};nodes.set(id,n);return n}
  const clock=makeToolClock({lookup:id=>nodes.get(id),profile:()=>profile,busy:()=>busy,bump:()=>rev++,beforeStart:()=>started++,paint:()=>painted++,refresh:()=>refreshed++,save:()=>saved++,now:()=>ts,request,cancel})
  const step=stamp=>{ts=stamp;const queue=[...queued.values()];queued.clear();queue.forEach(f=>f(ts))}
  const a=make('a',1),b=make('b',2);clock.play(a);clock.play(b);assert.equal(queued.size,1);assert.equal(started,1)
  step(250);close(a.time,.1);close(b.time,.2);assert.equal(rev,2);assert.ok(refreshed)
  busy=true;step(750);busy=false;step(1000);close(a.time,.2);close(b.time,.4)
  clock.stop('a');step(1250);close(a.time,.2);close(b.time,.6)
  const stale=[...queued.values()][0];
  clock.stopAll(false);assert.equal(queued.size,0);assert.equal(clock.running.size,0);assert.equal(rev,4);
  const old=b.time;stale(1750);assert.equal(b.time,old);assert.equal(queued.size,0)
  b.time=5;clock.play(b);assert.equal(b.time,0);step(8000);
  assert.equal(b.time,5);assert.equal(clock.running.size,0);assert.equal(queued.size,0);assert.equal(rev,6)
  assert.ok(saved>=5&&painted>=5)
})
test('formula source guard blocks active primitives and lazy renderer has no RC dependency',async()=>{
  await ensureTools(['formula'])
  const {validate}=toolFor('formula')
  validate({latex:String.raw`\frac{x^2+1}{2}`})
  for(const latex of ['<img src=x>',String.raw`\href{x}{y}`,String.raw`\write18{x}`,String.raw`\renewcommand{\a}{b}`])
    assert.throws(()=>validate({latex}),/不能含/)
  const text=await readFile(new URL('../public/formula-render.js',import.meta.url),'utf8')
  assert.doesNotMatch(text,/^\s*import\b/m)
})
