// From app: CHROMIUM_PATH=... node tests/compute-cold-browser.mjs
// Optional EVIDENCE_DIR: output raw request log and cold/warm screenshots.
import {spawn} from 'node:child_process';
import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const env={...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MATHBOARD_PROFILE:'cold-compute-'+process.pid};
const child=spawn(process.execPath,['server.mjs'],{env});
let browser;
try{
 const url=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('server startup timeout')),12000);
  child.stdout.on('data',d=>{const m=d.toString().match(/https?:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0]);}});
  child.stderr.on('data',d=>process.stderr.write(d));child.once('error',reject);child.once('exit',code=>reject(Error('server exit '+code)));
 });
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const version=browser.version(), page=await browser.newPage({viewport:{width:1440,height:940}});
 const errors=[],requests=[],blocked=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>requests.push({path:new URL(r.url()).pathname,method:r.method()}));
 await page.route(/^https?:/,route=>{
   if(route.request().url().startsWith(url))return route.continue();
   blocked.push(route.request().url());
   return route.abort();
 });
 const evidence=process.env.EVIDENCE_DIR;
 if(evidence)await mkdir(evidence,{recursive:true});
 await page.goto(url,{timeout:60000});
 await page.waitForFunction(()=>window.mathboard!==undefined,{},{timeout:25000});
 const cold={requests:requests.slice(),counts:await page.evaluate(()=>window.mathboard.toolLoads())};
 assert.equal(cold.requests.some(({path})=>/rc-tool\.js|optional-rc\.js|atg-(?:math|proof|compute)\.js|math-compute\.js|\/vendor\/math\.js|math-tool-ui\.js|\/compute-ui\.js/.test(path)),false);
 assert.equal(cold.requests.some(r=>r.method==='POST'),false);
 assert.deepEqual(cold.counts,{});
 if(evidence)await page.screenshot({path:join(evidence,'cold-blank.png')});
 const create=async (count,x)=>{
   await page.locator('#moreTools').click();
   await page.locator('#toolSearch').fill('函数图');
   await page.locator('[data-tool="functionPlot"]:visible').first().click();
   const board=await page.locator('#board').boundingBox();
   await page.mouse.click(board.x+board.width*x,board.y+board.height*.40);
   await page.locator('#editor[open] #accept').click({timeout:30000});
   await page.waitForFunction(n=>window.mathboard.read().nodes.filter(x=>x.type==='functionPlot').length===n,count,{timeout:20000});
   return page.evaluate(()=>({counts:window.mathboard.toolLoads(),nodes:window.mathboard.state().nodes.filter(n=>n.type==='functionPlot').map(({id,expr,samples})=>({id,expr,samples}))}));
 };
 const first={...await create(1,.26),requests:requests.slice(cold.requests.length)};
 assert.equal(first.counts.math,1);
 assert.equal(first.nodes[0].expr,'sin(x)');
 assert.equal(first.nodes[0].samples[0].value,1);
 assert.ok(first.requests.some(r=>r.path==='/math-compute.js'));
 assert.equal(first.requests.some(r=>/rc-tool|atg-(math|proof)/.test(r.path)),false);
 if(evidence)await page.screenshot({path:join(evidence,'math-first-load.png')});
 const checkpoint=requests.length;
 const second={...await create(2,.72),requests:requests.slice(checkpoint)};
 assert.equal(second.counts.math,1);
 assert.equal(second.requests.some(r=>r.path==='/math-compute.js'),false);
 assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
 const summary={node:process.version,platform:process.platform,chromium:version,cold,first,second,errors,blocked};
 console.log(JSON.stringify(summary,null,2));
 if(evidence)await writeFile(join(evidence,'cold-computation.json'),JSON.stringify(summary,null,2));
}finally{await browser?.close();child.kill();}
