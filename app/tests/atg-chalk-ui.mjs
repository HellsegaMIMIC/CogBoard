import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const dir=resolve(process.argv[2]||join(tmpdir(),'atg-board-visual'));
await mkdir(dir,{recursive:true});
const app=spawn(process.execPath,['server.mjs'],{cwd:join(import.meta.dirname,'..'),env:{...process.env,MB_MANAGED:'0',PORT:'0',MATHBOARD_PROFILE:'chalk-ui-'+process.pid},stdio:['ignore','pipe','inherit']});
let browser,p;
try {
 const url=await new Promise((ok,bad)=>{
  const timer=setTimeout(()=>bad(Error('Server timeout')),12000);
  app.once('exit',e=>{clearTimeout(timer);bad(e)});
  createInterface({input:app.stdout}).on('line',s=>{const v=s.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(v){clearTimeout(timer);ok(v)}});
 });
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-background-networking']});
 p=await browser.newPage({viewport:{width:1366,height:768}});
 p.setDefaultTimeout(4500);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push('external '+new URL(r.url()).origin)});
 await p.goto(url);await p.waitForFunction(()=>!!window.mathboard?.read);
 const read=()=>p.evaluate(()=>window.mathboard.read()),q=s=>p.locator(s),hit=s=>q(s).first().click();
 const shot=async name=>{
  await p.mouse.move(3,3);await q('#status[data-state=ok]').waitFor();
  await p.screenshot({path:join(dir,name+'.png')});
 };
 const openExamples=async()=>{
  await p.getByRole('button',{name:'白板菜单',exact:true}).click();
  await q('#pop').getByRole('button',{name:/内置示例/}).click();
 };
 await openExamples();
 await q('#pop [data-atg-course="ATG-B1"]').waitFor();
 assert.equal(await q('#pop [data-atg-course^="ATG-B"]:visible').count(),4);
 assert.equal(await q('#pop [data-atg-course=ATG-00]:visible').count(),0);
 await shot('00-four-board-entries');
 await hit('[data-atg-course=ATG-B1]');
 await p.waitForFunction(()=>window.mathboard.read().study?.key==='ATG-B1');
 await shot('01-locally-readable');
 const value=id=>p.evaluate(id=>window.mathboard.state().nodes.find(n=>n.id===id)?.value,id);
 assert.equal((await value('b1s2-table')).value,0);
 await hit('.node[data-id=b1s1-sw] [data-atg=unbind][data-i="1"]');
 assert.equal((await value('b1s2-table')).value,1);
 const before=await read(),board=await q('#board').boundingBox();
 assert.equal(before.docId,'course-ATG-B1');assert.equal(board.width,1366);
 assert.equal(await q('#left:visible,#right:visible').count(),0);
 assert.ok(before.viewport.zoom>.6);
 const header2=q('[data-study-card=section-2]'),start=await header2.boundingBox();
 // Select an actual unobstructed board point, not a fixed obsolete pixel.
 const free=await p.evaluate(({x,y,width,height})=>{
  const isBoard=(a,b)=>document.elementFromPoint(a,b)?.id==='board';
  for(const row of [.92,.85,.75,.68,.58,.94])for(const col of [.91,.88,.84,.78,.74]){
   const ax=Math.round(x+width*col),ay=Math.round(y+height*row);
   if(isBoard(ax,ay))return [ax,ay];
  }
  // Browser hit target may be a child of the board world layer on this layout.
  for(let j=y+height-28;j>y+38;j-=16)for(let i=x+width-18;i>x+width*.72;i-=18){
   const el=document.elementFromPoint(i,j);
   if(el?.closest('#board')&&!el.closest('.node,.st-card,button,.ink-overlay'))return [i,j];
  }
  throw Error('No unobstructed canvas point found');
 },board);
 const [x2,canvasY]=free,x1=board.x+Math.round(board.width*.20);
 await p.mouse.move(x2,canvasY);await p.mouse.down();await p.mouse.move(x1,canvasY,{steps:18});await p.mouse.up();
 const after=await read(),end=await header2.boundingBox();
 assert.equal(after.docId,before.docId);
 assert.equal(after.viewport.x-before.viewport.x,x1-x2);
 assert.ok(Math.abs(end.x-start.x-(x1-x2))<2);
 assert.deepEqual(after.nodes,before.nodes);
 const bound=board;
 const buttons=q('[data-part="2"]');
 let picked=false;
 for(const btn of await buttons.all()){
  const z=await btn.boundingBox();
  if(z&&z.x>bound.x&&z.x+z.width<bound.x+bound.width&&z.y>bound.y&&z.y+z.height<bound.y+bound.height){await btn.click();picked=true;break}
 }
 assert.ok(picked,'Section 2 reachable with a single drag');
 assert.equal((await value('b1s2-table')).value,1);
 await shot('02-panned-continuation');
 await hit('#fit');await shot('03-full-teaching-board');
 assert.equal((await read()).docId,before.docId);
 const linkedValue=(await value('b1s2-table')).value;
 for(const key of ['ATG-B2','ATG-B3','ATG-B4']){
  await openExamples();
  await hit('#pop [data-atg-course="'+key+'"]');
  await p.waitForFunction(k=>window.mathboard.read().study?.key===k,key);
  await shot(key);
  const doc=await read();
  assert.equal(doc.docId,'course-'+key);
  assert.ok(doc.nodes.some(n=>n.type==='atg')&&doc.edges.some(e=>e.kind==='data'));
 }
 assert.equal(errors.length,0,JSON.stringify(errors));
 await writeFile(join(dir,'visual-checks.json'),JSON.stringify({viewport:board,doc:after.docId,zoom:before.viewport.zoom,plainPan:after.viewport.x-before.viewport.x,section2LiveValue:linkedValue,visited:['ATG-B1','ATG-B2','ATG-B3','ATG-B4'],browser:browser.version(),platform:process.platform,errors},null,2));
} catch(e){if(p)await p.screenshot({path:join(dir,'fail.png')}).catch(()=>{});throw e}
finally{await browser?.close();app.kill()}

