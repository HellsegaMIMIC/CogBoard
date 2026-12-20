// Browser verification for real editor actions that complement v11-browser.mjs.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';

const evidence=process.env.MB_V11_UI_EVIDENCE||await mkdtemp(join(tmpdir(),'mb-v11-ui-'));
await mkdir(evidence,{recursive:true});
const app=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',MATHBOARD_PROFILE:'mb-detail-'+process.pid}});
let browser;
try{
 let url='';
 for await(const chunk of app.stdout){url=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(url)break}
 assert.ok(url,'server listening');
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);
 await page.locator('#blank').click();
 const place=async(type,x,y)=>{
   const {x:xx,y:yy}=await page.locator('#board').boundingBox();
   await page.locator('[data-tool="'+type+'"]').click();
   await page.mouse.click(xx+x,yy+y);
   await page.locator('#editor').waitFor({state:'visible'});
 };
 await place('matrix',195,160);
 await page.locator('#editBody summary').click();
 await page.locator('#computePaste').fill('diag(1, 1, 2)');
 await page.locator('#computeApplyPaste').click();
 assert.equal(await page.locator('[data-calc-cell="2,2"]').inputValue(),'2');
 await page.locator('#computeRows').fill('2');
 await page.locator('#computeResize').click();
 assert.equal(await page.locator('#computeDiscard').isVisible(),true);
 assert.equal(await page.locator('#accept').isDisabled(),true);
 await page.locator('#computeRetain').click();
 assert.equal(await page.locator('[data-calc-cell="2,2"]').inputValue(),'2');
 await page.locator('#computeRows').fill('2');
 await page.locator('#computeResize').click();
 await page.locator('#computeDiscard').click();
 assert.equal(await page.locator('[data-calc-cell="2,2"]').count(),0);
 assert.equal(await page.locator('[data-calc-cell="1,1"]').inputValue(),'1');
 await page.locator('#accept').click();
 await place('functionPlot',540,250);
 await page.locator('[data-curve-source="0"]').fill('f(x)=exp(-x)');
 await page.locator('#computeAddCurve').click();
 await page.locator('[data-curve-source="1"]').fill('g(x)=missing*x');
 await page.locator('#computeProbe').fill('3');
 await page.locator('#accept').click();
 assert.equal(await page.locator('.node[data-type=functionPlot] [data-curve-result="0"]').textContent(),'0.049787');
 assert.equal(await page.locator('.node[data-type=functionPlot] [data-curve-result="1"]').textContent(),'未定义');
 assert.match(await page.locator('.node[data-type=functionPlot] [data-compute-error]').textContent(),/missing/);
 await page.locator('.node[data-type=functionPlot] [data-compute-edit]').last().click();
 await page.locator('[data-curve-source="1"]').fill('g(x)=sqrt(x)');
 await page.locator('#accept').click();
 assert.equal(await page.locator('.node[data-type=functionPlot] [data-curve-result="1"]').textContent(),'1.732051');
 await page.screenshot({path:join(evidence,'ui-multicurve.png')});
 await page.locator('#docs').click();
 await page.getByRole('button',{name:'打开示例',exact:false}).click();
 await page.getByRole('button',{name:'双节点 RC',exact:true}).click();
 const rc=page.locator('.node[data-type=rc]');await rc.waitFor();
 await rc.getByRole('button',{name:'播放',exact:true}).click();
 await page.waitForTimeout(350);
 assert.ok(Number(await rc.locator('[data-read=clock]').textContent())>0);
 await rc.getByRole('button',{name:'暂停',exact:true}).click();
 await rc.getByRole('button',{name:'回零',exact:false}).click();
 assert.equal(await rc.locator('[data-read=clock]').textContent(),'0.000');
 assert.deepEqual(errors,[]);
 console.log('PASS: actual Chromium matrix paste/shrink retention, partial curve error, direct formula edit and optional RC playback. Evidence: '+evidence);
}finally{
 await browser?.close();
 app.kill();if(app.exitCode===null&&app.signalCode===null)await once(app,'exit');
}
