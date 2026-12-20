// Extra integration tests for the 1.2 editing surface and selection shortcuts.
// Run in app/: CHROMIUM_PATH=path/to/chrome node tests/v12-ui-detail.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';

const evidence=process.env.MB_V12_UI_EVIDENCE||await mkdtemp(join(tmpdir(),'mb-v12-ui-'));
await mkdir(evidence,{recursive:true});
const app=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',MATHBOARD_PROFILE:'mb-detail-'+process.pid}});
let browser,page;
const log=[],errors=[];
try{
 let url='';
 for await(const chunk of app.stdout){url=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(url)break}
 assert.ok(url,'server listening');
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 const fresh=async()=>{
   await page?.close();
   page=await browser.newPage({viewport:{width:1480,height:920}});
   page.setDefaultTimeout(8000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url);
   await page.locator('#blank').click();
 };
 const $=s=>page.locator(s);
 const fill=(id,text)=>$('#compute'+id).fill(String(text));
 const accept=async()=>{
   assert.equal(await $('#accept').isDisabled(),false,await $('#editErr').innerText());
   await $('#accept').click();
   assert.equal(await $('#editor').isVisible(),false,await $('#editErr').textContent());
 };
 const create=async(type,x,y,input=async()=>{})=>{
   const {x:xx,y:yy}=await $('#board').boundingBox();
   await $('[data-tool="'+type+'"]').click();
   await page.mouse.click(xx+x,yy+y);
   await $('#editor').waitFor({state:'visible'});
   await input();
   await accept();
   return $('.node.selected').getAttribute('data-id');
 };
 const quick=async action=>{
   const count=await $('.node').count();
   await $('[data-quick-math="'+action+'"]').click();
   assert.equal(await $('.node').count(),count+1,await $('#toast').textContent());
   return $('.node.selected').getAttribute('data-id');
 };
 const bind=(port,id)=>$('[data-bind-port="'+port+'"]').selectOption(id?id+'.value':'');
 const choose=id=>$('[data-layer="'+id+'"] .body').click();
 const edit=async(id,change)=>{
   await choose(id);await $('#edit').click();await change();await accept();
 };
 const card=id=>$('.node[data-id="'+id+'"]');
 const value=id=>card(id).locator('[data-compute-value]');
 const sample=id=>card(id).locator('[data-curve-result="0"]').textContent();
 const nums=id=>value(id).locator('td').evaluateAll(cells=>cells.map(td=>Number(td.title)));
 const capture=async(name,details)=>{
   await page.screenshot({path:join(evidence,name+'.png')});
   log.push({name,details});
   console.log('PASS',name,JSON.stringify(details));
 };
 await fresh();
 assert.equal(await $('#tools [role=group]').count(),5);
 const factor=await create('scalar',149,150,()=>fill('Source','2'));
 const f=await create('function',175,449,async()=>{
   await fill('Symbol','f');await fill('Source','p*x^2');
   await $('#preview [data-engine="Math.js"]').waitFor();
   assert.equal(await $('#preview [data-preview-sample]').innerText(),'8');
 });
 const g=await create('function',495,449,async()=>{
   await fill('Symbol','g');await fill('Parameter','t');await fill('Source','g(t) = f(t)+1');
 });
 assert.equal(await sample(g),'9');
 const chart=await quick('functionPlot');
 assert.equal(await sample(chart),'9');
 await edit(factor,()=>fill('Source','3'));
 assert.equal(await sample(g),'13');
 assert.equal(await sample(chart),'13');
 await edit(g,()=>fill('Symbol','h'));
 assert.equal(await sample(chart),'13');
 await choose(chart);
 assert.equal(await $('[data-bind-port="h"]').inputValue(),g+'.value');
 await $('#fit').click();
 await capture('ui-function-alias',{g2:await sample(g),chart:await sample(chart)});
 await edit(chart,()=>fill('Probe','0'));
 const path=()=>card(chart).locator('[data-curve=fn]').getAttribute('d');
 const oldCurve=await path();
 await edit(factor,()=>fill('Source','-4'));
 assert.equal(await sample(chart),'1');
 assert.notEqual(await path(),oldCurve,'curve should change even if the probe at zero does not');
 await choose(f);await $('#edit').click();await fill('Source','h(x)');
 assert.equal(await $('#accept').isDisabled(),true);
 assert.match(await $('#editErr').textContent(),/循环/);
 await $('#cancel').click();
 await capture('ui-function-transitive',{h0:await sample(chart),f2:await sample(f),h2:await sample(g)});
 await fresh();
 const matrix=await create('matrix',175,175,async()=>{
   await $('[data-calc-cell="0,0"]').fill('3');
   await $('[data-calc-cell="0,1"]').fill('-1');
   await $('[data-calc-cell="1,0"]').fill('0');
   await $('[data-calc-cell="1,1"]').fill('2');
 });
 const vector=await create('vector',175,459,()=>fill('Vector','4,3'));
 const plot=await quick('vectorPlot');await bind('matrix',matrix);
 assert.equal(await card(plot).locator('[data-handle=v]').count(),0);
 assert.equal(await card(plot).locator('[data-read=av]').textContent(),'(9, 6)');
 await choose(matrix);const product=await quick('multiply');await bind('right',vector);
 assert.deepEqual(await nums(product),[9,6]);
 await edit(vector,()=>fill('Vector','2,4'));
 assert.deepEqual(await nums(product),[2,8]);
 assert.equal(await card(plot).locator('[data-read=av]').textContent(),'(2, 8)');
 await $('#fit').click();
 await capture('ui-linked-matrix',{product:await nums(product),view:await card(plot).locator('[data-read=av]').textContent()});
 await choose(vector);const row=await quick('transpose');
 assert.equal(await value(row).locator('tr').count(),1);
 assert.equal(await value(row).locator('td').count(),2);
 const rowResult=await quick('multiply');await bind('right',matrix);
 assert.deepEqual(await nums(rowResult),[6,6]);
 assert.equal(await value(rowResult).locator('tr').count(),1);
 await choose(plot);await bind('vector',null);
 assert.equal(await card(plot).locator('[data-handle=v]').count(),1);
 await $('#fit').click();
 await capture('ui-explicit-transpose',{rowTimesMatrix:await nums(rowResult),unboundHandle:true});
 await fresh();
 const exact=await create('science',221,193,async()=>{
   await fill('Source','x^3 - 2*x + 5/7');
   await $('#preview [data-engine="SymPy"]').waitFor();
   assert.equal(await $('#preview [data-compute-value]').getAttribute('data-raw'),'x^3 - 2*x + 5/7');
   await capture('ui-exact-preview',{engine:await $('#preview [data-engine]').textContent()});
 });
 await value(exact).waitFor();
 const derivative=await quick('differentiate');
 await value(derivative).waitFor();
 assert.equal(await value(derivative).getAttribute('data-raw'),'3*x^2 - 2');
 const approx=await quick('approximate');
 await card(approx).locator('[data-compute-error]').filter({hasText:/代入/}).waitFor();
 await edit(approx,async()=>{await fill('Variables','x');await fill('Point','2')});
 await value(approx).waitFor();
 assert.equal(await value(approx).textContent(),'10');
 await $('#fit').click();
 await capture('ui-exact-derivative-approx',{derivative:await value(derivative).getAttribute('data-raw'),approx:await value(approx).textContent()});
 await edit(exact,()=>fill('Source','x^4'));
 await card(approx).locator('[data-compute-value]').filter({hasText:/32/}).waitFor();
 assert.equal(await value(derivative).getAttribute('data-raw'),'4*x^3');
 await $('#status[data-state=ok]').waitFor();
 await page.reload();
 await card(approx).locator('[data-compute-value]').filter({hasText:/32/}).waitFor();
 await capture('ui-symbolic-chain-restored',{source:await value(exact).getAttribute('data-raw'),derivative:await value(derivative).getAttribute('data-raw'),approx:await value(approx).textContent()});
 await choose(derivative);
 await bind('source',null);
 await card(derivative).locator('[data-compute-error]').filter({hasText:/请连接解析式/}).waitFor();
 assert.equal(await value(derivative).count(),0,'cut link must not yield a fabricated zero');
 await bind('source',exact);
 await card(approx).locator('[data-compute-value]').filter({hasText:/32/}).waitFor();
 assert.equal(await card(approx).locator('[data-evaluation-point]').textContent(),'代入 x = 2');
 await fresh();
 const largeDet=await create('science',211,183,async()=>{
   await $('#computeScience').selectOption('symbolicDet');
   await fill('RowsText','[[9007199254740993, 0],[0, 1]]');
   await $('#preview [data-compute-value][data-raw="9007199254740993"]').waitFor();
 });
 await value(largeDet).waitFor();
 assert.equal(await value(largeDet).getAttribute('data-raw'),'9007199254740993');
 const integralSource=await create('science',221,479,()=>fill('Source','sin(x)'));
 await value(integralSource).waitFor();
 const integral=await quick('integrate');
 await edit(integral,()=>fill('Upper','pi'));
 await card(integral).locator('[data-engine="SciPy"]').waitFor();
 assert.ok(Math.abs(Number(await value(integral).getAttribute('title'))-2)<1e-10);
 const error=await card(integral).locator('[data-diagnostic="errorEstimate"]').getAttribute('title');
 assert.ok(Number.isFinite(Number(error)));
 await $('#fit').click();
 await capture('ui-sympy-scipy',{det:await value(largeDet).getAttribute('data-raw'),integral:await value(integral).textContent(),errorEstimate:error});
 await fresh();
 const legacy={schemaVersion:1,docId:'old',revision:2,title:'1.1 · k 滑块',
   viewport:{x:0,y:0,zoom:1},edges:[],selection:[],nodes:[
     {id:'k-plot',type:'functionPlot',name:'k sin(x)',x:90,y:84,w:386,h:320,hidden:false,locked:false,group:null,color:'#315cec',expr:'k*sin(x)',k:2}
   ]};
 await $('#jsonFile').setInputFiles({name:'old-k.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
 await card('k-plot').waitFor();
 if(await $('#migrationDialog').isVisible())await $('#closeMigration').click();
 assert.equal(await sample('k-plot'),'2');
 await card('k-plot').locator('[data-math=k]').press('ArrowRight');
 assert.equal(await sample('k-plot'),'2.05');
 await $('#undo').click();
 assert.equal(await sample('k-plot'),'2');
 const newK=await create('scalar',672,194,async()=>{await fill('Symbol','k');await fill('Source','5')});
 assert.equal(await value(newK).textContent(),'5');
 assert.equal(await sample('k-plot'),'2','legacy k must not be silently overwritten by a same-name scalar');
 await capture('ui-legacy-coefficient',{legacyK:await sample('k-plot'),independentK:await value(newK).textContent()});
 assert.deepEqual(errors,[]);
 await writeFile(join(evidence,'ui-results.json'),JSON.stringify({platform:process.platform,node:process.version,browser:browser.version(),log,errors},null,2)+'\n');
 console.log('PASS: UI shortcut tests, evidence at '+evidence);
}catch(e){
 console.error('Browser exceptions:',errors);
 if(page&&!page.isClosed())await page.screenshot({path:join(evidence,'ui-failure.png')}).catch(()=>{});
 throw e;
}finally{
 await browser?.close();
 app.kill();if(app.exitCode===null&&app.signalCode===null)await once(app,'exit');
}
