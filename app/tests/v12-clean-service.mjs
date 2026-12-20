/** Installed-package smoke: run from a clean reconstructed app folder after npm ci
 * and isolated .venv install. No user profiles or existing instances. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {access} from 'node:fs/promises';
const launches=[];
async function start(){
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',MB_MANAGED:'1',MATHBOARD_PROFILE:'v12-clean-'+process.pid},stdio:['ignore','pipe','inherit']});
 launches.push(child);
 const output=createInterface({input:child.stdout});
 const info=(await output[Symbol.asyncIterator]().next()).value;
 const url=info?.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
 assert.ok(url,'Startup should print its private loopback address');
 return {child,url};
}
async function stop(child){
 const done=once(child,'exit');
 const cli=spawn(process.execPath,['stop.mjs'],{stdio:'ignore'});
 assert.equal((await once(cli,'exit'))[0],0);
 assert.equal((await done)[0],0);
 await assert.rejects(access('.runtime/stop.json'));
}
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
try{
 let server=await start();
 const c=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN'});
 let outside=0;
 await c.route('**/*',r=>{if(new URL(r.request().url()).hostname!=='127.0.0.1'){outside++;return r.abort()}return r.continue()});
 const p=await c.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(server.url);await p.waitForFunction(()=>!!window.mathboard);
 const read=()=>p.evaluate(()=>window.mathboard.state({}));
 const s=await read();
 assert.equal(s.nodes.length,0);assert.equal(s.runtime.version,'15.3.0');
 assert.equal((await fetch(server.url+'local/stop',{method:'POST'})).status,403);
 assert.equal((await fetch(server.url+'science/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 const check=()=>p.evaluate(async()=>{
   const opts={method:'POST',headers:{'Content-Type':'application/json','X-MathBoard-Client':'1'},body:'{}'};
   const status=await (await fetch('/science/status',opts)).json();
   const data={requestId:'package-exact',revision:0,operation:'exact',precision:'exact',inputs:{source:{type:'expression',value:'1/3+1/6'}}};
   opts.body=JSON.stringify(data);
   return {status,exact:await (await fetch('/science/compute',opts)).json()};
 });
 const before=await check();
 assert.equal(before.exact.ok,true,JSON.stringify(before));
 assert.equal(before.exact.value,'1/2');
 assert.equal(before.exact.engine,'SymPy');
 await stop(server.child);
 await assert.rejects(fetch(server.url,{signal:AbortSignal.timeout(2000)}));
 server=await start();
 await p.goto(server.url);await p.waitForFunction(()=>!!window.mathboard);
 const after=await check();
 assert.equal(after.exact.value,'1/2');
 assert.deepEqual(errors,[]);assert.equal(outside,0);
 await stop(server.child);
 console.log(JSON.stringify({test:'Fresh dependency install in Chinese/spaces path; app load, same-origin Math.js + SymPy, authenticated stop, loopback-only restart',pathHasChinese:/[\u3400-\u9fff]/.test(process.cwd()),pathHasSpaces:process.cwd().includes(' '),node:process.version,browser:browser.version(),outside,errors,math:s.runtime,stopTokenCleanup:true,httpUnauthenticatedStopRejected:true,engines:before.status,exactBefore:before.exact,exactAfter:after.exact},null,2));
}finally{await browser.close();for(const cp of launches)if(cp.exitCode==null)cp.kill();}
