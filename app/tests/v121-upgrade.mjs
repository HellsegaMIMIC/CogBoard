/** Real Chromium 1.2 → 1.2.1 on the SAME disposable origin and persistent
 * browser profile. Requires an unchanged 1.2 app with npm ci installed.
 * This script never drives the user's regular browser profile. */
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {chromium} from 'playwright';

const old=process.env.MB_V12_APP;
if(!old)throw Error('Set MB_V12_APP to the unchanged version 1.2 app directory.');
assert.equal(JSON.parse(await readFile(join(old,'package.json'),'utf8')).version,'1.2.0');
const profile=await mkdtemp(join(tmpdir(),'mathboard-121-upgrade-'));
const state={platform:process.platform,node:process.version,assertions:[],outside:[],errors:[]};
let server,ctx,url,port='0';
async function begin(folder){
  server=spawn(process.execPath,['server.mjs'],{cwd:folder,env:{...process.env,PORT:port,MB_MANAGED:'0',MATHBOARD_PROFILE:'upgrade121-'+process.pid},stdio:['ignore','pipe','pipe']});
  const lines=createInterface({input:server.stdout});
  const out=await Promise.race([
    once(lines,'line').then(([line])=>line),
    once(server,'close').then(([code])=>{throw Error('Server exited: '+code);}),
    new Promise((_,reject)=>setTimeout(()=>reject(Error('startup timeout')),8000).unref())
  ]);
  const address=out.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  assert.ok(address,out);
  if(url)assert.equal(address,url,'origin must not change on upgrade');
  url=address;port=new URL(url).port;
}
async function stop(){
  if(!server||server.exitCode!==null||server.signalCode!==null)return;
  const closed=once(server,'close');server.kill('SIGTERM');
  await closed;
}
async function browser(){
  ctx=await chromium.launchPersistentContext(profile,{
    headless:true,viewport:{width:1240,height:900},locale:'zh-CN',
    ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  });
  state.browser??=ctx.browser()?.version()??'Chromium';
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin===url.slice(0,-1))return r.continue();
    state.outside.push(u.origin);return r.abort();
  });
  const p=ctx.pages()[0]??await ctx.newPage();
  p.on('pageerror',e=>state.errors.push(e.message));
  await p.goto(url);
  await p.waitForFunction(()=>!!window.mathboard?.read);
  return p;
}
const doc=p=>p.evaluate(()=>window.mathboard.read());
async function derivative(p,id,test){
  await p.waitForFunction(({id,code})=>{
    const r=window.mathboard.state({ids:[id]}).nodes[0]?.result;
    return code?r?.ok===false&&r.error?.code===code:r?.ok===true;
  },{id,code:test.code},{timeout:15000});
  const r=await p.evaluate(id=>window.mathboard.state({ids:[id]}).nodes[0].result,id);
  assert.equal(r.engine,'SymPy');assert.ok(r.version);
  if(test.code){assert.equal(r.error.code,test.code);assert.ok(!Object.hasOwn(r,'value'))}
  else {assert.equal(r.value,test.value)}
  return r;
}
try {
  await begin(resolve(old));
  let p=await browser();
  await p.locator('#tools [data-tool="science"]').click();
  await p.locator('#board').click({position:{x:310,y:220}});
  await p.locator('#computeScience').selectOption('differentiate');
  await p.locator('#computePrecision').selectOption('approx');
  await p.locator('#computeSource').fill('sqrt((x-2)^2)');
  await p.locator('#computeVariable').fill('x');
  await p.locator('#computeVariables').fill('x');await p.locator('#computePoint').fill('2');
  await p.locator('#accept').click();await p.locator('#computeScience').waitFor({state:'hidden'});
  const first=await doc(p),id=first.nodes[0].id;
  state.before=await derivative(p,id,{value:0});
  await p.locator('#status[data-state=ok]').waitFor();
  state.assertions.push('1.2 UI saved cusp board with archived original incorrect value 0');
  await ctx.close();ctx=null;await stop();
  await begin(process.cwd());
  p=await browser();
  await p.waitForFunction(id=>window.mathboard.read().nodes.some(n=>n.id===id),id);
  const now=await doc(p);
  for(const key of ['schemaVersion','docId','revision','nodes','edges','title'])assert.deepEqual(now[key],first[key],key);
  state.after=await derivative(p,id,{code:'NONSMOOTH'});
  assert.match(await p.locator('[data-compute-error]').first().innerText(),/不可微|左|差商|斜率/);
  state.assertions.push('1.2.1 restores the same stored document, IDs and revisions; no old scalar is reused');
  if(process.env.MB_UPGRADE_SCREENSHOT)await p.screenshot({path:process.env.MB_UPGRADE_SCREENSHOT});
  await p.reload();await p.waitForFunction(()=>!!window.mathboard?.read);
  state.reloaded=await derivative(p,id,{code:'NONSMOOTH'});
  state.assertions.push('Reload recalculates explicitly; domain failure persists');
  assert.deepEqual(state.outside,[]);assert.deepEqual(state.errors,[]);
  state.assertions.push('No external browser traffic or script errors');
  if(process.env.MB_UPGRADE_EVIDENCE)await writeFile(process.env.MB_UPGRADE_EVIDENCE,JSON.stringify(state,null,2)+'\n');
  console.log(JSON.stringify(state,null,2));
}finally{
  await ctx?.close();await stop();await rm(profile,{recursive:true,force:true,maxRetries:3});
}
