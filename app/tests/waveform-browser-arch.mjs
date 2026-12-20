// V09 actual UI controls; mathboard.read/state are read-only assertions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';

const evidence=resolve(process.argv[2]||join(tmpdir(),'mathboard-waveform-v09'));
const app=resolve(import.meta.dirname,'..');
const fixture=join(import.meta.dirname,'fixtures','synthetic-rc-trace.csv');
await mkdir(evidence,{recursive:true});
const server=spawn(process.execPath,['server.mjs'],{
 cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_PYTHON:'1',MB_DISABLE_AI:'1',MB_ALLOW_LOCAL_AI:'0'},
 stdio:['ignore','pipe','pipe']
});
let browser,p;const steps=[],network=[],outside=[],errors=[],warnings=[];
const serverOutput=[];
server.stderr.on('data',buf=>serverOutput.push(buf.toString()));
const complete=(name,value)=>{steps.push({name,value});console.log('PASS',name,JSON.stringify(value))};
const save=(name,data)=>writeFile(join(evidence,name),JSON.stringify(data,null,2)+'\n');
try{
 const url=await new Promise((okay,bad)=>{
  const timeout=setTimeout(()=>bad(Error('Local server startup timeout')),25000);
  server.once('exit',c=>{clearTimeout(timeout);bad(Error('Local server exited '+c))});
  createInterface({input:server.stdout}).on('line',line=>{
   serverOutput.push(line);
   const address=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
   if(address){clearTimeout(timeout);okay(address)}
  })
 });
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-background-networking']});
 const browserContext=await browser.newContext({viewport:{width:1600,height:930},acceptDownloads:true});
 await browserContext.route('**/*',route=>{
  const u=route.request().url();
  if(/^https?:/.test(u)&&!u.startsWith(url)){outside.push(new URL(u).origin);return route.abort()}
  return route.continue();
 });
 p=await browserContext.newPage();p.setDefaultTimeout(9000);
 p.on('pageerror',err=>errors.push(err.message));
 p.on('response',r=>{if(r.status()>=400)warnings.push({status:r.status(),url:r.url().replace(url,'/')})});
 p.on('request',r=>network.push(r.url().replace(url,'/')));
 const q=s=>p.locator(s),click=s=>q(s).first().click();
 const read=()=>p.evaluate(()=>window.mathboard.read());
 const math=(id)=>p.evaluate(id=>window.mathboard.state().nodes.find(n=>n.id===id)?.value,id);
 const point=(x,y)=>p.mouse.click(x,y);
 const shot=(name)=>p.screenshot({path:join(evidence,name+'.png')});
 const imported=async file=>{
  const chosen=p.waitForEvent('filechooser');
  await click('#tools [data-create-id=waveform]');
  await (await chosen).setFiles(file);
 };
 const header=id=>q('.node[data-id="'+id+'"] .node-title');
 const prop=f=>q('#inspector [data-prop="'+f+'"]');
 const setNumber=async(field,value)=>{await prop(field).fill(String(value));await prop(field).press('Tab')};
 const ready=()=>p.waitForFunction(()=>!!window.mathboard?.read&&document.getElementById('board'));
 await p.goto(url);await ready();
 if(await q('#blank').isVisible())await click('#blank');
 await click('#workspaceSettings');await q('#workspacePreset').selectOption('circuit');
 await q('#tools [data-create-id=rc]').waitFor({state:'visible'});
 await p.keyboard.press('Escape');
 await click('#tools [data-create-id=rc]');
 const box=await q('#board').boundingBox();
 await point(box.x+380,box.y+395);
 await q('.node[data-type=rc] [data-plot=voltage]').waitFor();
 const draft=await read();const rc=draft.nodes.find(n=>n.type==='rc');
 await imported(fixture);
 const waveCard=q('.node[data-type=waveform]');
 await waveCard.locator('[data-waveform-chart]').waitFor();
 const sw=await read(),wave=sw.nodes.find(n=>n.type==='waveform');
 const before=structuredClone(wave.snapshot);
 assert.equal(before.source.kind,'synthetic');
 assert.equal(before.samples.length,5);
 assert.deepEqual([before.samples[0][0],before.samples[4][0]],[0,.002]);
 assert.deepEqual([before.timeUnit,before.valueUnit,before.channel],['s','V','B']);
 assert.ok(Math.abs(before.samples[2][1]-.19245008972987523)<1e-12);
 assert.ok(Math.abs(before.samples[2][0]*1000-.5493061443340549)<1e-12);
 assert.match(await waveCard.locator('[data-waveform-source]').innerText(),/冻结快照.*合成样例（非实测）/);
 assert.match(await waveCard.locator('[data-waveform-range]').innerText(),/0 至 2 ms/);
 const mh=await header(wave.id).boundingBox();
 if(mh){
  await p.mouse.move(mh.x+mh.width*.55,mh.y+mh.height/2);await p.mouse.down();
  await p.mouse.move(mh.x+mh.width*.55+455,mh.y+mh.height/2-20,{steps:12});await p.mouse.up();
 }
 await click('#fit');
 await shot('01-csv-and-rc');
 await save('01-after-csv.json',await read());
 complete('本地 CSV 正常导入',{docId:sw.docId,rs:before.source,peak:before.samples[2],points:5});
 if(await q('#inspector').isHidden())await click('#rightToggle');
 await header(wave.id).click();
 const inspect=q('[data-waveform-inspect]');
 await inspect.waitFor();
 assert.match(await inspect.innerText(),/0\.549306.*0\.19245/s);
 await pressUnit('s');
 assert.match(await waveCard.locator('[data-waveform-range]').innerText(),/0 至 0\.002 s/);
 await pressUnit('ms');
 assert.deepEqual((await read()).nodes.find(n=>n.id===wave.id).snapshot,before);
 await shot('02-source-and-peak');
 complete('显示单位只换读数',{stored:'s',shown:'ms'});
 async function pressUnit(u){await q('[data-waveform-units]').selectOption(u);await p.waitForFunction(([id,u])=>window.mathboard.read().nodes.find(n=>n.id===id)?.displayTimeUnit===u,[wave.id,u])}
 await header(rc.id).click();await prop('time').waitFor();
 const prime=Math.log(3)/2;
 await setNumber('time',prime);
 const at=await math(rc.id);
 assert.ok(Math.abs(at[1]-.19245008972987523)<1e-9);
 await setNumber('a',0.5);
 await setNumber('time',prime);
 const changed=await math(rc.id);
 assert.ok(Math.abs(changed[1]-at[1]/2)<1e-9);
 assert.deepEqual((await read()).nodes.find(n=>n.id===wave.id).snapshot,before);
 await save('02-rc-revised.json',await read());
 await shot('03-rc-revised');
 complete('RC 改值不反写导入快照',{RCbefore:at,RCafter:changed,storedPeak:before.samples[2][1]});
 const negative=[
  ['nonfinite.csv','time_s,B_V\n0,Infinity\n',/非有限/],
  ['no-unit.csv','time,B_V\n0,1\n',/表头.*单位/],
  ['backward.csv','time_s,B_V\n0.001,1\n0,2\n',/未严格递增/],
  ['points.csv','time_s,B_V\n'+Array.from({length:4097},(_,i)=>i+',0').join('\n'),/4096 点/],
  ['bytes.csv','a'.repeat(512*1024+1),/文件大小超限|512 KiB/],
 ];
 for(const [name,csv,re] of negative){
  const prior=await read();
  await imported({name,buffer:Buffer.from(csv,'utf8'),mimeType:'text/csv'});
  await p.waitForFunction(({source,flags})=>new RegExp(source,flags).test(document.getElementById('toast')?.textContent||''),{source:re.source,flags:re.flags});
  const after=await read();assert.equal(after.revision,prior.revision);assert.deepEqual(after.nodes,prior.nodes);
  complete('拒绝 '+name,{message:await q('#toast').textContent(),unchanged:after.revision});
 }
 await shot('04-negative-oversize');
 await click('#status');
 await q('#status[data-state=ok]').waitFor();
 const download=p.waitForEvent('download');
 await click('#docs');await click('#export');
 const payload=await download;
 const downloaded=JSON.parse(await readFile(await payload.path(),'utf8'));
 assert.deepEqual(downloaded.nodes.find(n=>n.id===wave.id).snapshot,before);
 await save('03-exported.json',downloaded);
 await p.reload();await ready();
 if((await read()).docId!==sw.docId){
  await click('#docs');await click('#openBoards');await click('#pop [data-doc="'+sw.docId+'"]');
 }
 await waveCard.locator('[data-waveform-chart]').waitFor();
 const restored=await read();
 assert.deepEqual(restored.nodes.find(n=>n.id===wave.id).snapshot,before);
 assert.deepEqual(restored.nodes.find(n=>n.id===rc.id).initial,[.5,0]);
 assert.equal(network.filter(r=>r.startsWith('/science/')).length,0,'no external compute service called');
 assert.equal(outside.length,0);
 assert.equal(errors.length,0,JSON.stringify(errors));
 await save('04-reopened.json',restored);
 await shot('05-reopened');
 complete('保存、导出 JSON、刷新重开',{docId:restored.docId,revision:restored.revision,browser:browser.version()});
 await save('result.json',{pass:true,steps,network,outside,errors,warnings,platform:process.platform,node:process.version,browser:browser.version(),serverOutput});
}catch(e){
 await p?.screenshot({path:join(evidence,'failure.png')}).catch(()=>{});
 await save('failure.json',{pass:false,message:e.message,stack:e.stack,steps,network,outside,errors,warnings,serverOutput});
 throw e;
}finally{await browser?.close();server.kill();}
