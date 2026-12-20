// Offline course builder only. No arguments, browser input, user documents or network.
// Run from a checkout containing the approved PLCdev assets next to CogBoard.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync, mkdtempSync, mkdirSync, statSync} from 'node:fs'
import {join, resolve, basename} from 'node:path'
import {ltspiceCircuitTemplates} from '../../app/external-assets/ltspice-templates.mjs'
import {CIRCUIT_LIST} from '../../app/public/circuit-catalog-data.js'
import {settings,defaults} from '../../app/public/circuit-model.js'
import {parseLtspiceTransient} from '../../app/external-assets/ltspice-ascii.mjs'

const root=resolve(import.meta.dirname,'../..')
const exe='D:\\Apps\\Engineering\\LTspice\\LTspice.exe'
assert.equal(process.platform,'win32')
assert.equal(process.argv.length,2)
const out=join(root,'evidence-ltspice-20261219')
mkdirSync(out,{recursive:true})
const batch=mkdtempSync(join(out,'native-'))
const sha=x=>createHash('sha256').update(x).digest('hex')
const put=(name,x)=>writeFileSync(join(batch,name),x,{flag:'wx'})
const json=(name,x)=>put(name,JSON.stringify(x,null,2)+'\n')
const allowed={
 '03':['lab03.cir','8fa9f9da5c90bbbbe65d2fb1f340bb3cfdcde64b5a9019628274404c7cc863ff'],
 '04':['lab04.cir','f8640db64d6c597656c2c753caccfb6dc529d20b6fc5ce6a8e31d3b0d182b557'],
 '12':['lab12.cir','4a14ee437df23b5e7f241f2a2434b9a730f44862eafc08c8cadd85586ee62fd1'],
 '06-asc':['lab06.asc','b5047cd57cebb58273c0ce1812659b4eb9b54a48a6f348227cc6f8bc212eb8e2']
}
function localFile(id){
 const [file,hash]=allowed[id]
 const b=readFileSync(resolve(root,'../PLCdev/docs/circuit-lab-assets',id.slice(0,2),file))
 assert.equal(sha(b),hash,'Re-review changed asset '+file)
 const save={'03':'V(key) V(raw) V(sense) V(logic)','04':'V(pin) V(sd) V(ld)','12':'I(Vtest)','06-asc':'V(shortin) V(fast) V(longin) V(slow)'}[id]
 // Restrict output only. The source topology, analysis and measurements are unchanged.
 const text=b.toString('ascii').trimEnd()
 const body=id==='06-asc'?text+'\r\nTEXT 32 608 Left 2 !.save '+save:text.replace(/\.end$/i,'.save '+save+'\r\n.end')
 assert.ok(body.includes('.save '+save))
 return Buffer.from(body+'\r\n','ascii')
}
function invoke(args,{preserveProfile}){
 assert.equal(preserveProfile,true)
 const env={TEMP:batch,TMP:batch,TMPDIR:batch,LANG:'C'}
 for(const k of ['SystemRoot','WINDIR','APPDATA','LOCALAPPDATA','USERPROFILE','ProgramData'])
  if(process.env[k])env[k]=process.env[k]
 const x=spawnSync(exe,args,{env,cwd:batch,windowsHide:true,shell:false,timeout:18000,maxBuffer:65536})
 if(x.error)throw x.error
 assert.equal(x.status,0,'LTspice failed for '+args.at(-1))
}
const evidence=[]
function capture(id,source,meta){
 const asc=id==='06-asc'
 const filename=id+(asc?'.asc':'.cir')
 const started=new Date().toISOString()
 put(filename,source)
 if(asc)invoke(['-netlist',join(batch,filename)],{preserveProfile:true})
 const deck=asc?id+'.net':filename
 const deckBytes=readFileSync(join(batch,deck))
 invoke(['-b','-ascii',join(batch,deck)],{preserveProfile:true})
 const bytes=statSync(join(batch,id+'.raw')).size
 assert.ok(bytes>0&&bytes<=8*1024*1024)
 const raw=readFileSync(join(batch,id+'.raw'))
 const record={id,started,filename,originalSha256:allowed[id]?.[1],sourceHash:sha(source),netlistHash:sha(deckBytes),rawHash:sha(raw),bytes,...meta}
 if(meta.channelMap){
  const points=parseLtspiceTransient(raw,{channelMap:meta.channelMap,maxDuration:meta.duration,maxPoints:120000})
  assert.ok(points[0].t<=meta.duration*0.001&&points.at(-1).t>=meta.duration*.999999)
  record.uniqueTimes=points.length
 }
 evidence.push(record)
 console.log(id,bytes,record.uniqueTimes??meta.analysis)
}
const tplList=new Map(ltspiceCircuitTemplates.map(x=>[x.id,x]))
assert.equal(tplList.size,12)
console.log('Output',basename(batch))
const paramsAudit={}
for(const c of CIRCUIT_LIST){
 if(!c.ltspice){
  capture(c.id,localFile(c.id),{title:c.title,analysis:c.id==='12'?'ac':'tran',source:'PLCdev course asset'})
  continue
 }
 const tpl=tplList.get(c.ltspice)
 assert.equal(tpl.circuitId,c.id)
 const p=defaults(c.id),base=tpl.build(p).netlist
 const same=[]
 for(const {key,values} of settings[c.id]){
  for(const [value] of values){
   if(value===p[key])continue
   if(tpl.build(defaults(c.id,{...p,[key]:value})).netlist===base)same.push({key,value,default:p[key]})
  }
 }
 paramsAudit[c.id]={sameNetlistAsDefault:same}
 for(const alt of (c.id==='plc-do'?[false,true]:[false])){
  const params=alt?{...p,flyback:0}:p
  const {netlist,duration}=tpl.build(params)
  assert.ok(!/^\s*\.(?:inc|lib|load|shell|exec|write|savebias|wave)/im.test(netlist))
  capture(alt?'plc-do-off':c.id,Buffer.from(netlist,'ascii'),{title:c.title,source:tpl.id,analysis:'tran',params,duration,channelMap:tpl.channelMap,channels:tpl.channels})
 }
}
capture('06-asc',localFile('06-asc'),{title:'06 RC 短脉冲与长脉冲',analysis:'tran',source:'PLCdev schematic'})
json('records.json',evidence)
json('parameters.json',paramsAudit)
console.log('PASS',evidence.length,'LTspice batch results')
