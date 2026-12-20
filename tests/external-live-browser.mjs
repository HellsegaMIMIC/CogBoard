// Independent real-page acceptance. No request mocking, remote traffic,
// fixture injection or app debug mutations. Captures frames from the real app.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {platform,arch} from 'node:os';
const root=resolve(process.env.MB_EXTERNAL_QA_ROOT||join(import.meta.dirname,'..'));
const app=join(root,'app');
const out=resolve(process.argv[2]||join(root,'evidence-external'));
const first=process.env.MB_EXTERNAL_QA_PRIMARY||'thermal-live';
const second=process.env.MB_EXTERNAL_QA_SECOND||(process.env.MB_EXTERNAL_LTSPICE_ENABLE==='1'?'ltspice-06':'thermal-live');
const {chromium}=createRequire(join(app,'package.json'))('playwright');
const exerciseMcp=process.env.MB_EXTERNAL_QA_MCP==='1';
const profile='mb-external-preview-'+randomUUID().slice(0,12);
const metadata={when:new Date().toISOString(),node:process.version,platform:platform(),arch:arch(),
  source1:first,source2:second,view:[1600,1000],checks:[],images:[],API:[],outbound:[],pageErrors:[],stderr:[]};
await mkdir(out,{recursive:true});
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,
  env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:exerciseMcp?'0':'1',MATHBOARD_PROFILE:profile},
  stdio:['ignore','pipe','pipe']});
proc.stderr.on('data',x=>metadata.stderr.push(x.toString('utf8')));
let browser,page;
const snap=()=>page.evaluate(()=>window.mathboard.read());
const paths={source:'.node[data-type="externalSource"]',plot:'.node[data-type="externalPlot"]'};
const by=id=>page.locator('.node[data-id="'+id+'"]');
const sourceActions={start:'[data-external-action="start"]',stop:'[data-external-action="stop"]',
   freeze:'[data-external-action="freeze"]'};
