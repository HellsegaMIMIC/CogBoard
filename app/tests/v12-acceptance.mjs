/**
 * MathBoard 1.2 | Independent end-to-end acceptance
 * From app: node tests/v12-acceptance.mjs
 * CHROMIUM_PATH, MB_PYTHON optional overrides. MB_SUITES=A2,A5 for a subset.
 * MB_ACCEPTANCE_DIR overrides evidence destination. No live model or user profile.
 * All changes go through ordinary controls and a separate stdio MCP process.
 * window.mathboard diagnostic access is read-only. Never feed it objects or results.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdir,readFile,writeFile,copyFile,symlink,mkdtemp,readdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {platform,arch,release,tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const evidence=resolve(cwd,process.env.MB_ACCEPTANCE_DIR||'../evidence/acceptance');
await mkdir(evidence,{recursive:true});
const profile='m12-e2e-'+process.pid+'-'+Date.now();
const env=(extra={})=>({...process.env,MATHBOARD_PROFILE:profile,MB_MANAGED:'0',...extra});
const launch=(file,extra={},dir=cwd)=>spawn(process.execPath,[file],{cwd:dir,env:env(extra),stdio:['pipe','pipe','pipe']});
const time=()=>new Date().toISOString();
const report={scope:'Chromium clean private profiles; browser requests outside local origin blocked; actual loopback + separate stdio MCP. Not live model dialogue. A9 here covers restart without example files; install/platform verification is separate.',started:time(),platform:platform()+' '+release()+' '+arch(),node:process.version,assertions:[],suites:{},screens:[],rpc:[],science:[],failures:[],pageErrors:[],external:[]};
let app,browser,ctx,p,url,mcp,rpcLines,seq=0,group='',temp;
const writeJSON=(name,value)=>writeFile(join(evidence,name+'.json'),JSON.stringify(value,null,2)+'\n');
const check=(name,details=true)=>{report.assertions.push({group,time:time(),name,details});console.log('PASS',group,name)};
const requested=process.env.MB_SUITES?.split(',').map(k=>k.trim());
const nodeOf=(snapshot,id)=>{const n=snapshot.nodes.find(n=>n.id===id);assert.ok(n,'missing node '+id);return n};
const computed=(snapshot,id)=>nodeOf(snapshot,id).value;
const state=()=>p.evaluate(()=>window.mathboard.read());
const snap=ids=>p.evaluate(q=>window.mathboard.state(q),ids?{ids}:{});
const node=async id=>nodeOf(await snap([id]),id);
const allResults=async ids=>(await snap(ids)).nodes.map(n=>({id:n.id,operation:n.operation,result:n.result,samples:n.samples,error:n.error}));
const canvas=id=>p.locator('.node[data-id="'+id+'"]');
const layer=id=>p.locator('[data-layer="'+id+'"]');
const click=async(selector,options)=>{
 const loc=p.locator(selector).first();
 if(['#new','#export'].includes(selector)&&!(await loc.isVisible()))await p.locator('#docs').click();
 return loc.click(options);
};
const fill=(selector,value)=>p.locator(selector).first().fill(String(value));
const select=(selector,value)=>p.locator(selector).first().selectOption(value);
const choose=async id=>layer(id).locator('.body').first().click();
const editor=()=>p.locator('#editor[open]');
const zoomFit=async()=>{await click('#fit');await sleep(180)};
const tol=1e-8;
const near=(a,b,eps=tol)=>{assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=eps*Math.max(1,Math.abs(b)),a+' ≠ '+b+' (tol '+eps+')');return Math.abs(a-b)};
const vectorNear=(actual,expected,eps=tol)=>{assert.equal(actual.length,expected.length);return expected.map((x,i)=>near(actual[i],x,eps))};
function samples(n,expected,eps=tol){
 assert.equal(n.samples?.length,expected.length,JSON.stringify(n));
 expected.forEach((want,i)=>want===null?assert.equal(n.samples[i].value,null):near(n.samples[i].value,want,eps));
}
function expectEngine(n,re,precision){
 assert.ok(n.result,JSON.stringify(n));
 const r=n.result;
 assert.match(r.engine,re);assert.ok(r.version);
 if(precision)assert.equal(r.precision,precision);
 return r;
}
async function deadline(promise,ms,why){
 let t;
 try{return await Promise.race([promise,new Promise((_,bad)=>{t=setTimeout(()=>bad(Error(why)),ms)})])}
 finally{clearTimeout(t)}
}
async function eventually(fn,why,timeout=18000){
 const start=Date.now();let last;
 while(Date.now()-start<timeout){
  try{const v=await fn();if(v)return v}catch(e){last=e}
  await sleep(70);
 }
 throw Error(why+(last?' / '+last.message:''));
}
async function settled(id,accept=n=>n.result?.ok===true,timeout=23000){
 let last;
 try{return await eventually(async()=>{last=await node(id);return accept(last)&&last},'未等到结算 '+id,timeout)}
 catch(e){throw Error(e.message+' / '+JSON.stringify(last).slice(0,2000))}
}
async function stage(name){
 const path=name+'.png';
 await p.screenshot({path:join(evidence,path),animations:'disabled'});
 // Read the app's own in-memory counters. This does not call any math operation.
 const realtime=await p.evaluate(async()=> (await import('/engine.js')).engineEvidence());
 report.screens.push({group,path,time:time(),realtime});
 if(name==='A1-02-real-time-preview')assert.ok(realtime.calls.parse&&realtime.calls.compile&&realtime.calls.evaluate);
 if(name==='A2-04-product')assert.ok(realtime.calls.multiply);
}
async function start(port='0',extra={},dir=cwd){
 app=launch('server.mjs',{PORT:String(port),...extra},dir);
 app.stderr.on('data',f=>process.stderr.write(f));
 const lines=createInterface({input:app.stdout})[Symbol.asyncIterator]();
 const {value}=await deadline(lines.next(),10000,'loopback server startup timeout');
 const address=value?.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
 assert.ok(address,'server did not report its loopback address');
 url=address;
}
async function stop(child){
 if(!child||child.exitCode!==null||child.signalCode!==null)return;
 const closed=once(child,'exit');child.kill('SIGTERM');
 try{await deadline(closed,5000,'child stop timeout')}catch{child.kill('SIGKILL');await closed}
}
const freshBrowser=()=>chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:process.platform==='win32'?{channel:'msedge'}:{}),args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
async function boot(using=browser){
 const c=await using.newContext({viewport:{width:1560,height:960},locale:'zh-CN',acceptDownloads:true,serviceWorkers:'block'});
 await c.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin===new URL(url).origin)return r.continue();
  report.external.push({group,origin:u.origin});return r.abort();
 });
 const page=await c.newPage();
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>report.pageErrors.push({group,message:e.message}));
 page.on('response',async r=>{
  if(new URL(r.url()).pathname!=='/science/compute')return;
  const row={group,time:time(),http:r.status(),request:r.request().postDataJSON()};
  report.science.push(row);
  try{row.response=await r.json()}catch{row.cancelled=true}
 });
 await page.goto(url);
 await page.waitForFunction(()=>!!window.mathboard?.read);
 return [c,page];
}
async function reload(){
 await p.reload();await p.waitForFunction(()=>!!window.mathboard?.read);
}
async function saveReady(){await p.locator('#status[data-state=ok]').waitFor()}
async function title(label){await fill('#title',label);await p.locator('#title').press('Enter')}
async function reset(){await click('#new');await p.waitForFunction(()=>window.mathboard.read().nodes.length===0)}
async function finish(){
 try{await click('#accept',{timeout:12000});await editor().waitFor({state:'hidden',timeout:12000})}
 catch(e){throw Error('Editor rejected: '+await p.locator('#editErr').textContent()+' / '+e.message)}
}
async function create(type,at,configure){
 const old=new Set((await state()).nodes.map(n=>n.id));
 const pinned=p.locator('#tools [data-tool="'+type+'"]');
 if(await pinned.count())await pinned.first().click();
 else {await click('#moreTools');await fill('#toolSearch',type);await click('#pop [data-create-id="'+type+'"]:visible');}
 await p.waitForFunction(t=>document.querySelector('#board')?.dataset.tool===t,type);
 await p.locator('#board').click({position:{x:at[0],y:at[1]}});
 if(configure){await editor().waitFor();await configure();await finish()}
 const added=(await state()).nodes.filter(n=>!old.has(n.id));
 assert.equal(added.length,1,'expected a single new '+type);
 assert.equal(added[0].type,type);
 return added[0].id;
}
async function editOpen(id){
 await choose(id);
 const s=p.locator('#inspector #edit, #inspector [data-compute-edit]').first();
 if(await s.isVisible())await s.click();else await canvas(id).dblclick({position:{x:100,y:16}});
 await editor().waitFor();
}
async function edit(id,configure){await editOpen(id);await configure();await finish()}
async function pasteMatrix(rows){
 await p.getByText('批量粘贴表格',{exact:true}).click();await fill('#computePaste',rows.map(r=>r.join('\t')).join('\n'));
 await click('#computeApplyPaste');
 if(await p.locator('#computeDiscard').isVisible())await click('#computeDiscard');
}
const matrix=(at,rows)=>create('matrix',at,()=>pasteMatrix(rows));
const vector=(at,values)=>create('vector',at,()=>fill('#computeVector',values.join(', ')));
const scalar=(at,symbol,source)=>create('scalar',at,async()=>{await fill('#computeSymbol',symbol);await fill('#computeSource',source)});
const named=(at,symbol,source)=>create('function',at,async()=>{
 await fill('#computeSymbol',symbol);await fill('#computeParameter','x');await fill('#computeSource',source);await fill('#computeProbe',2)
});
async function bind(target,port,source){
 await choose(target);
 const sel='[data-bind-port="'+port+'"]';
 await p.locator(sel).waitFor();
 await select(sel,source+'.value');
 await p.waitForFunction(({target,port,source})=>window.mathboard.read().edges.some(e=>e.to===target+'.'+port&&e.from===source+'.value'),{target,port,source});
}
async function calc(at,operation,left,right){
 const id=await create('calculation',at,()=>select('#computeOperation',operation));
 await bind(id,'left',left);if(right)await bind(id,'right',right);return id;
}
async function science(at,operation,fields,extra){
 return create('science',at,async()=>{
  await select('#computeScience',operation);
  for(const [key,val] of Object.entries(fields)){
   if(key==='Precision')await select('#computePrecision',val);else await fill('#compute'+key,val);
  }
  if(extra)await extra();
 });
}
async function plot(at,sources,probe){
 return create('functionPlot',at,async()=>{
  for(const [i,expr] of sources.entries()){
   if(i)await click('#computeAddCurve');
   await fill('[data-curve-source="'+i+'"]',expr);
  }
  await fill('#computeProbe',probe);
 });
}
async function exportJSON(name){
 const file=join(evidence,name+'.json'),pending=p.waitForEvent('download');
 await click('#export');await (await pending).saveAs(file);
 return {file,scene:JSON.parse(await readFile(file,'utf8'))};
}
async function importFile(file){
 const old=(await state()).docId;
 await p.locator('#jsonFile').setInputFiles(file);
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,old);
 await p.locator('#toast').filter({hasText:'已导入独立副本'}).waitFor();
}
async function rpc(method,params={}){
 const id=++seq;
 mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
 const row=await deadline(rpcLines.next(),12000,'stdio MCP timeout '+method);
 assert.ok(!row.done,'MCP exited');
 const r=JSON.parse(row.value);assert.equal(r.id,id);assert.ok(!r.error,JSON.stringify(r.error));return r.result;
}
async function connect(){
 mcp=launch('mcp.mjs');
 mcp.stderr.on('data',f=>process.stderr.write(f));
 rpcLines=createInterface({input:mcp.stdout})[Symbol.asyncIterator]();
 const init=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'mathboard-acceptance',version:'1.2'}});
 assert.ok(init.capabilities.tools);
 const list=await rpc('tools/list');report.tools=list.tools;
 assert.ok(list.tools.some(t=>t.name==='get_state')&&list.tools.some(t=>t.name==='apply_ops'));
 await click('#aiTab');
 if(await p.locator('#aiConnect').isVisible())await p.locator('#aiConnect').click();
 await p.locator('#aiStatus[data-status=connected]').waitFor();
}
async function tool(name,args={},ok=true){
 if(name==='apply_ops'){
  const grant=p.locator('#aiGrantDocument');
  if(await grant.count()&&!(await p.locator('#aiWriteScope').textContent()).includes('已授权本板')){
   if(!(await grant.isVisible())){if(!(await p.locator('#right').isVisible()))await p.locator('#rightToggle').click();await p.locator('#aiTab').click();}
   p.once('dialog',d=>d.accept());
   await grant.click();
  }
 }
 const r=await rpc('tools/call',{name,arguments:args});
 const v=JSON.parse(r.content[0].text);
 report.rpc.push({group,time:time(),name,args,result:v});assert.equal(v.ok,ok,JSON.stringify(v).slice(0,800));assert.equal(r.isError,!ok);
 return v;
}
const get=ids=>tool('get_state',ids?{ids}:{});
async function patch(ops,ok=true,base=null){
 const current=base||await get();
 return tool('apply_ops',{docId:current.docId,baseRevision:current.revision,requestId:'v12-qa-'+(++seq),ops},ok);
}

async function quick(id,action){
 const before=await state();
 await choose(id);await click('[data-quick-math="'+action+'"]');
 const after=await state();
 const added=after.nodes.filter(n=>!before.nodes.some(old=>old.id===n.id));
 assert.equal(added.length,1,'快捷动作应只创建一个下游对象: '+action);
 assert.ok(after.edges.some(e=>e.from===id+'.value'&&e.to.startsWith(added[0].id+'.')),'快捷动作应绑定来源');
 return added[0].id;
}
const suites={};
suites.A1=async()=>{
 assert.equal((await state()).nodes.length,0);await stage('A1-01-blank');
 let scalarPreview,exactPreview;
 const a=await create('scalar',[250,170],async()=>{
  await fill('#computeSymbol','alpha');await fill('#computeSource','3^2+8');
  await p.locator('#preview').filter({hasText:'17'}).waitFor();
  scalarPreview=await p.locator('#preview').innerText();await stage('A1-02-real-time-preview');
 });
 const b=await science([690,170],'exact',{Source:'1/3+1/6'},async()=>{
   await p.locator('#preview').filter({hasText:/SymPy/i}).waitFor({timeout:15000});
   exactPreview=await p.locator('#preview').innerText();
   assert.equal(await p.locator('#preview [data-compute-value]').getAttribute('data-raw'),'1/2');await stage('A1-03-exact-preview');
 });
 const first=await node(a),second=await settled(b);
 assert.equal(first.value,17);assert.equal(second.value,'1/2');
 expectEngine(first,/math\.js/i,'approx');expectEngine(second,/sympy/i,'exact');
 assert.match(await canvas(a).innerText(),/17/);assert.match(await canvas(b).innerText(),/SymPy/i);
 for(const [n,text] of [[first,scalarPreview],[second,exactPreview]]){
  const badge=canvas(n.id).locator('[data-engine]').first();
  assert.ok(text.includes(n.result.engine+' '+n.result.version));
  assert.equal(await badge.getAttribute('data-engine'),n.result.engine);
  assert.equal(await badge.getAttribute('data-version'),n.result.version);
 }
 assert.equal(await canvas(b).locator('[data-compute-value]').getAttribute('data-raw'),'1/2');
 await zoomFit();await stage('A1-04-canvas');await saveReady();await reload();
 assert.equal((await node(a)).value,17);assert.equal((await settled(b)).value,'1/2');
 await connect();const m=await get([a,b]);
 for(const old of [first,second]){
  const via=nodeOf(m,old.id);
  assert.equal(via.value,old.value);
  for(const key of ['engine','version','type','precision'])assert.equal(via.result[key],old.result[key]);
 }
 await stage('A1-05-mcp-readback');
 check('预览、画布、数据库重开、真实 MCP 读回一致',{scalarPreview,exactPreview,visible:[first.result,second.result],mcpRevision:m.revision});
 await stop(mcp);await click('#propsTab');await saveReady();
 // The server is fully stopped before changing the interpreter. No requests or results are faked.
 const port=new URL(url).port;await stop(app);await start(port,{MB_PYTHON:join(cwd,'missing-interpreter-v12-qa')});
 await reload();
 const missing=await settled(b,n=>Boolean(n.error||n.result?.error));
 assert.match(await canvas(b).innerText(),/Python|不可用|未安装|未就绪|启动失败|环境|无法启动/i);
 assert.equal(missing.value,undefined);
 await edit(a,()=>fill('#computeSource','13+10'));
 assert.equal((await node(a)).value,23);
 await stage('A1-06-backend-unavailable');await saveReady();
 await stop(app);await start(port);await reload();
 const restored=await settled(b);
 assert.equal(restored.value,'1/2');assert.equal((await node(a)).value,23);
 await stage('A1-07-background-recovered');
 check('重启到不存在的解释器：Python 操作明示错误，浏览器可编辑；还原解释器后同源恢复',{actualError:missing.error??missing.result.error,liveEdit:23,after:restored.result});
};
suites.A2=async()=>{
 await stage('A2-01-blank');await title('向量方向 · 显式转置');
 const a=await matrix([215,150],[[1,2,3],[4,5,6]]);
 await stage('A2-02-matrix');
 const v=await vector([215,415],[1,0,-1]);
 await stage('A2-03-vector');
 const av=await calc([584,172],'multiply',a,v);
 const r=await node(av);
 assert.deepEqual(r.value,[-2,-2]);assert.deepEqual(r.result.shape,[2,1]);assert.equal(r.result.orientation,'column');
 expectEngine(r,/math\.js/i);await stage('A2-04-product');
 check('2×3 矩阵乘 3×1 列向量，结果为 2×1 列向量 (−2,−2)',r.result);
 const u=await vector([215,679],[1,2]);
 const ua=await create('calculation',[905,445],()=>select('#computeOperation','multiply'));
 await bind(ua,'left',u);
 await choose(ua);
 await select('[data-bind-port="right"]',a+'.value');
 await p.locator('#toast').filter({hasText:'维度不匹配'}).waitFor();
 const rejectText=await p.locator('#toast').textContent();
 const invalid=await node(ua);
 assert.ok(invalid.error);assert.equal(invalid.value,undefined);
 assert.ok(!(await state()).edges.some(e=>e.to===ua+'.right'),'维度错误的连线不得落库');
 await zoomFit();await stage('A2-05-no-implicit-transpose');
 const ut=await calc([548,654],'transpose',u);
 assert.deepEqual((await node(ut)).result.shape,[1,2]);
 await bind(ua,'left',ut);await bind(ua,'right',a);
 const row=await node(ua);
 assert.deepEqual(row.value,[9,12,15]);assert.deepEqual(row.result.shape,[1,3]);assert.equal(row.result.orientation,'row');
 await zoomFit();await stage('A2-06-explicit-transpose');
 await exportJSON('oriented-vectors');
 check('拒绝 2×1 左乘 2×3；显式转置得到 1×3 (9,12,15)',{rejected:rejectText,transpose:(await node(ut)).result,result:row.result});
 await reset();
 const x=await vector([204,145],[3,-2,1]),y=await vector([204,420],[-1,5,4]);
 const dot=await calc([565,145],'dot',x,y),outer=await calc([565,420],'outer',x,y);
 assert.equal((await node(dot)).value,-9);assert.deepEqual((await node(outer)).value,[[-3,15,12],[2,-10,-8],[-1,5,4]]);
 const plus=await calc([891,144],'add',x,y);
 assert.deepEqual((await node(plus)).value,[2,3,5]);
 const k=await scalar([202,686],'factor','-0.5'),scaled=await calc([895,418],'scale',k,y);
 assert.deepEqual((await node(scaled)).value,[.5,-2.5,-2]);
 await zoomFit();await stage('A2-07-vector-operations');
 check('明确点积、外积、向量加法和数乘',await allResults([dot,outer,plus,scaled]));
 await reset();
 const lhs=await matrix([245,172],[[1,2],[2,4]]),rhs=await vector([245,423],[3,6]);
 const singular=await calc([660,260],'solve',lhs,rhs);
 const err=await settled(singular,n=>Boolean(n.error));
 assert.match(err.error,/奇异|秩|唯一|singular/i);assert.equal(err.value,undefined);
 await stage('A2-08-singular');
 check('奇异系统拒绝冒充唯一解',{message:err.error,result:err.result});
 await edit(lhs,()=>pasteMatrix([[1,0],[0,1e-12]]));
 const ill=await settled(singular);
 assert.ok(ill.result.diagnostics.conditionNumber>1e10);
 assert.match(ill.result.diagnostics.warning,/病态/);
 assert.match(await canvas(singular).innerText(),/病态/);
 check('可解病态系统仍给出条件数与风险警告',ill.result);
 // Deterministic seed; independent test oracle is plain integer dot-products, never an app library.
 await reset();
 let seed=0x51ec84e;const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>8)%17-8;
 const rect=(m,n)=>Array.from({length:m},()=>Array.from({length:n},rand));
 const left=rect(4,5),right=rect(5,3);
 const want=left.map(row=>right[0].map((_,j)=>row.reduce((s,num,k)=>s+num*right[k][j],0)));
 const l=await matrix([221,196],left),q=await matrix([221,491],right),id=await calc([693,328],'multiply',l,q);
 const result=await node(id);
 assert.deepEqual(result.value,want);assert.deepEqual(result.result.shape,[4,3]);
 check('固定种子非方阵 4×5 × 5×3，逐元素独立核算',{seed:'0x51ec84e',left,right,expected:want,actual:result.result});
};
suites.A3=async()=>{
 await title('SymPy · 精确计算与符号运算');
 const half=await science([220,158],'exact',{Source:'1/3+1/6'});
 const determinant=await science([675,160],'symbolicDet',{RowsText:'a,b;c,d'});
 const derivative=await science([221,494],'differentiate',{Source:'x^3+2*x',Variable:'x'});
 assert.equal((await settled(half)).value,'1/2');
 const sym=(await settled(determinant)).value.replaceAll(/\s+/g,'');
 assert.ok(['a*d-b*c','-b*c+a*d','d*a-b*c','a*d-c*b'].includes(sym),sym);
 const d=(await settled(derivative)).value.replaceAll(/\s+/g,'').replaceAll('**','^');
 assert.ok(['3*x^2+2','2+3*x^2'].includes(d),d);
 for(const id of [half,determinant,derivative])expectEngine(await node(id),/sympy/i,'exact');
 await zoomFit();await stage('A3-01-sympy');
 check('SymPy 有理数、含符号行列式及求导',await allResults([half,determinant,derivative]));
 await exportJSON('exact-symbolic');
 await reset();
 await title('从解析式到导数，再到定积分');
 const original=await science([224,285],'exact',{Source:'x^3-2*x'});
 await settled(original);
 const dx=await quick(original,'differentiate');await settled(dx);
 const definite=await quick(dx,'integrate');
 near((await settled(definite)).value,-1);
 await edit(original,()=>fill('#computeSource','3*x^2+4*x'));
 near((await settled(definite)).value,7);
 await zoomFit();await stage('A3-01b-expression-chain');
 await exportJSON('linked-symbolic-and-integral');
 check('快捷操作串联精确式→求导→定积分，原式修改后下游 −1→7',await allResults([original,dx,definite]));
 await reset();
 const a=await matrix([205,140],[[2,1],[1,-1]]),b=await vector([206,405],[5,1]);
 const sol=await calc([603,221],'solve',a,b);
 const solution=await settled(sol);vectorNear(solution.value,[2,1]);
 const [x,y]=solution.value,residual=Math.hypot(2*x+y-5,x-y-1);
 near(residual,0);assert.match(JSON.stringify(solution.result.diagnostics),/residual|残差/i);
 await stage('A3-02-unique-solution');
 check('二元方程组解 (2,1)；重新代回原式核对残差',{expected:[2,1],residual,result:solution.result});
 await reset();
 await title('最小二乘与数值积分');
 const design=await matrix([208,160],[[1,0],[1,1],[1,2],[1,3]]),obs=await vector([213,481],[1,2,2,4]);
 const fit=await calc([615,165],'leastSquares',design,obs);
 const fitResult=await settled(fit);vectorNear(fitResult.value,[.9,.9]);expectEngine(fitResult,/numpy/i,'approx');
 const [c,h]=fitResult.value;
 const norm=Math.hypot(...[1,2,2,4].map((y,i)=>c+h*i-y));near(norm,Math.sqrt(.7));
 assert.match(JSON.stringify(fitResult.result.diagnostics),/residual|残差/i);
 const integral=await science([617,475],'integrate',{Source:'sin(x)',Variable:'x',Lower:'0',Upper:'pi'});
 const integralResult=await settled(integral);expectEngine(integralResult,/scipy/i,'approx');
 const error=near(integralResult.value,2);assert.match(JSON.stringify(integralResult.result.diagnostics),/error|误差/i);
 await zoomFit();await stage('A3-03-numpy-scipy');
 await exportJSON('least-squares-and-integral');
 check('非零残差最小二乘与 sin 数值积分',{independentResidualNorm:norm,integralAbsError:error,actual:[fitResult.result,integralResult.result]});
 await edit(integral,()=>fill('#computeSource','cos(x)'));
 near((await settled(integral)).value,0);
 await edit(obs,()=>fill('#computeVector','2,5,8,11'));
 vectorNear((await settled(fit)).value,[2,3]);
 await saveReady();await reload();await settled(fit);await settled(integral);
 await connect();const read=await get([fit,integral]);
 vectorNear(computed(read,fit),[2,3]);near(computed(read,integral),0);
 check('修改积分表达式及观测数据，重开后两后端经 MCP 读回',{fit:nodeOf(read,fit).result,integral:nodeOf(read,integral).result});
};

async function rejectEdit(id,field,value,pattern){
 const before=(await state()).nodes;
 await editOpen(id);await fill(field,value);
 if(await p.locator('#accept').isEnabled())await click('#accept');
 await p.locator('#editErr').filter({hasText:pattern}).waitFor();
 const message=await p.locator('#editErr').innerText();
 await click('#cancel');assert.deepEqual((await state()).nodes,before);return message;
}
suites.A4=async()=>{
 await title('复合函数与参数矩阵');
 const param=await scalar([204,150],'p','2'),f=await named([204,410],'f','p*x^2');
 const g=await named([585,145],'g','f(x)+1'),chart=await plot([626,470],['g(x)'],2);
 const m=await matrix([202,680],[['p',1],[0,'p+1']]);
 samples(await node(g),[9]);samples(await node(chart),[9]);assert.deepEqual((await node(m)).value,[[2,1],[0,3]]);
 await zoomFit();await stage('A4-01-composition');
 await edit(param,()=>fill('#computeSource','3'));
 samples(await node(g),[13]);samples(await node(chart),[13]);assert.deepEqual((await node(m)).value,[[3,1],[0,4]]);
 check('p=2→3，复合函数 g(2) 及图像采样 9→13，参数同时驱动矩阵',await allResults([param,g,chart,m]));
 await edit(f,()=>fill('#computeSymbol','squareTerm'));
 await edit(param,()=>fill('#computeSymbol','gain'));
 const afterRename=await snap();
 samples(nodeOf(afterRename,g),[13]);samples(nodeOf(afterRename,chart),[13]);
 assert.match(nodeOf(afterRename,g).source,/squareTerm/);
 assert.match(nodeOf(afterRename,f).source,/gain/);
 assert.deepEqual(nodeOf(afterRename,m).value,[[3,1],[0,4]]);
 await stage('A4-02-renamed');await exportJSON('function-composition');
 const cyclic=await rejectEdit(f,'#computeSource','g(x)+2',/循环|成环/);
 const duplicate=await rejectEdit(param,'#computeSymbol','g',/重复|唯一|重名|占用|冲突|已被|同名|已使用/);
 check('重命名保留引用，循环及跨类型重名被阻断',{afterRename:afterRename.dependencies,cyclic,duplicate});
 await reset();
 const v=await scalar([202,149],'coeff','2');
 const namedFn=await named([214,390],'term','coeff*x');
 const graph=await quick(namedFn,'functionPlot');
 samples(await node(graph),[4]);
 await edit(namedFn,()=>fill('#computeSymbol','product'));
 samples(await node(graph),[4]);
 await choose(v);await p.keyboard.press('Control+a');await p.keyboard.press('Control+d');
 const copies=(await state()).nodes.filter(n=>![v,namedFn,graph].includes(n.id));
 assert.equal(copies.length,3);
 const dupParam=copies.find(n=>n.type==='scalar'),dupPlot=copies.find(n=>n.type==='functionPlot');
 await edit(dupParam.id,()=>fill('#computeSource','7'));
 samples(await node(graph),[4]);samples(await node(dupPlot.id),[14]);
 await choose(v);p.once('dialog',d=>d.accept());await p.keyboard.press('Delete');
 await p.waitForFunction(id=>!window.mathboard.read().nodes.some(n=>n.id===id),v);
 const restoredName=await scalar([740,176],'coeff','9');
 assert.notEqual(restoredName,v);
 assert.ok((await node(namedFn)).error,'同名替代参数不得悄悄接管被删除的引用');
 await saveReady();await reload();
 assert.ok((await node(namedFn)).error);samples(await node(dupPlot.id),[14]);
 check('快速创建函数图；复制一组对象后编辑副本不影响原件；删除来源、同名新建、重开仍不自动改绑',{orphan:(await node(namedFn)).error,copy:(await node(dupPlot.id)).samples});
 await reset();
 const tan=await plot([326,280],['tan(x)'],Math.PI/2);
 samples(await node(tan),[null]);
 const svg=canvas(tan).locator('svg[data-plot="function"]');
 const span=Number(await svg.getAttribute('data-span'));
 const path=await svg.locator('[data-curve="fn"]').getAttribute('d');
 assert.ok(span>=1&&span<50,'纵轴动态范围应有限且可读 '+span);
 assert.doesNotMatch(path,/NaN|Infinity/);assert.ok((path.match(/M/g)||[]).length>=3,'不可连续跨越多个渐近线');
 assert.match(await canvas(tan).innerText(),/未定义|无定义|不可取/);
 await zoomFit();await stage('A4-03-tan-undefined');
 const neighbours=[];
 for(const shift of [-1e-6,1e-6]){
  const x=Math.PI/2+shift;
  await edit(tan,()=>fill('#computeProbe',x));const n=await node(tan);
  samples(n,[Math.tan(x)]);neighbours.push(n.samples[0]);
  assert.equal(Number(await svg.getAttribute('data-span')),span);
 }
 await stage('A4-04-tan-nearby');
 check('tan(π/2) 未定义；两侧 ±10⁻⁶ 有限且不拉伸纵轴',{span,subpaths:path.match(/M/g).length,neighbours});
 await reset();
 const others=await plot([345,292],['sqrt(x)','ln(x)','1/x','2x'],4);
 const cases=[];
 for(const [probe,values] of [[4,[2,Math.log(4),.25,8]],[0,[0,null,null,0]],[-2,[null,null,-.5,-4]]]){
  if(probe!==4)await edit(others,()=>fill('#computeProbe',probe));
  const n=await node(others);samples(n,values);cases.push({probe,actual:n.samples,values});
 }
 await zoomFit();await stage('A4-05-domain');check('平方根、自然对数、倒数及隐式乘法的定义域',cases);
};
async function delayedSolve(solveId,vectorId,change,undo){
 const base=await state();
 const delayedRevision=base.revision+1;
 let intercept,finishWait,release;
 const wait=new Promise(r=>release=r),completed=new Promise(r=>finishWait=r);
 const rule='**/science/compute';
 const handler=async route=>{
  const req=route.request().postDataJSON();
  if(intercept||req.operation!=='solve'||req.revision!==delayedRevision)return route.continue();
  intercept={request:req,received:time()};
  try{
   const actual=await route.fetch();
   intercept.delayedResponse=await actual.json();
   intercept.ready=Date.now();
   await wait;intercept.heldMs=Date.now()-intercept.ready;
   try{await route.fulfill({response:actual});intercept.returned=true}
   catch(e){intercept.cancelledByClient=e.message.slice(0,140)}
  }catch(e){intercept.error=e.message}
  finally{finishWait()}
 };
 await p.route(rule,handler);
 try{
  await edit(vectorId,()=>fill('#computeVector',change));
  await eventually(()=>intercept?.ready,'旧请求未实际进入/未完成后端',22000);
  assert.equal(intercept.delayedResponse.ok,true);
  if(undo)await click('#undo');else await edit(vectorId,()=>fill('#computeVector','13,2'));
  const latest=await settled(solveId);
  vectorNear(latest.value,[5,3]);
  assert.notDeepEqual(intercept.delayedResponse.value,latest.value);
  assert.ok(latest.result.revision>delayedRevision,'后发修订应更新');
  release();await deadline(completed,3500,'旧请求未被释放');
  await sleep(500);vectorNear((await node(solveId)).value,[5,3]);
  check(undo?'延迟旧请求后撤销，旧结果不能回写':'真实后端旧响应晚到，最新编辑不被覆盖',{intercept,latest:latest.result,final:(await node(solveId)).result});
 }finally{release();await p.unroute(rule,handler)}
}
suites.A5=async()=>{
 await title('同一对来源 · 乘法与投影');
 const a=await matrix([200,155],[[1,2],[3,4]]),v=await vector([202,445],[2,-1]);
 const product=await calc([619,146],'multiply',a,v);
 const projection=await create('vectorPlot',[637,501],async()=>{});
 await bind(projection,'vector',v);await bind(projection,'matrix',a);
 async function verify(expected){
  const s=await snap();
  assert.deepEqual(computed(s,product),expected);assert.deepEqual(computed(s,projection),expected);
  for(const source of [a,v])assert.equal(s.edges.filter(e=>e.from===source+'.value').length,2);
  assert.equal(s.nodes.length,4,'复用现有对象，不能复制来源');
  return {expected,actual:computed(s,projection),edges:s.edges};
 }
 const changes=[await verify([0,2])];await zoomFit();await stage('A5-01-linked');
 await edit(a,()=>pasteMatrix([[3,1],[0,-1]]));changes.push(await verify([5,1]));
 await stage('A5-02-matrix-edited');
 await edit(v,()=>fill('#computeVector','1,3'));changes.push(await verify([6,-3]));
 await stage('A5-03-vector-edited');
 await exportJSON('shared-vector-plot');
 check('矩阵与向量各有两条绑定，分别改动任一源，同步更新乘法和投影图',changes);
 await reset();
 const coeff=await matrix([211,151],[[2,1],[1,-1]]),rhs=await vector([214,446],[5,1]);
 const s=await calc([642,272],'solve',coeff,rhs);vectorNear((await settled(s)).value,[2,1]);
 await delayedSolve(s,rhs,'8,1',false);await delayedSolve(s,rhs,'14,1',true);
 await zoomFit();await stage('A5-04-latest-revision');
};
async function closeSummary(){
 if(await p.locator('#migrationDialog[open]').isVisible())await p.keyboard.press('Escape');
}
function checkPreserved(before,after){
 assert.notEqual(after.docId,before.docId);assert.equal(after.schemaVersion,2);
 for(const n of before.nodes){
  const next=nodeOf(after,n.id);
  for(const k of ['id','type','x','y','name','hidden','locked','group','color','latex','initial','time','step','speed','text'])
    if(Object.hasOwn(n,k))assert.deepEqual(next[k],n[k],n.id+'.'+k);
 }
}
suites.A6=async()=>{
 for(const key of ['linear','rc']){
  const path=resolve(cwd,'../examples/'+key+'.json');
  const original=JSON.parse(await readFile(path,'utf8'));assert.equal(original.schemaVersion,1);
  await importFile(path);await closeSummary();
  const after=await state();checkPreserved(original,after);assert.deepEqual(after.edges,original.edges);
  await zoomFit();
  if(key==='linear'){
   const plot=after.nodes.find(n=>n.type==='vectorPlot');
   const actual=await node(plot.id);assert.deepEqual(actual.value,[4,5]);
   assert.equal(actual.matrixId,after.nodes.find(n=>n.type==='matrix').id);
   check('1.1 线性示例导入独立副本：位置、原矩阵绑定和值保留',{before:original.docId,after:after.docId,actual:actual.result});
  }else{
   const rc=after.nodes.find(n=>n.type==='rc'),el=canvas(rc.id);
   assert.equal(Number(await el.locator('[data-read=a]').innerText()),1);
   assert.equal(Number(await el.locator('[data-read=b]').innerText()),0);
   const play=el.locator('[data-rc=play]');
   await play.click();await eventually(async()=>Number(await el.locator('[data-read=clock]').innerText())>.07,'RC 未步进');
   await play.click();
   const at=Number(await el.locator('[data-read=clock]').innerText()),a=Number(await el.locator('[data-read=a]').innerText()),b=Number(await el.locator('[data-read=b]').innerText());
   near(a,(Math.exp(-at)+Math.exp(-3*at))/2,.0012);near(b,(Math.exp(-at)-Math.exp(-3*at))/2,.0012);
   check('1.1 RC 保留初态、布局；播放并暂停，以毫秒读数复算（显示精度容差 0.0012）',{at,a,b});
  }
  await stage('A6-0'+(key==='linear'?1:2)+'-v11-'+key);
 }
 const oldFile=join(cwd,'tests/fixtures/v11-migration.json'),old=JSON.parse(await readFile(oldFile,'utf8'));
 await importFile(oldFile);await closeSummary();const migrated=await state();
 checkPreserved(old,migrated);assert.deepEqual(migrated.viewport,old.viewport);
 const after=await snap();
 assert.deepEqual(computed(after,'rowProduct'),[9,12,15]);assert.deepEqual(nodeOf(after,'rowProduct').result.shape,[1,3]);
 assert.equal(computed(after,'inner'),12);assert.equal(computed(after,'log'),2);assert.equal(computed(after,'natural'),1);
 assert.equal(computed(after,'sum'),3);samples(nodeOf(after,'curve'),[4]);
 assert.ok(after.edges.some(e=>e.from==='log.value'&&e.to==='sum.cost'));
 assert.ok(after.nodes.some(n=>n.operation==='transpose'));
 assert.equal(nodeOf(after,'inner').operation,'dot');assert.ok(nodeOf(after,'matrixA').locked);
 assert.ok(await canvas('formula').locator('.katex').count()>0);
 await writeJSON('migrated-snapshot-v12',after);
 await click('#docs');await click('[data-act=showMigration]');
 const summary=await p.locator('#migrationDetails').innerText();assert.match(summary,/转置|行向量/);
 await stage('A6-03-migration-summary');await closeSummary();await zoomFit();
 await stage('A6-04-old-document');const saved=await exportJSON('migrated-editable-v12');
 check('自建 1.1 旧稿保留坐标、标识、锁、LaTeX、旧对数语义、绑定、旧曲线、显式转置及点积',{summary,types:after.nodes.map(n=>[n.id,n.operation??n.type,n.value])});
 const before=await state();
 await p.locator('#jsonFile').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{"schemaVersion":1, "nodes":[')});
 await p.locator('#toast').filter({hasText:'导入失败'}).waitFor();
 assert.deepEqual(await state(),before);await stage('A6-05-invalid-import');
 check('导入损坏文件后，原文档包括选择和修订逐字段不变');
 const source=p,secondBrowser=await freshBrowser();
 const [fresh,other]=await boot(secondBrowser);p=other;
 try{
  await importFile(saved.file);await closeSummary();
  const reopened=await state();checkPreserved(saved.scene,reopened);
  assert.deepEqual(reopened.nodes,saved.scene.nodes);assert.deepEqual(reopened.edges,saved.scene.edges);
  await edit('u',()=>fill('#computeVector','2,1'));
  assert.deepEqual((await node('rowProduct')).value,[6,9,12]);assert.equal((await node('inner')).value,3);
  await edit('log',()=>fill('#computeSource','log(1000)'));
  near((await node('sum')).value,4);samples(await node('curve'),[5]);
  await stage('A6-06-fresh-profile-edit');
  check('导出后用独立 Chromium 进程及新存储上下文重开并修改；下游绑定仍有效',await allResults(['rowProduct','inner','sum','curve']));
 }finally{await fresh.close();await secondBrowser.close();p=source}
};
suites.A7=async()=>{
 const param=await scalar([240,165],'bias','3');
 await choose(param);await connect();
 const before=await get();
 assert.deepEqual(before.selection,[param]);
 assert.ok(before.computeSupport.types.includes('function')&&before.computeSupport.types.includes('science'));
 assert.ok(before.computeSupport.operations.includes('solve')&&before.computeSupport.scienceOperations.includes('integrate'));
 const pos=nodeOf(before,param);
 const receipt=await patch([
  {op:'create',type:'scalar',id:'doubleBias',symbol:'twice',source:'input*2',x:pos.x+390,y:pos.y},
  {op:'connect',id:'biasLink',kind:'data',from:param+'.value',to:'doubleBias.input'},
  {op:'update',id:param,changes:{source:'7'}}
 ],true,before);
 const changed=await get();assert.equal(computed(changed,param),7);assert.equal(computed(changed,'doubleBias'),14);
 assert.ok(changed.edges.some(e=>e.id==='biasLink'&&e.from===param+'.value'&&e.to==='doubleBias.input'));
 await zoomFit();await stage('A7-01-stdio-batch');
 const stale=await patch([{op:'update',id:param,changes:{source:'31'}}],false,before);
 assert.match(stale.error,/修订|版本/);assert.equal((await node(param)).value,7);
 await click('#undo');const undone=await get();
 assert.equal(computed(undone,param),3);assert.equal(undone.nodes.length,1);assert.equal(undone.edges.length,0);
 await stage('A7-02-undo');
 check('独立 stdio 进程读选区，同批创建、绑定、更新，读回 14；拒绝旧修订，用户一次撤销整批',{selection:before.selection,receipt,stale:stale.error,restoredRevision:undone.revision});
 await click('#propsTab');await layer(param).locator('.lock').click();
 const locked=await get();assert.equal(nodeOf(locked,param).locked,true);
 const rejected=await patch([{op:'update',id:param,changes:{source:'99'}}],false,locked);
 assert.match(rejected.error,/锁/);const unchanged=await get();assert.equal(unchanged.revision,locked.revision);assert.equal(computed(unchanged,param),3);
 check('锁定源后真实 MCP 修改被阻断，无额外修订',{error:rejected.error,revision:unchanged.revision});
};
suites.A8=async()=>{
 await title('梯度核验 · 点 (2, 3)');
 const options={Source:'x^2+3*x*y+y^2',Variables:'x,y',Point:'2,3'};
 const g=await science([242,156],'gradient',options);
 const initial=await settled(g,n=>Boolean(n.result||n.error),105000);
 if(initial.error){
  assert.match(initial.error,/PyTorch|torch|扩展/i);await stage('A8-01-optional-unavailable');
  const value=await scalar([641,157],'ordinary','10/2');
  assert.equal((await node(value)).value,5);
  check('基础环境没有 PyTorch：明示缺包且普通计算可用',{message:initial.error});
  await choose(value);await p.keyboard.press('Delete');
  if(!process.env.MB_TORCH_PYTHON){report.optionalTorch='未验证：未提供带 PyTorch 的解释器';return}
  await saveReady();const port=new URL(url).port;await stop(app);await start(port,{MB_PYTHON:process.env.MB_TORCH_PYTHON});await reload();
 }else report.optionalAbsent='未验证：基础环境已经包含 PyTorch';
 const testCases=[
  {source:options.Source,point:[2,3],fn:(x,y)=>x*x+3*x*y+y*y,want:[13,12]},
  {source:'sin(x)*y+x*y^2',point:[-.5,1.25],fn:(x,y)=>Math.sin(x)*y+x*y*y,
   want:[Math.cos(-.5)*1.25+1.25**2,Math.sin(-.5)+2*(-.5)*1.25]}
 ];
 for(const [index,c] of testCases.entries()){
  if(index){
   await reset();
   await title('梯度核验 · 点 (−0.5, 1.25)');
   await science([238,162],'gradient',{...options,Source:c.source,Point:c.point.join(',')});
  }
  const row=(await state()).nodes.find(n=>n.operation==='gradient');
  const grad=await settled(row.id,n=>Boolean(n.result||n.error),105000);
  expectEngine(grad,/pytorch/i,'approx');vectorNear(grad.value,c.want);
  const partial=[];
  for(const [j,variable] of ['x','y'].entries()){
   const derivative=await science([229+413*j,508],'differentiate',{Precision:'approx',Source:c.source,Variable:variable,Variables:'x,y',Point:c.point.join(',')});
   const r=await settled(derivative);expectEngine(r,/sympy/i,'approx');partial.push(r.value);
  }
  const [x,y]=c.point,h=1e-5;
  const difference=[(c.fn(x+h,y)-c.fn(x-h,y))/(2*h),(c.fn(x,y+h)-c.fn(x,y-h))/(2*h)];
  const actual=(await settled(row.id)).value;
  const sympyError=vectorNear(actual,partial,1e-10),fdError=vectorNear(actual,difference,1e-7);
  check('PyTorch CPU 原图 + SymPy 两偏导代入 + 独立中心差分 '+(index+1),{source:c.source,point:c.point,expected:c.want,torch:grad.result,partial,difference,h,precision:'float64',sympyError,fdError,fdTolerance:1e-7});
  await zoomFit();await stage('A8-0'+(index+2)+'-autograd');await exportJSON('gradient-'+(index+1));
 }
 report.optionalTorch='通过：实测两组 CPU 自动微分与两种独立校核';
};
suites.A9=async()=>{
 temp=await mkdtemp(join(tmpdir(),'MathBoard 空格 无示例 '));
 const dir=join(temp,'app');await mkdir(dir);
 for(const file of (await readdir(cwd)).filter(f=>f.endsWith('.mjs')||f==='package.json'))await copyFile(join(cwd,file),join(dir,file));
 for(const name of ['public','node_modules','python'])await symlink(join(cwd,name),join(dir,name),'junction');
 const port=new URL(url).port;await stop(app);await start(port,{},dir);
 await reload();
 assert.equal((await fetch(url+'examples/linear.json')).status,404);
 const a=await scalar([246,168],'distance','sqrt(3^2+4^2)');
 await saveReady();await stop(app);await start(port,{},dir);await reload();
 assert.equal((await node(a)).value,5);await edit(a,()=>fill('#computeSource','sqrt(5^2+12^2)'));
 assert.equal((await node(a)).value,13);
 await click('#docs');await click('[data-act=examples]');await click('[data-example=linear]');
 await p.locator('#toast').filter({hasText:/不存在|未找到|无法|未提供|缺少/}).waitFor();
 assert.equal((await node(a)).value,13);await stage('A9-01-no-examples');
 check('中文空格临时目录无示例，禁外网重启后可恢复和编辑；示例缺失不损坏画布',{dependencies:'Public assets and node_modules linked, not a clean dependency install',old:5,edited:13,sampleHttp:404});
};

try{
 browser=await freshBrowser();
 report.browser=browser.version();
 for(const [name,body] of Object.entries(suites)){
  if(requested&&!requested.includes(name))continue;
  group=name;console.log('RUN',name);
  const run=report.suites[name]={started:time()},count=report.pageErrors.length;
  try{
    await start();[ctx,p]=await boot();
    await body();
    assert.equal(report.pageErrors.length,count,JSON.stringify(report.pageErrors.slice(count)));
    assert.equal(report.external.length,0,'unexpected remote request');
    run.status=name==='A8'&&report.optionalTorch?.startsWith('未验证')?'partial':'passed';
  }catch(e){
    run.status='failed';run.error=e.stack;console.error(name,e.stack);
    if(p&&!p.isClosed())await stage(name+'-failure').catch(()=>{});
    report.failures.push({group,message:e.message});process.exitCode=1;
  }finally{
    run.ended=time();
    await ctx?.close();await stop(mcp);await stop(app);
    if(temp){await rm(temp,{recursive:true,force:true});temp=null}
    await writeJSON('result',report);
  }
 }
 assert.ok(Object.keys(report.suites).length,'no suites selected');
 report.status=report.failures.length?'failed':Object.values(report.suites).some(s=>s.status==='partial')?'partial':'passed';
}catch(e){report.status='failed';report.failures.push({group:'runner',message:e.stack});console.error(e.stack);process.exitCode=1}
finally{
 await browser?.close();report.ended=time();await writeJSON('result',report);console.log('END',report.status,report.ended);
}
