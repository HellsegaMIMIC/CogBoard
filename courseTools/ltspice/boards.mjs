// Export LTspice batch results as native CogBoard documents. No circuit simulation here.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {parseLtspiceTransient} from '../../app/external-assets/ltspice-ascii.mjs'
import {empty,node,edge,validate} from '../../app/public/core.js'
import {ensureTools} from '../../app/public/tool-catalog.js'
const root=resolve(import.meta.dirname,'../..')
const {chromium}=createRequire(join(root,'app/package.json'))('playwright')
const batch=process.argv[2]
assert.match(batch??'',/^native-[a-zA-Z0-9]{6}$/)
const dir=join(root,'evidence-ltspice-20261219',batch)
const boards=join(dir,'boards')
mkdirSync(boards,{recursive:true})
const read=f=>readFileSync(join(dir,f),'utf8')
const sha=x=>createHash('sha256').update(x).digest('hex')
const records=JSON.parse(read('records.json'))
const settings={
 '01':['上拉按键 RC','10 kΩ · 100 nF · 释放按键','sense','上拉节点'],
 '02':['下拉按键 RC','10 kΩ · 100 nF · 释放按键','sense','下拉节点'],
 '03':['按键抖动与滤波','4 ms 回弹 · 10 kΩ · 100 nF','sense','滤波后'],
 '04':['推挽输出与 LED','3.3 V · 两支路各 510 Ω · LED 等效模型','sd','灌电支路压降'],
 '05':['开漏总线','上拉 10 kΩ · 100 pF · 两路依次释放','bus','总线'],
 '06':['RC 低通滤波','200 Hz 方波 · 10 kΩ · 100 nF','out','输出'],
 '06-asc':['RC 脉冲响应','同一张 LTspice 原理图 · 10 kΩ · 100 nF','fast','短脉冲响应'],
 '07':['三极管开关','驱动上限 3.3 V · RB 47 kΩ · RC 1 kΩ · β 100','c','集电极'],
 '08':['MOS 栅极充放电','驱动 3.3 V · 1 kΩ · 1 nF','g','栅极'],
 '09':['光耦传输','1 kΩ · 4.7 kΩ · CTR 50% · 延时 10 μs','out','输出侧'],
 '10':['迟滞比较器','门限 1.2 / 2.1 V · 噪声峰值设置 0.18 V','hyst','迟滞输出'],
 '11':['二阶 RLC 阻尼','L 10 mH · C 100 nF · 阻尼比 0.08','c','电容电压'],
 '12':['石英晶体扫频','交流激励 1 V · 7.99–8.01 MHz · 频率步长 5 Hz','itest','电流幅值'],
 'plc-do':['PLC 输出续流保护','24 V · 600 Ω · 500 mH · 2 ms 关断','vd','漏极电压'],
 'plc-do-off':['PLC 输出续流保护','断开续流 · 600 Ω · 500 mH','vd','漏极电压'],
 'plc-di':['PLC 光耦输入','输入峰值 24 V · 4.8 kΩ · CTR 50%','vmcu','MCU 电平'],
 'plc-surge':['24 V 入口浪涌钳位','输入峰值 45 V · 源阻 5 Ω · TVS 已接入','vbus','后端母线']
}
const courses={
 '03':[.010,{'v(sense)':'sense','v(raw)':'raw','v(logic)':'logic','v(key)':'key'},['滤波后','触点','比较器','开关控制'],['close1','open1']],
 '04':[.005,{'v(sd)':'sd','v(ld)':'ld','v(pin)':'pin'},['灌电支路压降','拉电支路压降','引脚'],['sink_drop','source_drop']],
 '06-asc':[.008,{'v(fast)':'fast','v(slow)':'slow','v(shortin)':'shortin','v(longin)':'longin'},['短脉冲响应','长脉冲响应','短脉冲输入','长脉冲输入'],['shortpeak','longpeak','delay50']]
}
function readSweep(s){
 // Only the reviewed quartz fixture. Never reinterpret frequency as time.
 const [header,body]=s.replaceAll('\r','').split(/^Values:\s*$/m)
 assert.match(header,/^Plotname: AC Analysis$/m)
 assert.match(header,/^Flags: complex forward linear$/m)
 assert.match(header,/^No\. Variables:\s+2$/m)
 assert.match(header,/^No\. Points:\s+4001$/m)
 assert.match(header,/^\s*0\s+frequency\s+frequency\s+1\s+I\(Vtest\)\s+device_current\s*$/m)
 const rows=body.trim().split(/\s+/)
 assert.equal(rows.length,4001*3)
 return Array.from({length:4001},(_,i)=>{
  const [index,x,y]=rows.slice(i*3,i*3+3)
  assert.equal(index,String(i))
  const f=x.split(',').map(Number),z=y.split(',').map(Number)
  assert.deepEqual(f,[7990000+i*5,0])
  assert.ok(z.length===2&&z.every(Number.isFinite))
  return {t:f[0],values:{itest:Math.hypot(...z)*1000},complexA:z}
 })
}
function measure(log,k){
 const line=log.split(/\r?\n/).find(x=>x.startsWith(k+':')||x.startsWith(k+'='))
 const value=Number(line?.match(/=([+-]?[\d.]+(?:e[+-]?\d+)?)(?:\s|$)/i)?.[1])
 assert.ok(Number.isFinite(value),k)
 return value
}
function getRun(r){
 const {id}=r
 assert.ok(Object.hasOwn(settings,id))
 const info=settings[id],ac=r.analysis==='ac'
 const raw=readFileSync(join(dir,id+'.raw'))
 assert.equal(sha(raw),r.rawHash)
 assert.equal(sha(readFileSync(join(dir,id+(id==='06-asc'?'.asc':'.cir')))),r.sourceHash)
 const log=read(id+'.log')
 const engine=log.match(/^(LTspice [\d.]+) for Windows/m)?.[1]
 assert.ok(engine&&log.includes('Total elapsed time:'))
 const [duration,map,labels,keys]=courses[id]??[r.duration,r.channelMap,[],[]]
 const channels=ac?[{id:'itest',label:'|I(Vtest)|',unit:'mA'}]:r.channels??Object.values(map).map((id,j)=>({id,label:labels[j],unit:'V'}))
 const rows=ac?readSweep(raw.toString('ascii')):parseLtspiceTransient(raw,{maxDuration:duration,channelMap:map,maxPoints:120000})
 if(!ac)assert.ok(rows[0].t<=duration*.001&&Math.abs(rows.at(-1).t-duration)<duration*1e-6)
 const metrics=Object.fromEntries(keys.map(k=>[k,measure(log,k)]))
 const lines=channels.map(c=>{
  const all=rows.map(row=>[row.t,row.values[c.id]])
  assert.ok(all.every(p=>p.every(Number.isFinite)))
  const max=all.reduce((a,b)=>a[1]>=b[1]?a:b),min=all.reduce((a,b)=>a[1]<=b[1]?a:b)
  return {...c,all,min,max}
 })
 const primary=lines.find(l=>l.id===info[2])
 assert.ok(primary)
 primary.label=info[3]
 return {r,engine,info,ac,lines,primary,metrics,count:rows.length}
}
const runs=Object.fromEntries(records.map(r=>[r.id,getRun(r)]))
assert.deepEqual(Object.keys(runs).sort(),Object.keys(settings).sort())
console.log('LTspice',runs['06-asc'].metrics,runs['12'].primary.max,runs['plc-do'].primary.max,runs['plc-do-off'].primary.max)

