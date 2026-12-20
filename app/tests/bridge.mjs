// Real loopback, real stdio child process, real browser. Does not inject a
// scene or write through a debug hook. Only synthetic fixtures in this test.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {platform,arch} from 'node:os';
import {request} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const out=resolve(cwd,process.env.MB_BRIDGE_EVIDENCE||'../evidence/bridge');
await mkdir(out,{recursive:true});
const fixture=async n=>JSON.parse(await readFile(join(cwd,'tests','fixtures',n+'.json'),'utf8'));
const create=await fixture('create'),update=await fixture('update');
process.env.MATHBOARD_PROFILE='mb-bridge-test-'+process.pid;
const {lookup,signature,random}=await import('../local-channel.mjs');
const checks=[],tools=[],errors=[];
const report={startedAt:new Date().toISOString(),platform:platform()+' '+arch(),runtime:process.version,
  scope:'真实浏览器 + stdio 子进程 + 回环服务；脚本测试，不代表自然语言模型测试',checks,tools,errors};
function check(name,truth,result=true){assert.ok(truth,name);checks.push({name,result});console.log('✓',name);}
const launch=(file,extra={})=>spawn(process.execPath,[file],{cwd,env:{...process.env,...extra},stdio:['pipe','pipe','pipe']});
const server=launch('server.mjs',{PORT:'0'}),mcp=launch('mcp.mjs');
const rpcLines=createInterface({input:mcp.stdout})[Symbol.asyncIterator]();
const rpc=async(method,params={},id=1)=>{
  mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  const line=await rpcLines.next();
  assert.ok(!line.done,'MCP process ended prematurely');
  const res=JSON.parse(line.value);assert.equal(res.id,id);
  return res;
};
let n=10;
async function call(name,args={},expected=true) {
  const start=performance.now();
  const r=await rpc('tools/call',{name,arguments:args},++n);
  const v=JSON.parse(r.result.content[0].text),ms=+(performance.now()-start).toFixed(1);
  tools.push({name,args,ms,response:v});
  assert.equal(r.result.isError,!v.ok);
  assert.equal(v.ok,expected,name+' '+JSON.stringify(v).slice(0,250));
  return v;
}
const get=(ids)=>call('get_state',ids?{ids}:{});
const apply=(b,ok=true)=>call('apply_ops',b,ok);
function post(path,body,headers={}) {
  return new Promise((resolve,reject)=>{
    const r=request(new URL(path,url),{method:'POST',headers:{'Content-Type':'application/json',...headers}},
      res=>{let raw='';res.setEncoding('utf8');res.on('data',data=>raw+=data);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(raw)}));});
    r.on('error',reject);r.end(typeof body==='string'?body:JSON.stringify(body));
  });
}
let browser,p,url;
const screenshot=async name=>p.screenshot({path:join(out,name+'.png'),animations:'disabled'});
const read=()=>p.evaluate(()=>window.mathboard.read());
const click=sel=>p.locator(sel).first().click();
const active=()=>p.locator('#aiStatus[data-status=connected]').waitFor({state:'attached'});
async function connect(){
  if(!await p.locator('#aiConnect').isVisible()) await click('#aiTab');
  await click('#aiConnect');await active();
}
const content=async()=>{const s=await read();return [s.nodes,s.edges,s.selection,s.revision]};
const batch=async(ops,requestId='op-'+(++n))=>{
  const {docId,revision}=await get();
  return {docId,baseRevision:revision,requestId,ops};
};
const expectReject=async(name,b)=>{
  const before=await content(),result=await apply(b,false);
  assert.deepEqual(await content(),before,name+' 失败后不应有变化');
  check(name,!!result.error,{error:result.error,index:result.index});
  return result;
};
try {
  const [line]=await once(createInterface({input:server.stdout}),'line');
  url=line.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch({headless:true,
    ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:process.platform==='win32'?{channel:process.env.MB_BROWSER||'msedge'}:{}),
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
  report.browser=browser.version();
  p=await browser.newPage({viewport:{width:1366,height:768},locale:'zh-CN'});
  p.setDefaultTimeout(5000);
  p.on('pageerror',e=>errors.push(e.message.slice(0,180)));
  await p.goto(url);await p.waitForFunction(()=>window.mathboard?.read?.().revision===0);
  const init=(await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'acceptance',version:'1'}})).result;
  mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const names=(await rpc('tools/list')).result.tools.map(t=>t.name);
  check('stdio MCP initialize / tools/list',!!init.capabilities.tools && names.join(',')==='get_state,apply_ops,get_ink_selection,render_selection,propose_transcription',{server:init.serverInfo,protocol:init.protocolVersion,names});
  check('断开时不返回假成功',(await call('get_state',{},false)).code==='OFFLINE');
  const origin=new URL(url).origin;
  const {docId}=await read();
  const browserHeaders={Origin:origin,'X-MathBoard-Client':'1','Sec-Fetch-Site':'same-origin'};
  check('拒绝伪造 Host',(await post('/bridge/bind',{docId},{...browserHeaders,Host:'not-the-app.invalid'})).status===403);
  check('同源但无会话不能授权',(await post('/bridge/bind',{docId},browserHeaders)).status===403);
  const ck=(await p.context().cookies()).map(c=>c.name+'='+c.value).join('; ');
  check('有会话但非同源不能授权',(await post('/bridge/bind',{docId},{...browserHeaders,Cookie:ck,Origin:'https://not-the-app.invalid'})).status===403);
  for(const file of ['server.mjs','package-lock.json','local-channel.mjs','mcp.mjs','vendor/katex/../../package.json','tests/bridge.mjs']) {
    const r=await fetch(url+file);
    assert.equal(r.status,404,'private script exposed '+file);
  }
  check('未开放源码目录、临时授权目录及依赖目录',true);
  await connect();
  const blank=await get();
  check('已绑定浏览器空板',blank.docId===docId && blank.revision===0 && blank.nodes.length===0);
  const msg={tool:'apply_ops',args:{...create,docId}};
  const denied=await post('/bridge/tool',msg);
  check('无签名的进程不能修改授权文档',denied.status===403 && (await read()).nodes.length===0,denied.status);
  check('拒绝超量输入',(await post('/bridge/tool',' '.repeat(256*1024+1))).status===413);
  check('没有当前标签页授权不允许响应任务或断开', (await post('/bridge/ack',{},{...browserHeaders,Cookie:ck})).status===403 &&
    (await post('/bridge/unbind',{},{...browserHeaders,Cookie:ck})).status===403);
  check('不能从第二张白板夺取当前授权',(await post('/bridge/bind',{docId:'other'},{...browserHeaders,Cookie:ck})).status===409);
  const raw=JSON.stringify({tool:'get_state',args:{}}),nonce=Date.now()+':'+random();
  const signed={'X-MB-Nonce':nonce,'X-MB-Signature':signature(lookup().key,nonce,raw)};
  check('相同签名重放被拒绝',(await post('/bridge/tool',raw,signed)).status===200 && (await post('/bridge/tool',raw,signed)).status===403);
  check('拒绝未知工具',(await rpc('tools/call',{name:'unknown',arguments:{}})).error.code===-32602);
  const make={...create,docId},edit={...update,docId};
  const t0=performance.now(),first=await apply(make);
  const shown=await p.locator('[data-read="av"]').innerText();
  const ms=+(performance.now()-t0).toFixed(1);
  check('create 回执后浏览器显示 Av=(4,5)，1 秒内可见',first.revision===1 && /4\s*[,，]\s*5/.test(shown) && ms<1000,{ms,shown,revision:first.revision});
  const c1=await get();
  check('两对象一绑定，数值与依赖正确',c1.nodes.length===2&&c1.edges.length===1&&c1.dependencies.length===1&&c1.nodes.find(x=>x.id==='plot').Av.join(',')==='4,5');
  await apply(make);
  const c2=await get();assert.deepEqual(c2,c1);
  check('完全相同的 requestId 批次不会重复创建',true);
  await screenshot('01-created');
  await apply(edit);const c3=await get(['A','plot']);
  check('setCell 局部修改，Av=(5,5)',c3.revision===2&&c3.nodes.find(x=>x.id==='plot').Av.join(',')==='5,5');
  await screenshot('02-updated');
  await click('#undo');
  const c4=await get();
  check('撤销一次只回退工具 update，保留初始两个对象和连线',c4.nodes.length===2&&c4.edges.length===1&&c4.nodes.find(x=>x.id==='plot').Av.join(',')==='4,5');
  await screenshot('03-undo');
  await click('.node[data-id="A"]');
  const selected=await get();
  check('工具读取用户实时选区',selected.selection.join(',')==='A',selected.selection);
  await p.locator('.node[data-id="A"]').dblclick();
  const cell=p.locator('#editor [data-calc-cell="0,0"]');
  await cell.fill('8');
  const pending=await get();
  check('get_state 不泄露未提交输入',pending.nodes.find(x=>x.id==='A').rows[0][0]===2);
  const attempt=await batch(edit.ops);
  await expectReject('用户尚在编辑时拒绝写入',attempt);
  assert.equal(await cell.inputValue(),'8');
  await click('#accept');
  check('用户确认输入保留',(await get(['A'])).nodes[0].rows[0][0]===8);
  await expectReject('人在先，旧修订新 requestId 被拒绝',{...attempt,requestId:'late'});
  const switchLock=async()=>{await p.locator('#layers [data-layer="A"]').first().hover();await click('#layers [data-layer="A"] .lock')};
  await switchLock();
  check('锁定状态可读',(await get(['A'])).nodes[0].locked===true);
  await expectReject('锁定后不可写矩阵',await batch(edit.ops));
  await expectReject('锁定后不可用 update 解锁',await batch([{op:'update',id:'A',changes:{locked:false}}]));
  await expectReject('不能断开锁定节点关系',await batch([{op:'disconnect',id:'edge'}]));
  await switchLock();
  await expectReject('错误文档不能写入',{...await batch(edit.ops),docId:'wrong-document'});
  await call('get_state',{docId:'wrong-document'},false);
  check('错误文档不能读取',true);
  for(const [label,op] of [
    ['反向计算依赖',{op:'connect',kind:'data',from:'plot.value',to:'A.matrix',id:'cycle'}],
    ['重复数据源',{op:'connect',kind:'data',from:'A.value',to:'plot.matrix',id:'double'}],
    ['非法路径',{op:'update',id:'plot',changes:{'v[0]':5}}],
    ['越权字段',{op:'create',id:'bad',x:0,y:0,type:'text',locked:true}],
    ['未知操作',{op:'script',id:'A',script:'thisIsNotCode()'}],
    ['脚本标签',{op:'create',id:'x1',type:'text',x:0,y:0,text:'<script>should_not_run()</script>'}],
    ['公式外链',{op:'create',id:'x2',type:'formula',x:0,y:0,latex:'\\href{https://invalid.example}{test}'}],
    ['非法表达式',{op:'create',id:'x3',type:'functionPlot',x:0,y:0,expr:'window.alert(1)'}],
    ['非法向量数值',{op:'update',id:'plot',changes:{v:[1,1e101]}}],
    ['原型字段',{op:'update',id:'plot',changes:JSON.parse('{"__proto__":{"polluted":1}}')}]
  ]) await expectReject(label+'：整批拒绝',await batch([{op:'move',id:'plot',x:88,y:20},op]));
  const rc={op:'create',type:'rc',id:'lab',x:100,y:520,initial:[1,0],time:.38};
  await apply(await batch([rc,{op:'select',ids:['lab']},{op:'focus',ids:['lab']}]));
  await apply(await batch([{op:'move',id:'lab',x:92,y:407},{op:'update',id:'lab',changes:{initial:[-.2,.7],time:1.21}}]));
  const lab=(await get(['lab'])).nodes[0];
  check('RC 的局部参数、坐标与选择均可编辑',lab.x===92&&lab.y===407&&lab.initial.join(',')==='-0.2,0.7'&&lab.time===1.21&&(await read()).selection[0]==='lab',lab);
  await click('#undo');
  const undoLab=(await get(['lab'])).nodes[0];
  check('多操作一次撤销',undoLab.time===.38&&undoLab.x===rc.x);
  const permission=async(choice,job)=>{
    let prompted=false;
    const onConfirm=async d=>{prompted=d.type()==='confirm';await (choice?d.accept():d.dismiss());};
    p.once('dialog',onConfirm);
    try{await job();} finally{p.off('dialog',onConfirm);}
    assert.ok(prompted,'Expected browser confirmation');
  };
  await permission(true,async()=>apply(await batch([{op:'disconnect',id:'edge'}])));
  check('断开后工具读取依赖清空',!(await get()).dependencies.length);
  await apply(await batch([{op:'connect',id:'vis1',kind:'visual',from:'A.right',to:'plot.left'},{op:'connect',id:'vis2',kind:'visual',from:'plot.top',to:'A.top'}]));
  check('普通视觉连线可以成环，不触发计算',(await get()).edges.length===2&&!(await get()).dependencies.length);
  const deletions=[{op:'delete',id:'A'},{op:'delete',id:'plot'}];
  await permission(false,async()=>expectReject('批量删除须确认，取消后保留原始内容和连线',await batch(deletions)));
  await permission(true,async()=>apply(await batch(deletions)));
  const afterDelete=await get();
  check('确认批量删除后不留悬空连线且保留未涉及实验',afterDelete.nodes.length===1&&afterDelete.nodes[0].id==='lab'&&afterDelete.edges.length===0);
  await click('#undo');
  const afterUndoDelete=await get();
  check('一次撤销批量删除，原连接回到画布',afterUndoDelete.nodes.length===3&&afterUndoDelete.edges.length===2);
  await click('#new');
  await p.waitForFunction(old=>window.mathboard.read().docId!==old,docId);
  await sleep(200);
  check('换文档自动断开且旧会话不可读',(await call('get_state',{},false)).ok===false);
  await connect();
  const fresh=await get();assert.notEqual(fresh.docId,docId);
  await expectReject('重新授权后仍禁止写入上个文档',make);
  const broken=structuredClone(create);broken.docId=fresh.docId;broken.ops[2].to='missing.matrix';
  const missing=await expectReject('空板最后端点缺失，前两个创建回滚',broken);
  check('定位到第 3 个操作',missing.index===2&&!(await read()).nodes.length,{index:missing.index});
  await apply({...create,docId:fresh.docId});
  await click('#undo');
  const undone=await get();
  check('一次撤销整个 create 批次',!undone.nodes.length&&!undone.edges.length);
  if(!await p.locator('#aiDisconnect').isVisible())await click('#aiTab');
  await click('#aiDisconnect');
  await sleep(180);
  check('停止授权后，工具不能再写入',!(await apply({...create,docId:fresh.docId},false)).ok&&!(await read()).nodes.length);
  await connect();
  check('重连重新读取相同文档',(await get()).docId===fresh.docId);
  // CLI tool runs in another process. No browser write hook.
  const cliResult=await new Promise((resolve,reject)=>{
    const proc=spawn(process.execPath,['mcp.mjs','--call','get_state'],{cwd,stdio:['ignore','pipe','pipe']});
    let text='';proc.stdout.on('data',d=>text+=d);proc.once('close',status=>status===0?resolve(JSON.parse(text)):reject(Error('CLI failed')));
  });
  check('独立 CLI 工具可用',cliResult.docId===fresh.docId);
  await p.locator('#status[data-state="ok"]').waitFor({state:'attached'});
  await p.reload();await p.waitForFunction(()=>window.mathboard?.read?.().docId);
  await sleep(240);
  check('刷新自动撤回授权',!(await call('get_state',{},false)).ok);
  await connect();
  const afterReload=await get();
  const replay=await apply({...create,docId:fresh.docId});
  const afterReplay=await get();
  check('刷新重连后同一 requestId 不重复执行，不会复活已撤销对象',afterReload.docId===fresh.docId&&replay.duplicate&&afterReload.revision===afterReplay.revision&&!afterReplay.nodes.length);
  await expectReject('requestId 相同而内容不同也拒绝',{...create,docId:fresh.docId,ops:[{op:'create',type:'text',id:'collision',x:9,y:9}]});
  await click('#aiDisconnect');
  check('无浏览器未处理异常',!errors.length,errors.length);
  report.outcome='pass';
} catch(e) {
  process.exitCode=1;report.outcome='fail';report.failure=e.message.slice(0,700);console.error(e);
  await screenshot('failure').catch(()=>{});
} finally {
  report.endedAt=new Date().toISOString();
  await writeFile(join(out,'results.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close().catch(()=>{});mcp.stdin.end();server.kill();mcp.kill();
}