const chart='[data-external-chart]';
const status='[data-external-status]';
const sample='[data-external-samples]';
const track=k=>'[data-external-series="'+k+'"]';
const terminal=['completed','cancelled','stopped','error','failed','done','idle','disconnected'];
const done=(label,details=true)=>{
 metadata.checks.push({label,details});console.log('PASS',label,JSON.stringify(details));
};
async function shot(name){
 const file=name+'.png';
 const data=await page.screenshot({path:join(out,file),animations:'disabled'});
 metadata.images.push({file,width:1600,height:1000,sha256:createHash('sha256').update(data).digest('hex')});
}
const save=(file,data)=>writeFile(join(out,file),JSON.stringify(data,null,2)+'\n');
async function signalExperiments(){
 await page.locator('#experimentsBtn').click()
 await page.locator('[data-exp-tab="信号与外部仿真"]').click()
 await page.locator('#expSignalSource').waitFor()
}
async function addSourceOnly(source){
 const before=await snap(),old=new Set(before.nodes.map(n=>n.id))
 await page.locator('#moreTools').click()
 await page.locator('#toolLibrary [data-pack-open=external]').click()
 assert.equal(await page.locator('#toolLibrary [data-external-case],#toolLibrary [data-exp-source-pair]').count(),0)
 await page.locator('#toolLibrary [data-create-id=externalSource]').click()
 const xy=await page.locator('#board').evaluate(e=>{
  const b=e.getBoundingClientRect();
  for(let y=83;y<b.height-45;y+=40)for(let x=125;x<b.width-35;x+=39){
   const h=document.elementFromPoint(b.x+x,b.y+y);
   if(e.contains(h)&&!h.closest('.node,button,.edge,#starter'))return [b.x+x,b.y+y]
  }
 })
 assert.ok(xy,'Unable to find free canvas for atomic creation')
 await page.mouse.click(...xy)
 await page.waitForFunction(count=>window.mathboard.read().nodes.length===count,before.nodes.length+1)
 const n=(await snap()).nodes.find(n=>!old.has(n.id));assert.equal(n.type,'externalSource')
 const field=by(n.id).locator('[data-external-source]')
 await field.locator('option[value="'+source+'"]').waitFor({state:'attached'})
 await field.selectOption(source)
 await page.waitForFunction(({id,source})=>window.mathboard.read().nodes.find(n=>n.id===id)?.sourceId===source,{id:n.id,source})
 const after=await snap();assert.equal(after.nodes.length-before.nodes.length,1);assert.deepEqual(after.edges,before.edges)
 done('工具库只插入 1 张本机信号源，0 条自动数据线',{source:n.id})
 return n.id
}
const selectedId=async(q)=>q.evaluate(e=>e.dataset.id);
async function readLive(srcId,plotId,k='a'){
 return page.evaluate(({srcId,plotId,k,sel})=>{
  const root=id=>document.querySelector('.node[data-id="'+id+'"]');
  const source=root(srcId);
  const state=source?.querySelector(sel.status);
  const count=source?.querySelector(sel.sample);
  const series=root(plotId)?.querySelector('[data-external-series="'+k+'"]');
  return {src:srcId,plot:plotId,state:(state?.dataset.state||source?.dataset.state||'').toLowerCase(),
   sourceJob:state?.dataset.jobId||source?.dataset.jobId||'',chartJob:series?.dataset.jobId||'',
   sourceCount:Number(count?.dataset.count??-1),chartCount:Number(series?.dataset.count??-1),
   headline:(state?.innerText||'').trim(),sourceText:source?.innerText?.slice(0,1000)||''};
 },{srcId,plotId,k,sel:{status,sample}});
}
async function awaitMatch(srcId,plotId,k,last=0,{running=true,job=''}={}){
 await page.waitForFunction(({srcId,plotId,k,last,running,job,status})=>{
  const find=(id,selector)=>document.querySelector('.node[data-id="'+id+'"]')?.querySelector(selector);
  const state=find(srcId,status),track=find(plotId,'[data-external-series="'+k+'"]');
  const count=Number(track?.dataset.count??-1),ref=state?.dataset.jobId;
  return count>last && !!ref && ref===track?.dataset.jobId && (!job||job===ref)
    && (!running||['running','streaming','live','pending'].includes(state.dataset.state));
 },{srcId,plotId,k,last,running,job,status},{timeout:14000});
 return readLive(srcId,plotId,k);
}
async function start(srcId,sourceId){
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/external/start'&&r.request().method()==='POST',{timeout:11000});
 await by(srcId).locator(sourceActions.start).click();
 const res=await response;
 assert.equal(res.status(),200,'Provider not available: '+await res.text());
 const body=await res.json();
 assert.equal(body.sourceId,sourceId);assert.equal(body.status,'running');assert.ok(body.jobId);
 return body;
}
async function stop(srcId,jobId){
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/external/stop'&&r.request().method()==='POST',{timeout:9000});
 await by(srcId).locator(sourceActions.stop).click();
 const res=await response;
 assert.equal(res.status(),200);
 const b=await res.json();
 assert.equal(b.jobId,jobId);assert.equal(b.status,'cancelled');
 return b;
}
async function focus(id){
 const node=by(id),header=node.locator('.node-title');
 await header.click();
 const right=page.locator('#right');
 if(!await right.isVisible())await page.locator('#rightToggle').click();
}
async function bind(id,slot,newSource){
 await focus(id);
 const field=page.locator('#inspector [data-bind-port="'+slot+'"], #input-'+slot).first();
 if(await field.count()&&await field.evaluate(e=>e.tagName==='SELECT')){
  await field.selectOption(newSource?newSource+'.series':'');
 }else if(newSource){
  await by(newSource).locator('[data-compute-output="series"],[data-external-output="series"]').first().click();
  await by(id).locator('[data-compute-input="'+slot+'"],[data-external-input="'+slot+'"]').first().click();
 }else{
  const btn=page.locator('#inspector [data-unbind-port="'+slot+'"],#inspector [data-port-unbind="'+slot+'"]').first();
  await btn.click();
 }
 await page.waitForFunction(({id,slot,newSource})=>{
   const ent=window.mathboard.read().edges.find(e=>e.to===id+'.'+slot);
   return newSource?ent?.from===newSource+'.series':!ent;
 },{id,slot,newSource});
}
async function verifySignedSource({source,plot,docId}){
 const client=spawn(process.execPath,['mcp.mjs'],{cwd:app,env:{...process.env,MATHBOARD_PROFILE:profile},stdio:['pipe','pipe','pipe']});
 const lines=createInterface({input:client.stdout})[Symbol.asyncIterator]();
 let serial=0;
 async function rpc(method,params={}){
  const id=++serial;let timer;
  client.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  const row=await Promise.race([lines.next(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('stdio response missing: '+method)),14000)})]).finally(()=>clearTimeout(timer));
  assert.ok(!row.done,'signed stdio session exited');
  const ack=JSON.parse(row.value);assert.equal(ack.id,id);
  assert.ok(!ack.error,JSON.stringify(ack.error));return ack.result;
 }
 async function call(name,args={}){return JSON.parse((await rpc('tools/call',{name,arguments:args})).content[0].text);}
 const args={docId,objectId:source};
 try {
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'Independent local browser QA',version:'1'}});
  assert.equal((await rpc('tools/list')).tools.find(t=>t.name==='external_start').inputSchema.additionalProperties,false);
  await page.locator('#fit').click();
  await by(source).locator('.node-title').click();
  await page.locator('#aiToggle').click();
  if(await page.locator('#aiConnect').isVisible())await page.locator('#aiConnect').click();
  await page.locator('#aiStatus[data-status="connected"]').waitFor();
  const idle=await call('external_status',args);
  assert.ok(idle.ok);assert.ok(!idle.jobId);
  const unauth=await call('external_start',args);assert.equal(unauth.ok,false);
  assert.match(unauth.error,/授权|范围/);
  await page.locator('#aiGrantSelection').click();
  const granted=await call('get_state',{ids:[source]});assert.equal(granted.editScope.mode,'selection');
  assert.ok(granted.editScope.ids.includes(source));
  const before=metadata.API.filter(x=>x.path==='/api/external/start').length;
  const decline = page.waitForEvent('dialog',{timeout:7000});
  const refuse = call('external_start',args);
  const firstDialog = await decline;
  assert.match(firstDialog.message(),/启动已配置的外部来源/);
  await firstDialog.dismiss();assert.equal((await refuse).ok,false);
  assert.equal(metadata.API.filter(x=>x.path==='/api/external/start').length,before);
  const approval = page.waitForEvent('dialog',{timeout:7000});
  const ask=call('external_start',args);
  const confirm = await approval;
  assert.match(confirm.message(),/启动已配置的外部来源/);await confirm.accept();
  const started=await ask;assert.ok(started.ok,JSON.stringify(started));
  const live=await awaitMatch(source,plot,'a',1);
  const liveResult=await call('external_status',args);
  assert.ok(liveResult.ok,JSON.stringify(liveResult));assert.equal(liveResult.jobId,live.chartJob);
  assert.ok((liveResult.sampleCount??liveResult.count)>=live.chartCount);
  const stopConfirm=page.waitForEvent('dialog',{timeout:7000});
  const stopping=call('external_stop',args);
  const prompt=await stopConfirm;assert.match(prompt.message(),/停止这个外部会话/);await prompt.accept();
  const stopped=await stopping;assert.ok(stopped.ok,JSON.stringify(stopped));
  done('正式 stdio：无授权不可开工，拒绝弹窗不执行；同意后与画布同一作业，原路停止',{mode:granted.editScope.mode,initial:idle,live:liveResult,stopped});
  await shot('04-authorized-stdio');
 } finally{
  client.stdin.end();if(client.exitCode===null&&!client.signalCode){const e=once(client,'exit');client.kill('SIGTERM');await e.catch(()=>{});}
 }
}

