// Run at the root of the extracted handoff. No browser, network or saved documents.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const root=new URL('../app/public/',import.meta.url)
const {node,edge,empty,validate,snapshot,byId}=await import(new URL('core.js',root))
const {ensureTools}=await import(new URL('tool-catalog.js',root))
const {rcState}=await import(new URL('rc-tool.js',root))
await ensureTools(['rc','matrix','vectorPlot','formula'])
const course=k=>JSON.parse(readFileSync(new URL('courses/'+k+'.json',root),'utf8'))
const near=(a,b,tol=1e-9)=>{
  assert.equal(a.length,b.length)
  a.forEach((v,i)=>assert.ok(Number.isFinite(v)&&Math.abs(v-b[i])<=tol,JSON.stringify({a,b,tol})))
}
const reference=([a,b],t)=>{
  const c=(a+b)/2*Math.exp(-t),d=(a-b)/2*Math.exp(-3*t)
  return [c+d,c-d]
}
const deriv=([a,b])=>[b-2*a,a-2*b]
const h=1e-5
const cases=[[1,0],[1,1],[1,-1],[0,0],[-.72,.35],[.3,-.6]]
const times=[0,.12,Math.log(3)/2,1.7,5]
for(const v of cases)for(const t of times){
  const u=rcState(v,t)
  near(u,reference(v,t))
  if(t>0&&t<5){
    const l=rcState(v,t-h),r=rcState(v,t+h)
    near(r.map((x,i)=>(x-l[i])/(2*h)),deriv(u),1e-7)
  }
}
console.log('PASS 30 RC states and 18 central differences')
const alt=[[-1.5,.5],[.5,-1.5]]
if(process.argv.includes('--baseline')){
  const a=course('01A'),b=course('01B')
  validate(a);validate(b)
  assert.equal(byId(snapshot(a),'experiment').ports,undefined)
  const law=byId(b,'law').latex
  near(byId(snapshot(b),'plot').Av,[-2,1])
  byId(b,'M').rows=alt
  near(byId(snapshot(b),'plot').Av,[-1.5,.5])
  assert.equal(byId(snapshot(b),'law').latex,law)
  console.log('BASELINE reproduced: RC has no ports, formula unchanged after matrix edit')
}else{
  const s=empty(),r=node('rc',0,0),m=node('matrix',800,0,{rows:[[-2,1],[1,-2]]}),p=node('vectorPlot',800,400)
  s.nodes.push(r,m,p)
  const out=byId(snapshot(s),r.id).ports?.outputs.find(x=>x.id==='value')
  assert.ok(out,'Missing RC .value port')
  assert.equal(out.type,'vector'); assert.equal(out.orientation,'column');assert.deepEqual(out.shape,[2,1])
  s.edges.push(edge(r.id+'.value',p.id+'.vector','data'),edge(m.id+'.value',p.id+'.matrix','data'))
  for(const v of cases)for(const t of times){
    r.initial=v;r.time=t;s.revision++
    const copy=JSON.parse(JSON.stringify(s))
    validate(copy)
    const snap=snapshot(copy),view=byId(snap,p.id),expected=reference(v,t)
    near(byId(snap,r.id).value,expected);near(view.inputVector,expected);near(view.Av,deriv(expected))
  }
  r.initial=[1,0];r.time=0;m.rows=alt;s.revision++
  near(byId(snapshot(s),p.id).Av,[-1.5,.5])
  near(byId(snapshot(s),r.id).value,[1,0])
  assert.ok(course('index').some(x=>x.key==='01C'))
  const c=course('01C');validate(c)
  assert.ok(c.nodes.some(n=>n.type==='vectorPlot'&&['vector','matrix'].every((key,i)=>
    c.edges.some(e=>e.kind==='data'&&e.to===n.id+'.'+key&&byId(c,e.from.split('.')[0]).type===['rc','matrix'][i]))))
  console.log('PASS typed state, predictions, independent hypothesis and 01C graph. UI and live MCP still required.')
}
