// Human-side half. A separate model, not this script, uses the configured local stdio MCP.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,writeFile} from 'node:fs/promises';
import { chromium } from 'playwright';
const evidence=process.env.MB_LIVE_EVIDENCE?new URL('file://'+process.env.MB_LIVE_EVIDENCE+'/'):new URL('../../evidence/live-model/',import.meta.url);
const path=x=>new URL(x,evidence).pathname;
await mkdir(evidence,{recursive:true});
const env={...process.env,PORT:'0',MATHBOARD_PROFILE:process.env.MATHBOARD_PROFILE||'m12-live-model'};
const server=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','inherit']});
const io=createInterface({input:server.stdout});
const it=io[Symbol.asyncIterator]();
let browser;
try{
 const line=(await it.next()).value;
 const url=line.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN'});
 const p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(7000);
 const click=(q,opts)=>p.locator(q).first().click(opts);
 const fill=(q,v)=>p.locator(q).first().fill(v);
 const state=()=>p.evaluate(()=>window.mathboard.state({}));
 await p.goto(url);await p.waitForFunction(()=>!!window.mathboard?.read);
 const create=async(kind,x,y,fn)=>{
   await click('[data-tool="'+kind+'"]');await click('#board',{position:{x,y}});
   await fn();await click('#accept');
 };
 await create('scalar',160,145,async()=>{await fill('#computeSymbol','coeff');await fill('#computeSource','2.25');});
 await create('matrix',465,170,async()=>{await fill('[data-calc-cell="0,1"]','coeff+1');});
 await create('functionPlot',535,470,async()=>{await fill('[data-curve-source="0"]','h(x)=coeff*(x+1)');await fill('#computeProbe','3');});
 await click('#fit');await click('#aiToggle');await click('#aiConnect');
 await p.locator('#aiStatus[data-status="connected"]').waitFor();
 const saved=await state(); const by=(s,type)=>s.nodes.find(n=>n.type===type);
 const ref=by(saved,'scalar');
 assert.equal(by(saved,'matrix').value[0][1],3.25);
 assert.equal(by(saved,'functionPlot').samples[0].value,9);
 const shot=n=>p.screenshot({path:path(n+'.png'),animations:'disabled'});
 await shot('01-before');
 console.log('READY '+env.MATHBOARD_PROFILE);
 await p.waitForFunction(()=>window.mathboard.state({}).nodes.find(n=>n.type==='scalar')?.value===5.5,{}, {timeout:150000});
 const ai=await state();
 assert.equal(ai.revision,saved.revision+1);
 assert.equal(by(ai,'matrix').value[0][1],6.5);
 assert.equal(by(ai,'functionPlot').samples[0].value,22);
 assert.deepEqual(by(ai,'matrix').rows,by(saved,'matrix').rows);
 assert.deepEqual(by(ai,'functionPlot').curves,by(saved,'functionPlot').curves);
 await shot('02-model-edited-one-parameter');
 await click('#undo');
 const undo=await state();
 assert.equal(by(undo,'matrix').value[0][1],3.25);
 assert.equal(by(undo,'functionPlot').samples[0].value,9);
 await shot('03-undo-restored-both');
 await click('#propsTab');await click('[data-layer="'+ref.id+'"] button.body');await click('#edit');await fill('#computeSource','-1.75');await click('#accept');
 const human=await state();
 assert.equal(by(human,'matrix').value[0][1],-.75);
 assert.equal(by(human,'functionPlot').samples[0].value,-7);
 assert.deepEqual(errors,[]);
 await shot('04-human-edit');
 await writeFile(path('browser-results.json'),JSON.stringify({test:'independent model changed only parameter via stdio; undo and human edit through UI',initial:saved,ai,undo,human,pageErrors:errors},null,2));
 console.log('HUMAN EDIT READY');
 await new Promise(r=>setTimeout(r,55000)); // Leaves window open for independent model readback.
}finally{
 if(browser)await browser.close();
 server.kill();
}
