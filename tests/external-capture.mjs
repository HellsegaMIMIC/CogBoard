import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const a=join(import.meta.dirname,'../app');
const {chromium}=createRequire(join(a,'package.json'))('playwright');
const dir=resolve(process.argv[2]||'evidence-external');
await mkdir(dir,{recursive:true});
const p=spawn(process.execPath,['server.mjs'],{cwd:a,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1'},stdio:['ignore','pipe','pipe']});
let stderr='';
p.stderr.on('data',c=>{stderr+=c});
let b;
try {
 const url=await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error(stderr||'启动未就绪')),22000);
  let s='';p.stdout.on('data',c=>{s+=c;const m=s.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(t);resolve(m[0]);}});
  p.once('exit',()=>{clearTimeout(t);reject(Error(stderr||'服务提前退出'));});
 });
 b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--disable-background-networking']});
 const records=[];
 for(const [id,file,limit] of [['rc-live','01-RC实时求解.png',45],['rlc-live','02-RLC实时振铃.png',54],['thermal-live','03-独立温度数据源.png',55]]){
  const ctx=await b.newContext({viewport:{width:1500,height:880},locale:'zh-CN'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
  const page=await ctx.newPage();
  const trace=[];
  page.on('response',async r=>{if(new URL(r.url()).pathname==='/api/external/job'){
   try{const v=await r.json();trace.push([v.status,v.count,v.jobId]);}catch{}
  }});
  page.on('pageerror',e=>process.stderr.write(String(e)+'\n'));
  try{
   await page.goto(url,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.mathboard?.read()?.docId);
   await page.locator('#moreTools').click();
   await page.locator('[data-pack-open=external]').click();
   await page.locator('[data-external-case="'+id+'"]').click();
   await page.locator('[data-external-action=start]').waitFor();
   if(await page.locator('#left').isVisible())await page.locator('#leftToggle').click();
   if(await page.locator('#right').isVisible())await page.locator('#rightToggle').click();
   await page.locator('#fit').click();
   await page.evaluate(()=>document.fonts.ready.then(()=>true));
   await page.locator('[data-external-action=start]').click();
   const first=await page.waitForFunction(()=>{
    const s=document.querySelector('[data-external-status]'),a=document.querySelector('[data-external-series=a]');
    if(s?.dataset.state==='running'&&s.dataset.jobId&&s.dataset.jobId===a?.dataset.jobId&&+a.dataset.count>=5)return [s.dataset.jobId,+a.dataset.count];
   },undefined,{timeout:20000}).then(h=>h.jsonValue());
   const later=await page.waitForFunction(({id,limit,first})=>{
    const s=document.querySelector('[data-external-status]'),a=document.querySelector('[data-external-series=a]');
    if(s?.dataset.state==='running'&&s.dataset.jobId===first[0]&&a?.dataset.jobId===first[0]&&+a.dataset.count>=Math.max(limit,first[1]+5))return [s.dataset.jobId,+a.dataset.count,s.innerText];
   },{id,limit,first},{timeout:18000}).then(h=>h.jsonValue());
   await page.mouse.move(15,290);
   await page.screenshot({path:join(dir,file),animations:'disabled',timeout:10000});
   assert.ok(trace.filter(v=>v[0]==='running'&&v[2]===first[0]).length>1);
   records.push({source:id,file,first:first[1],second:later[1],jobId:first[0],label:later[2],trace});
   console.log(id,first[1],'→',later[1],file);
  }catch(e){
   await page.screenshot({path:join(dir,id+'-failure.png'),timeout:3000}).catch(()=>{});
   throw e;
  }finally{await ctx.close()}
 }
 await writeFile(join(dir,'external-capture.json'),JSON.stringify({browser:b.version(),records},null,2));
}finally{await b?.close();p.kill('SIGTERM')}
