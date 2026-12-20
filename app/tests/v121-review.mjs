/**
 * MathBoard 1.2.1: independent browser/MCP recheck for the third-party findings.
 * From app: MB_PYTHON=<absolute> CHROMIUM_PATH=<absolute> node tests/v121-review.mjs
 * Against unchanged 1.2: MB_REVIEW_MODE=baseline MB_REVIEW_APP=<absolute path to old app>.
 * Optional: MB_SUITES=T1,T2,T3 MB_TORCH_PYTHON=<absolute> (three new app processes).
 * The expected values below are independent of the app. Browser access to
 * window.mathboard is only for read-only observations, never test input.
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

const cwd=process.env.MB_REVIEW_APP||fileURLToPath(new URL('../',import.meta.url));
const evidence=resolve(cwd,process.env.MB_ACCEPTANCE_DIR||'../evidence/review-121');
await mkdir(evidence,{recursive:true});
const profile='m121-review-'+process.pid+'-'+Date.now();
const env=(extra={})=>({...process.env,MATHBOARD_PROFILE:profile,MB_MANAGED:'0',...extra});
const launch=(file,extra={},dir=cwd)=>spawn(process.execPath,[file],{cwd:dir,env:env(extra),stdio:['pipe','pipe','pipe']});
const time=()=>new Date().toISOString();
const report={scope:'Chromium clean private profiles; browser requests outside local origin blocked; actual loopback + separate stdio MCP. Not live model dialogue. A9 here covers restart without example files; install/platform verification is separate.',started:time(),platform:platform()+' '+release()+' '+arch(),node:process.version,assertions:[],suites:{},screens:[],rpc:[],science:[],failures:[],pageErrors:[],external:[]};
let app,browser,ctx,p,url,mcp,rpcLines,seq=0,group='',temp;
const writeJSON=(name,value)=>writeFile(join(evidence,name+'.json'),JSON.stringify(value,null,2)+'\n');
const check=(name,details=true)=>{report.assertions.push({group,time:time(),name,details});console.log('PASS',group,name)};
const requested=(process.env.MB_SUITES|| (process.env.MB_REVIEW_MODE==='baseline'?'P1':'P1,P1GRAPH,P1EXACT,COMPAT')).split(',').map(k=>k.trim());
const nodeOf=(snapshot,id)=>{const n=snapshot.nodes.find(n=>n.id===id);assert.ok(n,'missing node '+id);return n};
const computed=(snapshot,id)=>nodeOf(snapshot,id).value;
const state=()=>p.evaluate(()=>window.mathboard.read());
const snap=ids=>p.evaluate(q=>window.mathboard.state(q),ids?{ids}:{});
const node=async id=>nodeOf(await snap([id]),id);
const allResults=async ids=>(await snap(ids)).nodes.map(n=>({id:n.id,operation:n.operation,result:n.result,samples:n.samples,error:n.error}));
const canvas=id=>p.locator('.node[data-id="'+id+'"]');
const layer=id=>p.locator('[data-layer="'+id+'"]');
const click=(selector,options)=>p.locator(selector).first().click(options);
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
 page.setDefaultTimeout(6500);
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
 try{await click('#accept',{timeout:3000});await editor().waitFor({state:'hidden',timeout:2600})}
 catch(e){throw Error('Editor rejected: '+await p.locator('#editErr').textContent()+' / '+e.message)}
}
async function create(type,at,configure){
 const old=new Set((await state()).nodes.map(n=>n.id));
 await click('#tools [data-tool="'+type+'"]');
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
 await click('#aiTab');await click('#aiConnect');await p.locator('#aiStatus[data-status=connected]').waitFor();
}
async function tool(name,args={},ok=true){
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
const mode=process.env.MB_REVIEW_MODE||'patched';
assert.ok(['baseline','patched'].includes(mode));
const cases=[
 {source:'abs(x)',x:0,code:'NONSMOOTH'},
 {source:'sqrt(x^2)',x:0,code:'NONSMOOTH',old:0},
 {source:'sqrt((x-1)^2)',x:1,code:'NONSMOOTH',old:0},
 {source:'sqrt((x-1)^2)',x:0.875,want:-1},
 {source:'sqrt((x-1)^2)',x:1.125,want:1},
 {source:'sqrt(x^4)',x:0,want:0},
 {source:'abs(x^3)',x:0,want:0},
 {source:'((x^2-1)/(x-1))',x:1,code:'DOMAIN',old:1},
 {source:'ln(x)',x:0,code:'DOMAIN'},
 {source:'x/(x-1)-1/(x-1)',x:1,code:'DOMAIN',old:0},
 {source:'sqrt(x)',x:0,code:'NONSMOOTH'},
 {source:'x^3+x^2+x',x:0,want:1}
];
const resultFor=async(id)=>settled(id,n=>!!n.result||!!n.error&&!n.pending,105000);
async function sameOutcome(id,expected){
 const n=await settled(id,n=>/sympy/i.test(n.result?.engine??''));
 const r=n.result;
 if(Object.hasOwn(expected,'want')){
  const v=expected.want;
  assert.equal(r.ok,true,JSON.stringify(r));near(n.value,v,1e-10);near(r.value,v,1e-10);
 }else{
  assert.equal(r.ok,false,JSON.stringify(r));
  assert.equal(r.error.code,expected.code,JSON.stringify(r));
  assert.equal(Object.hasOwn(n,'value'),false);
  assert.equal(Object.hasOwn(r,'value'),false);
 }
 return n;
}
const suites={};
suites.P1=async()=>{
 await title('导数与定义域 · '+mode);
 const activeCases=mode==='baseline'?cases.slice(0,6):cases;
 const ids=[];
 const initialCases=activeCases.slice(0,4);
 for(const [i,c] of initialCases.entries()){
  const id=await science([225+460*(i%2),165+290*Math.floor(i/2)],'differentiate',
   {Precision:'approx',Source:c.source,Variable:'x',Variables:'x',Point:c.x});
  ids.push(id);
  const n=await sameOutcome(id,mode==='baseline'&&Object.hasOwn(c,'old')?{want:c.old}:c);
  check(c.source+' @ '+c.x,n.result);
 }
 await zoomFit();await stage(mode+'-folds');
 await saveReady();await reload();
 await connect();
 for(const [i,c] of initialCases.entries()){
  const id=ids[i];
  const n=await sameOutcome(id,mode==='baseline'&&Object.hasOwn(c,'old')?{want:c.old}:c);
  const actual=nodeOf(await get([id]),id);
  assert.deepEqual(actual.result,n.result);
  assert.equal(actual.value,n.value);
 }
 check('同一浏览器保存并重开，真实 stdio MCP 与画布一致');
 await click('#propsTab');
 const {file:exported}=await exportJSON(mode+'-folds');
 // Import in a truly new Chromium process, not a second tab sharing storage.
 const fresh=await freshBrowser();
 let freshCtx;
 try {
  const main=[ctx,p];[freshCtx,p]=await boot(fresh);
  assert.equal((await state()).nodes.length,0);await importFile(exported);
  for(const [i,c] of initialCases.entries())await sameOutcome(ids[i],mode==='baseline'&&Object.hasOwn(c,'old')?{want:c.old}:c);
  await zoomFit();await stage(mode+'-fresh-import');
  [ctx,p]=main;
 } finally {await freshCtx?.close();await fresh.close()}
 check('从导出文件导入到独立 Chromium 进程，结果同预期');
 for(const [i,c] of activeCases.slice(4).entries()){
  if(i%4===0){await reset();await title('定义域与可微性验证');}
  const id=await science([225+450*(i%2),162+295*Math.floor((i%4)/2)],'differentiate',
   {Precision:'approx',Source:c.source,Variable:'x',Variables:'x',Point:c.x});
  const n=await sameOutcome(id,mode==='baseline'&&Object.hasOwn(c,'old')?{want:c.old}:c);
  check(c.source+' @ '+c.x,n.result);
  if(i%4===3||i===activeCases.length-5){await zoomFit();await stage(mode+'-domains-'+i);}
 }
};
suites.P1GRAPH=async()=>{
 await title('输入变化时不传播旧导数');
 const d=await science([225,160],'differentiate',{Precision:'approx',Source:'sqrt((x-1)^2)',Variable:'x',Variables:'x',Point:'0'});
 const v=await vector([640,165],[3,4]);const scale=await calc([220,493],'scale',d,v);
 assert.deepEqual((await settled(scale)).value,[-3,-4]);
 await edit(d,()=>fill('#computePoint',1));
 const error=await sameOutcome(d,{code:'NONSMOOTH'});
 const blocked=await settled(scale,n=>!!n.error&&!n.pending);
 assert.match(blocked.error,/上游|未就绪/);assert.equal(Object.hasOwn(blocked,'value'),false);
 await saveReady();await reload();await sameOutcome(d,{code:'NONSMOOTH'});
 const blocked2=await settled(scale,n=>!!n.error&&!n.pending);
 assert.equal(Object.hasOwn(blocked2,'value'),false);
 await connect();const mcpState=await get([d,scale]);
 const derivative=nodeOf(mcpState,d),dependent=nodeOf(mcpState,scale);
 assert.equal(derivative.result.error.code,error.result.error.code);assert.equal(Object.hasOwn(dependent,'value'),false);
 await stage('patched-blocked-dependency');
 await click('#propsTab');
 await edit(d,()=>fill('#computePoint',2));
 assert.deepEqual((await settled(scale)).value,[3,4]);
 await click('#undo');await sameOutcome(d,{code:'NONSMOOTH'});
 assert.equal(Object.hasOwn(await settled(scale,n=>!!n.error&&!n.pending),'value'),false);
 check('(-3,-4)→折点拒绝→(3,4)→撤销；下游重开后仍无成功旧值', {id:d,error:error.result,blocked:blocked.error});
};
suites.P1EXACT=async()=>{
 await title('精确模式同样验证点处可微性');
 const cusp=await science([225,155],'differentiate',{Precision:'exact',Source:'sqrt((x-1)^2)',Variable:'x',Variables:'x',Point:'1'});
 const rejected=await sameOutcome(cusp,{code:'NONSMOOTH'});
 assert.equal(rejected.result.precision,'exact');
 const smooth=await science([645,155],'differentiate',{Precision:'exact',Source:'x^2',Variable:'x',Variables:'x',Point:'1/3'});
 const exactThird=expectEngine(await settled(smooth),/sympy/i,'exact');
 assert.equal(exactThird.value,'2/3');await stage('patched-exact-point');
 check('保留精确坐标 1/3，输出 2/3；精确折点不给出成功值',{rejected:rejected.result,exactThird});
 await reset();await title('精确表达式与定义域');
 const src=await science([224,147],'exact',{Source:'(x^2-1)/(x-1)'});
 await settled(src);
 const point=await science([665,153],'differentiate',{Precision:'approx',Source:'0',Variable:'x',Variables:'x',Point:'1'});
 await bind(point,'source',src);
 const upstream=await settled(src);
 assert.equal(upstream.result.diagnostics?.domainPreserved,true);
 assert.equal(upstream.result.diagnostics?.reusable,true);
 const hole=await sameOutcome(point,{code:'DOMAIN'});
 await edit(point,()=>fill('#computePoint',2));
 await sameOutcome(point,{want:1});
 // Formal exact calculus remains useful outside exclusions: do not require a
 // specific CAS formatting or expose unsupported internal ASTs to the UI.
 const conditional=await science([225,440],'differentiate',{Source:'ln(x)',Variable:'x'});
 const formalConditional=expectEngine(await settled(conditional),/sympy/i,'exact');
 assert.equal(formalConditional.diagnostics.reusable,false);
 assert.ok(formalConditional.formalValue);
 assert.ok(!Object.hasOwn(formalConditional,'value')&&!Object.hasOwn(await node(conditional),'value'));
 assert.match(await canvas(conditional).innerText(),/不可引用/);
 const blocked=await science([680,440],'integrate',{Source:'0',Variable:'x',Lower:'-2',Upper:'-1'});
 await bind(blocked,'source',conditional);
 const refused=await settled(blocked,n=>/不能直接引用|形式表达式/.test(n.error??''));
 assert.match(refused.error,/不能直接引用|形式表达式/);
 assert.equal(Object.hasOwn(refused,'value'),false);
 await zoomFit();await stage('patched-restricted-formula');
 await reset();
 const polynomial=await science([228,297],'differentiate',{Source:'x^3+2*x',Variable:'x'});
 const formal=expectEngine(await settled(polynomial),/sympy/i,'exact');
 assert.match(formal.value.replaceAll(/\s+/g,''),/^(3\*x(\^|\*\*)2\+2|2\+3\*x(\^|\*\*)2)$/);
 const integral=await quick(polynomial,'integrate');
 await edit(integral,async()=>{await fill('#computeLower','0');await fill('#computeUpper','2');});
 near((await settled(integral)).value,12);
 await zoomFit();await stage('patched-exact-chain');
 check('精确结果依赖：有理式原始孔点不被化简抹掉；普通符号导数仍可供 SciPy 复用',{hole:hole.result??hole.error,formalConditional,refused:refused.error,formal,integral:(await node(integral)).result});
};
suites.COMPAT=async()=>{
 // Existing approximate symbolic-determinant substitution must still be
 // available after making the point editor visible for exact differentiation.
 const id=await science([248,172],'symbolicDet',{Precision:'approx',RowsText:'x, 2\n3, x',Variables:'x',Point:'4'});
 const r=await sameOutcome(id,{want:10});
 const row=await node(id);
 assert.deepEqual(row.point,[4]);assert.deepEqual(row.variables,['x']);
 await zoomFit();await stage('approx-symbolic-determinant');
 check('1.2 符号行列式仍可在界面做近似代入，4²−6 得 10',r.result);
};
for(let i=1;i<=3;i++)suites['T'+i]=async()=>{
 assert.ok(process.env.MB_TORCH_PYTHON,'MB_TORCH_PYTHON must point to optional interpreter');
 await title('PyTorch 冷启动 · '+i);
 const begin=performance.now();
 const g=await science([242,176],'gradient',{Source:'exp(x*y)+x^2',Variables:'x,y',Point:'1,0.5'});
 const n=await resultFor(g);const grad=expectEngine(n,/pytorch/i,'approx');
 assert.ok(grad.ok,JSON.stringify(grad));
 vectorNear(n.value,[Math.exp(.5)*.5+2,Math.exp(.5)],1e-10);
 check('新应用服务首次计算', {wallMs:Math.round(performance.now()-begin),result:grad});
 const startWarm=performance.now();
 await edit(g,()=>fill('#computePoint','0, -3'));
 const warm=await resultFor(g);vectorNear(warm.value,[-3,0],1e-10);
 check('同一应用服务再次计算', {wallMs:Math.round(performance.now()-startWarm),result:warm.result});
 if(mode==='patched'){
  const timing=warm.result.diagnostics.torchWorker;
  assert.ok(timing.reusedRuntime&&timing.job>1,JSON.stringify(timing));
  const cold=await eventually(()=>report.science.find(x=>x.group==='T'+i&&x.response?.diagnostics?.torchWorker?.generation===timing.generation&&x.response?.diagnostics?.torchWorker?.job===1),'same runtime first completed job missing');
  const phases=cold.response.diagnostics.torchWorker;
  for(const phase of ['interpreterMs','loadMs','metadataMs','readyMs','computeMs'])assert.ok(Number.isFinite(phases[phase])&&phases[phase]>=0,JSON.stringify(phases));
  check('解释器启动、依赖加载、梯度计算分别计时，后一项复用同代工作进程',{cold:phases,warm:timing});
 }
 await stage('torch-'+i);
};

try{
 browser=await freshBrowser();
 report.browser=browser.version();
 for(const [name,body] of Object.entries(suites)){
  if(requested&&!requested.includes(name))continue;
  group=name;console.log('RUN',name);
  const run=report.suites[name]={started:time()},count=report.pageErrors.length;
  try{
    await start('0',/^T[123]$/.test(name)?{MB_PYTHON:process.env.MB_TORCH_PYTHON}:{});[ctx,p]=await boot();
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