try {
 const address=await new Promise((ok,no)=>{
  const timeout=setTimeout(()=>no(Error('App did not listen within 18s')),18000);
  let text='';
  proc.stdout.setEncoding('utf8').on('data',s=>{
   text+=s;const m=text.match(/http:\/\/127\.0\.0\.1:\d+\//);
   if(m){clearTimeout(timeout);ok(m[0]);}
  });
  proc.once('error',no);proc.once('exit',c=>{clearTimeout(timeout);no(Error('Server stopped with '+c));});
 });
 const allowed=new URL(address).origin;
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:process.platform==='win32'?{channel:'msedge'}:{}),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 metadata.chromium=browser.version();
 const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:1000},deviceScaleFactor:1,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin===allowed||['data:','blob:'].includes(u.protocol))return r.continue();
  metadata.outbound.push(u.origin);return r.abort();
 });
 page=await ctx.newPage();page.setDefaultTimeout(16000);
 page.on('pageerror',e=>metadata.pageErrors.push(e.message));
 page.on('response',async r=>{
  const path=new URL(r.url()).pathname;
  if(!path.startsWith('/api/external/'))return;
  const hit={path,response:r.status(),ms:Date.now()};
  metadata.API.push(hit);
  try{
   const data=await r.json();
   for(const k of ['status','sourceId','jobId','count','next','error'])if(Object.hasOwn(data,k))hit[k]=data[k];
   if(data.samples?.length){
    hit.samples={length:data.samples.length,first:data.samples[0],last:data.samples.at(-1)};
    if(data.sourceId==='rc-live'){
     hit.minRCerror=Math.min(...data.samples.map(q=>Math.abs(q.values.out-(1-Math.exp(-q.t/.001)))));
     hit.maxRCerror=Math.max(...data.samples.map(q=>Math.abs(q.values.out-(1-Math.exp(-q.t/.001)))));
    }
   }
   if(data.sources)hit.providers=data.sources.map(x=>({id:x.id,title:x.title,kind:x.kind,available:x.available}));
  }catch(e){hit.responseReadError=e.message;}
 });
 await page.goto(address,{waitUntil:'domcontentloaded',timeout:20000});
 await page.waitForFunction(()=>!!window.mathboard?.read()?.docId);
 const original=await snap();
 assert.equal(original.nodes.length,0);
 assert.equal(metadata.API.filter(x=>x.path==='/api/external/start').length,0);
 const retiredCheck=await page.evaluate(async()=>{
  const src=await fetch('/api/external/sources',{headers:{'X-MathBoard-Client':'1'}}).then(r=>r.json());
  const ids=(src.sources||[]).map(s=>s.id);
  const statuses={};
  for(const id of ['rc-live','rlc-live']){
   statuses[id]=await fetch('/api/external/start',{method:'POST',headers:{'X-MathBoard-Client':'1','Content-Type':'application/json'},body:JSON.stringify({sourceId:id})}).then(r=>r.status);
  }
  return {hasRetired:ids.some(id=>id==='rc-live'||id==='rlc-live'),statuses};
 });
 assert.equal(retiredCheck.hasRetired,false,'retired RK4 sources must not be listed');
 assert.equal(retiredCheck.statuses['rc-live'],404);
 assert.equal(retiredCheck.statuses['rlc-live'],404);
 done('已退役的 rc-live / rlc-live 不在来源清单且启动返回 404',retiredCheck);
 await signalExperiments();
 await shot('00-signal-experiment-catalog');
 const namedExperiment=page.locator('[data-external-case="'+first+'"]:visible');
 if(await namedExperiment.count())await namedExperiment.click();
 else{
  await page.locator('#expSignalSource option[value="'+first+'"]').waitFor({state:'attached'});
  await page.locator('#expSignalSource').selectOption(first);
  await page.locator('[data-exp-source-pair]').click();
 }
 await page.locator(paths.source).waitFor();
 await page.locator(paths.plot).locator(chart).waitFor();
 const source=await selectedId(page.locator(paths.source));
 const plot=await selectedId(page.locator(paths.plot));
 assert.ok(source&&plot&&source!==plot);
 const initial=await snap();
 assert.equal(initial.docId,original.docId,'Tool pair should be inserted into current board, not navigate to a course');
 assert.equal(initial.nodes.length,2);
 assert.ok(initial.edges.some(e=>e.from===source+'.series'&&e.to.startsWith(plot+'.series')),'Source and graph have no real data edge');
 assert.equal(metadata.API.filter(x=>x.path==='/api/external/start'&&x.sourceId!=='rc-live'&&x.sourceId!=='rlc-live'&&x.response!==404).length,0);
 if(await page.locator('#right').isVisible())await page.locator('#rightToggle').click();
 if(await page.locator('#left').isVisible())await page.locator('#leftToggle').click();
 await page.locator('#fit').click();
 done('实验目录把源与独立示波器添加到普通白板；未自动启动',{doc:initial.docId,source,plot,edges:initial.edges.map(e=>[e.from,e.to])});

 const firstJob=await start(source,first);
 const a=await awaitMatch(source,plot,'a',1,{job:firstJob.jobId});
 const a2=await awaitMatch(source,plot,'a',Math.max(a.chartCount,23),{job:firstJob.jobId});
 assert.notEqual(a.state,'completed');
 assert.match(a2.sourceText,/Node\.js|RK4|Python|LTspice|合成|本机计算|数值/);
 assert.ok(a2.chartCount>a.chartCount);
 await shot('01-running-two-views');
 done('真实计算持续流：源卡与图表同作业，运行中样本增加',{before:a,after:a2});
 const titleOf=id=>page.evaluate(id=>{
  const node=document.querySelector('.node[data-id="'+id+'"]');
  const rect=node?.querySelector('.node-title')?.getBoundingClientRect();
  if(!rect||!rect.width)return null;
  return {x:rect.x,y:rect.y,width:rect.width,height:rect.height};
 },id);
 const initialPlot=await titleOf(plot),title=initialPlot;
 assert.ok(title&&initialPlot);
 await page.mouse.move(title.x+title.width*.54,title.y+title.height/2);await page.mouse.down();
 await page.mouse.move(title.x+title.width*.54+15,title.y+title.height/2+72,{steps:12});await page.mouse.up();
 const moved=await titleOf(plot);
 assert.ok(moved&&moved.y!==initialPlot.y);
 await page.waitForFunction(({id,status,terminal})=>{
  const n=document.querySelector('.node[data-id="'+id+'"]')?.querySelector(status);
  return n&&terminal.includes(n.dataset.state)&&n.dataset.state!=='idle';
 },{id:source,status,terminal},{timeout:40000});
 const complete=await readLive(source,plot,'a');
 assert.match(complete.state,/completed|done/);
 assert.equal(complete.chartJob,firstJob.jobId);assert.ok(complete.chartCount>=a2.chartCount);
 const failed=metadata.API.find(x=>x.jobId===firstJob.jobId&&x.status==='failed');
 assert.ok(!failed,JSON.stringify(failed));
 if(first==='rc-live'){
  const pages=metadata.API.filter(x=>x.jobId===firstJob.jobId&&x.samples);
  assert.ok(pages.length>=3,'Not enough real intermediate frames');
  const numeric=Math.max(...pages.map(x=>x.maxRCerror));
  assert.ok(numeric<1e-8,'Sample error from independent v=1−exp(−t/RC): '+numeric);
  done('真实采样和独立 RC 解析式对照',{pages:pages.length,maxAbsoluteV:numeric});
 }
 done('图表卡可独立移动，完成后保留样本和同一作业ID',complete);

 const other=await addSourceOnly(second);
 assert.ok(other);assert.equal(await page.locator(paths.plot).count(),1,'Second source unexpectedly created another graph');
 await page.locator('#fit').click();
 await bind(plot,'seriesB',other);
 if(await page.locator('#right').isVisible())await page.locator('#rightToggle').click();
 const secondJob=await start(other,second);assert.notEqual(secondJob.jobId,firstJob.jobId);
 const b=await awaitMatch(other,plot,'b',1,{running:!second.startsWith('ltspice-'),job:secondJob.jobId});
 const b2=second.startsWith('ltspice-')?b:await awaitMatch(other,plot,'b',Math.max(b.chartCount,second==='thermal-live'?8:53),{job:secondJob.jobId});
 if(second==='thermal-live'&&first!=='thermal-live'||second.startsWith('ltspice-')&&first==='thermal-live'){
  const groups=by(plot).locator('svg[data-external-chart] .ex-grid');
  assert.equal(await groups.count(),2,'Voltage and temperature need different lanes rather than a shared y scale');
  const units=await groups.locator('text').allTextContents();
  assert.ok(units.includes('V')&&units.includes('°C'),JSON.stringify(units));
  done('异单位源用同一曲线容器，明确分别标 V 与 °C',units.filter(t=>['V','°C'].includes(t)));
 }
 await shot('02-two-sources-one-chart');
 assert.equal((await readLive(source,plot,'a')).chartJob,firstJob.jobId);
 assert.equal((await readLive(other,plot,'b')).chartJob,secondJob.jobId);
 if(second.startsWith('ltspice-')){
  const afterBatch=await readLive(other,plot,'b');
  assert.match(afterBatch.state,/completed|done/);
  done('第二种 LTspice 来源接到同一张图；第一条完成的曲线仍在，第二条完整返回',{plot,a:complete,b:b2,visible:afterBatch});
 }else{
  const reply=await stop(other,secondJob.jobId);
  const afterStop=await readLive(other,plot,'b');
  assert.ok(reply.count>=b2.chartCount);
  done('第二种来源接到同一张图；第一条完成的曲线仍在，第二条可停止',{plot,a:complete,b:b2,stop:reply,visible:afterStop});
 }
 await bind(plot,'seriesB',null);
 await page.waitForFunction(({id,k})=>!document.querySelector('.node[data-id="'+id+'"] [data-external-series="'+k+'"][data-job-id]')?.dataset.jobId,{id:plot,k:'b'});
 assert.equal((await readLive(source,plot,'a')).chartJob,firstJob.jobId);
 await page.locator('#status[data-state=ok]').waitFor();
 const saved=await snap();await save('03-before-reload.json',saved);
 const starts=metadata.API.filter(x=>x.path==='/api/external/start').length;
 await page.reload({waitUntil:'domcontentloaded',timeout:30000});
 await page.waitForFunction(()=>!!window.mathboard?.read()?.docId,{},{timeout:30000});
 await page.locator(paths.plot).locator(chart).waitFor();
 await page.waitForTimeout(1200); // Observe that reopening doesn't start a new session.
 const restored=await snap();
 assert.equal(restored.docId,saved.docId);
 assert.deepEqual(restored.nodes,saved.nodes);assert.deepEqual(restored.edges,saved.edges);
 assert.equal(metadata.API.filter(x=>x.path==='/api/external/start').length,starts);
 assert.ok(!await page.locator('[data-external-status][data-state="running"],[data-external-status][data-state="streaming"]').count());
 await save('03-after-reload.json',restored);
 done('断开第二条数据边，原板同ID重开，不会重新发起连接或显示运行中',{nodes:restored.nodes.length,edges:restored.edges.length});
 assert.deepEqual(metadata.outbound,[]);
 assert.deepEqual(metadata.pageErrors,[]);
 await shot('03-reopen-no-auto-start');
 if(exerciseMcp)await verifySignedSource({source,plot,docId:restored.docId});
}catch(e){metadata.failure={message:e.message,stack:e.stack};console.error(e);
 if(page)await shot('blocked-diagnostic').catch(()=>{});
 process.exitCode=1;
}finally{
 if(browser) await browser.close();
 if(proc.exitCode===null&&!proc.signalCode){const close=once(proc,'exit');proc.kill('SIGTERM');await close.catch(()=>{});}
 await save('browser-evidence.json',metadata);
}