// Keep extrema within each display bucket. The existing scope draws at most 480
// points without further thinning. Measurements are always taken before this step.
function forDisplay(all){
 if(all.length<=480)return all
 const points=[all[0]]
 for(let i=0;i<239;i++){
  const start=1+Math.floor(i*(all.length-2)/239),end=1+Math.floor((i+1)*(all.length-2)/239)
  let lo=start,hi=start
  for(let j=start+1;j<end;j++){
   if(all[j][1]<all[lo][1])lo=j
   if(all[j][1]>=all[hi][1])hi=j
  }
  points.push(all[Math.min(lo,hi)])
  if(lo!==hi)points.push(all[Math.max(lo,hi)])
 }
 return [...points,all.at(-1)]
}
const second={'01':'ref','02':'ref','03':'raw','04':'ld','05':'gb','06':'in','06-asc':'slow','07':'in','08':'d','09':'inputa','10':'noisy','plc-di':'vin','plc-surge':'vsrc'}
const lessonIds=['plc-do','06-asc','01','02','03','04','05','06','07','08','09','10','11','12','plc-di','plc-surge']
const peak=x=>x.primary.max[1].toFixed(2)
function notes(x){
 const {r,metrics:m,primary:p}=x
 switch(r.id){
 case 'plc-do':return 'A　接入续流　'+peak(x)+' V　　　 B　断开续流　'+peak(runs['plc-do-off'])+' V　　·　漏极峰值'
 case '06-asc':return '短脉冲峰值 '+m.shortpeak.toFixed(3)+' V　　长脉冲峰值 '+m.longpeak.toFixed(3)+' V　　半幅延时 '+(1000*m.delay50).toFixed(3)+' ms'
 case '03':return '滤波后　　1.24 ms 时 '+m.close1.toFixed(3)+' V　　 1.60 ms 时 '+m.open1.toFixed(3)+' V'
 case '04':return '灌电支路压降（2 ms）'+m.sink_drop.toFixed(3)+' V　　拉电支路压降（0.5 ms）'+m.source_drop.toFixed(3)+' V'
 case '12':return '采样峰值　'+p.max[0].toLocaleString('en-US')+' Hz　·　'+p.max[1].toFixed(3)+' mA　　仅描述受迫响应，未模拟起振或 PLL 锁定。'
 default:return p.label+'　　最小值 '+p.min[1].toFixed(3)+' V　　最大值 '+p.max[1].toFixed(3)+' V'
 }
}
function labels(x){
 const other=x.r.id==='plc-do'?runs['plc-do-off']:x
 const secondLine=other!==x?other.primary:x.lines.find(l=>l.id===second[x.r.id])
 const lead=x.r.id==='plc-do'?'接入续流':x.r.id==='06-asc'?'0.2 ms 脉冲':x.primary.label
 const tail=other!==x?'断开续流':x.r.id==='06-asc'?'2 ms 脉冲':secondLine?.label
 return [[x,x.primary,lead],...(secondLine?[[other,secondLine,tail]]:[])]
}
function trace([x,line,title]){
 const {r}=x
 const points=forDisplay(line.all)
 assert.ok(points.includes(line.max)||points.some(p=>p[1]===line.max[1]))
 assert.ok(points.length<=480)
 return {sourceId:'ltspice-'+r.id,title,engine:x.engine,origin:'LTspice 瞬态仿真 · '+r.started+' · '+r.filename+' · 版本 '+r.sourceHash.slice(0,12),
  state:'frozen',jobId:'raw-'+r.rawHash,lines:[{id:line.id,label:line.label,unit:line.unit,points}]}
}
function makeDocument(title){
 const doc=empty('LTspice · '+title)
 doc.viewport={x:28,y:45,zoom:.902}
 return doc
}
function add(doc,type,x,y,w,h,name,extra={}){
 const n=node(type,x,y,{w,h,name,...extra})
 doc.nodes.push(n)
 return n
}
function note(doc,y,text,color='#203956',w=950){
 return add(doc,'text',0,y,w,43,text.slice(0,34),{text,color})
}
function save(doc,id){
 validate(doc)
 writeFileSync(join(boards,id+'.json'),JSON.stringify(doc)+'\n')
}
async function sweepImage(x){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'})
 try{
  const page=await browser.newPage({viewport:{width:922,height:395},deviceScaleFactor:2})
  const X=f=>72+(f-7990000)*.04,Y=v=>326-v*9.6
  const dots=x.primary.all.map(([f,v])=>X(f).toFixed(2)+','+Y(v).toFixed(3)).join(' ')
  const tags=[0,5,10,15,20,25,30].map(v=>'<path d="M72 '+Y(v)+'H872" stroke="#d9e4ed"/><text text-anchor="end" x="58" y="'+(Y(v)+5)+'">'+v+'</text>').join('')+
   [7990000,7995000,8000000,8005000,8010000].map(f=>'<text text-anchor="middle" x="'+X(f)+'" y="356">'+(f/1e6).toFixed(3)+'</text>').join('')
  const [f,v]=x.primary.max
  await page.setContent('<meta charset="utf-8"><body style="margin:0"><svg width="922" height="395" font-family="Segoe UI,Microsoft YaHei" font-size="15" fill="#335371"><text x="18" y="21">|I(Vtest)| · mA</text>'+tags+'<polyline points="'+dots+'" fill="none" stroke="#11736a" stroke-width="2.4"/><circle cx="'+X(f)+'" cy="'+Y(v)+'" r="5" fill="#b85310"/><text x="494" y="74">'+(f/1e6).toFixed(6)+' MHz</text><text x="472" y="386" text-anchor="middle">频率 / MHz</text></svg>')
  return 'data:image/png;base64,'+(await page.screenshot()).toString('base64')
 }finally{await browser.close()}
}
await ensureTools(['externalPlot','externalSource'])
const summary=[]
for(const id of lessonIds){
 const x=runs[id],{r,info,engine,ac}=x,hasLog=!!courses[id]
 const doc=makeDocument(info[0])
 const title=(id.startsWith('plc-')?'':id.slice(0,2)+'　·　')+info[0]
 note(doc,0,title+'　　/　　'+info[1],'#16385b')
 if(ac)add(doc,'image',0,56,922,395,'LTspice 晶体扫频 · 4001 点',{src:await sweepImage(x)})
 else add(doc,'externalPlot',0,56,880,568,info[0]+' · LTspice',{frozen:labels(x).map(trace)})
 note(doc,ac?476:635,notes(x),'#006752')
 const calc=hasLog?'日志 .meas':'RAW 样本统计'
 const stamp=new Date(r.started).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'})
 const count=id==='plc-do'?x.count+' / '+runs['plc-do-off'].count:x.count
 note(doc,ac?521:680,engine+'　·　'+stamp+'　·　'+calc+'　·　'+count+' 点'+(ac?'':'，曲线已精简'),'#526782')
 save(doc,id)
 summary.push({id,title,params:info[1],metric:notes(x),calc,count,engine,stamp,ac,
  signals:labels(x).map(([o,line,name])=>({id:o.r.id,name,unit:line.unit,channel:line.id,hash:o.r.rawHash,points:ac?line.all:forDisplay(line.all)}))})
}
const live=makeDocument('RC 低通 · 本机运行')
live.viewport={x:26,y:40,zoom:.765}
note(live,0,'RC 低通　/　10 kΩ · 100 nF · 200 Hz　　分别启动 A、B，观察两种脉宽下的输出。')
const plot=add(live,'externalPlot',412,71,724,506,'RC 滤波 · 同一电路的两次仿真')
for(const [i,wave] of ['pulse','square'].entries()){
 const src=add(live,'externalSource',0,65+i*353,372,335,i?'B · 方波 50%':'A · 窄脉冲 15%',{sourceId:'ltspice-06',params:{wave,r:10000,c:1e-7,f:200}})
 live.edges.push(edge(src.id+'.series',plot.id+'.series'+(i?'B':'A'),'data'))
}
add(live,'text',412,620,720,115,'使用说明',{text:'A 实线 · 窄脉冲　　 B 虚线 · 方波\n需要本机启用 LTspice。仿真完成后可点击「冻结副本」保存两次结果。',color:'#245779'})
save(live,'06-live')
writeFileSync(join(dir,'results.json'),JSON.stringify(summary)+'\n')
console.log('PASS',lessonIds.length,'snapshot boards + live 06')
const page=readFileSync(join(import.meta.dirname,'results.html'),'utf8')
writeFileSync(join(dir,'index.html'),page.replace('__DATA__',()=>JSON.stringify(summary).replaceAll('<','\\u003c')))
