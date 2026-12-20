// Test the loopback routes without accessing any personal document.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { join,resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const app=resolve(import.meta.dirname,'../app');
const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'paper-test-'+randomUUID()},stdio:['ignore','pipe','inherit']});
let browser;
try {
 const base=await new Promise((ok,no)=>{
  const t=setTimeout(()=>no(Error('server startup timed out')),12000);
  server.once('error',no);
  server.once('exit',()=>{clearTimeout(t);no(Error('server exited'))});
  createInterface({input:server.stdout}).on('line',line=>{
   const url=line.match(/http:\/\/127\.0\.0\.1:\d+\//);
   if(url){clearTimeout(t);ok(url[0])}
  });
 });
 const versions={node:process.version,platform:process.platform};
 const records=[];
 for(const [route,kind,origin] of [
     ['courses/atg/paper.pdf','application/pdf',join(import.meta.dirname,'paper.pdf')],
     ['courses/atg/paper-notes.json','application/json',join(app,'public/courses/atg/paper-notes.json')],
     ['courses/atg/paper-map.html','text/html',join(import.meta.dirname,'map.html')],
     ['paper/build/main.tex',null,null],['courses/atg/another.pdf',null,null]
 ]){
  const res=await fetch(new URL(route,base),{redirect:'error'});
  const item={route,status:res.status};
  if(origin){
   assert.equal(res.status,200);
   item.mime=res.headers.get('content-type').split(';')[0];
   assert.equal(item.mime,kind);
   const data=Buffer.from(await res.arrayBuffer());
   assert.ok((await readFile(origin)).equals(data));
   item.sha256=createHash('sha256').update(data).digest('hex');
   item.bytes=data.byteLength;
  } else assert.equal(res.status,404);
  records.push(item);
 }
 const result={versions,records};
 if(process.argv.includes('--browser')){
  const {chromium}=createRequire(join(app,'package.json'))('playwright');
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--disable-background-networking']});
  versions.chromium=browser.version();
  const context=await browser.newContext({acceptDownloads:true});
  await context.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
  const page=await context.newPage();
  const ui=await context.newPage();
  ui.setDefaultTimeout(8500);
  await ui.goto(base);
  await ui.waitForFunction(()=>window.mathboard?.read().docId);
  const course=ui.locator('[data-atg-course="ATG-00"]').first();
  if(!await course.isVisible()) await ui.locator('#courses').click();
  await course.click();
  const openNotes=ui.locator('[data-action="source"]:visible').first();
  await openNotes.click();
  await ui.locator('#atg-paper article').getByText(/推论 1.2/).first().waitFor();
  assert.equal(await ui.locator('#atg-paper article .st-links a').count(),15);
  const after=context.waitForEvent('page',{timeout:5000});
  await ui.locator('#atg-paper header a').click();
  const map=await after;
  map.setDefaultTimeout(5000);
  await map.waitForURL(base+'courses/atg/paper-map.html');
  await map.locator('.parts').waitFor();
  assert.equal(await map.locator('.parts section').count(),4);
  assert.equal(await map.locator('.parts details').count(),18);
  const views=[];
  for(const [width,height] of [[1366,768],[1920,1080],[768,1024],[390,844]]){
    await map.setViewportSize({width,height});
    const metrics=await map.evaluate(()=>({width:innerWidth,height:innerHeight,actualWidth:document.body.scrollWidth,gridBottom:Math.ceil(document.querySelector('.parts').getBoundingClientRect().bottom)}));
    assert.ok(metrics.actualWidth<=width);
    if(width>=1366) assert.ok(metrics.gridBottom<=height,'Map grid does not fit');
    views.push(metrics);
    if(width===1366&&process.argv.includes('--capture')){
      await map.screenshot({path:join(import.meta.dirname,'../evidenceATG/paper-map.png')});
    }
  }
  await map.setViewportSize({width:1366,height:768});
  const first=map.locator('.parts details').first();
  await first.locator('summary').click();
  assert.match(await first.locator('p').innerText(),/定理 2.1/);
  await first.locator('summary').press('Enter');
  assert.equal(await first.locator('p').isVisible(),false);
  await map.locator('.deeper summary').press('Enter');
  await map.locator('.deeper p').first().waitFor();
  const target='courses/atg/paper.pdf#page=74';
  const proofSource=await map.locator('a.proof').evaluate(el=>el.href);
  assert.equal(proofSource,base+target);
  await map.close();
  await ui.locator('#atg-paper button').first().click();
  const courseId=await ui.evaluate(()=>window.mathboard.read().docId);
  assert.equal(courseId,'course-ATG-00');
  result.map={via:'ATG-00 > article reader > structure',pdfAnchors:15,parts:4,sectionsAndAppendices:18,
    views,mouseAndKeyboardToggled:true,returnedTo:courseId};
  let download;
  page.on('download',d=>{download=d;});
  try {
    const res=await page.goto(proofSource,{waitUntil:'domcontentloaded',timeout:10000});
    assert.equal(res?.status(),200);
    assert.equal(res?.headers()['content-type'],'application/pdf');
    result.browser={target,mode:'PDF navigation responded, in-viewer page position not asserted'};
  }catch(e){
    // Chromium headless shell intentionally downloads, rather than renders, PDFs.
    if(!/Download is starting|ERR_ABORTED/.test(e.message)) throw e;
    const data=download||await page.waitForEvent('download',{timeout:5000});
    const path=await data.path();
    const sha256=createHash('sha256').update(await readFile(path)).digest('hex');
    assert.equal(sha256,records[0].sha256);
    result.browser={target,mode:'download, no inline viewer in this browser',suggestedFilename:data.suggestedFilename(),sha256};
  }
 }
 console.log(JSON.stringify(result,null,2));
}finally{
 if(browser) await browser.close();
 server.kill('SIGTERM');
}
