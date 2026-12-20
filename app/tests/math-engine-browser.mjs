// Independent A1 check: a real user gesture and Chromium's V8 coverage of
// Math.js. No direct writes to app state, injected results or patched functions.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const cwd=fileURLToPath(new URL('../',import.meta.url));
const sha=body=>createHash('sha256').update(body).digest('hex');
const installed=readFileSync(new URL('../node_modules/mathjs/lib/browser/math.js',import.meta.url));
const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).dependencies.mathjs;
const server=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,PORT:'0',
  MATHBOARD_PROFILE:'engine-qa-'+process.pid,MB_MANAGED:'0'},stdio:['ignore','pipe','inherit']});
let browser;
try {
  const first=await createInterface({input:server.stdout})[Symbol.asyncIterator]().next();
  const url=first.value?.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  assert.ok(url);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  const page=await browser.newPage({viewport:{width:1500,height:900},locale:'zh-CN'});
  const errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    if(route.request().url().startsWith(url)) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  const vendor=page.waitForResponse(url+'vendor/mathjs.js',{timeout:10000});
  const response=await page.goto(url);
  const policy=await response.headerValue('content-security-policy');
  assert.match(policy,/script-src 'self';/);
  assert.ok(!policy.includes('unsafe-eval'));
  const res=await vendor;
  assert.equal(res.status(),200);
  assert.equal(sha(await res.body()),sha(installed));
  await page.waitForFunction(()=>!!window.mathboard?.read,null,{timeout:8000});
  await page.locator('#new').click();
  await page.waitForFunction(()=>window.mathboard.read().nodes.length===0);
  await page.locator('#tools [data-tool="matrix"]').first().click();
  await page.locator('#board').click({position:{x:300,y:200}});
  await page.locator('#editor[open]').waitFor();
  const snapshot=()=>page.evaluate(()=>({...window.mathboard.state(),runtime:window.mathboard.engineEvidence()}));
  const before=(await snapshot()).runtime;
  // Start coverage only after bootstrap and after the editor's initial draft.
  await page.coverage.startJSCoverage();
  const source='2sin(pi/2)+log(100)+ln(e)';
  await page.locator('[data-calc-cell="0,0"]').fill(source);
  const preview=await page.locator('#preview').innerText();
  const previewStats=(await snapshot()).runtime;
  assert.equal(await page.locator('#preview table.compute-result td').first().textContent(),'5');
  assert.ok(preview.includes('Math.js'),preview);
  await page.locator('#accept').click();
  await page.locator('#editor[open]').waitFor({state:'hidden'});
  await page.locator('#status[data-state=ok]').waitFor();
  const saved=await snapshot();
  const coverage=await page.coverage.stopJSCoverage();
  const mathjs=coverage.find(c=>c.url===url+'vendor/mathjs.js');
  const executed=mathjs?.functions.filter(f=>f.ranges[0].count>0)??[];
  assert.ok(executed.length,'No execution recorded in the Math.js bundle');
  const ranges=executed.map(f=>({name:f.functionName,...f.ranges[0]}));
  assert.equal(sha(mathjs.source),sha(installed));
  for(const method of ['compile','evaluate']) {
    assert.ok(ranges.some(r=>r.name===method&&r.count>0),'no V8 coverage for '+method);
  }
  assert.equal(saved.nodes[0].result.value[0][0],5);
  assert.equal(saved.nodes[0].result.version,version);
  for(const method of ['parse','compile','evaluate','sin','log10','log','det']) {
    assert.ok(previewStats.calls[method]>(before.calls[method]??0),'preview did not call '+method);
  }
  await page.reload();
  await page.waitForFunction(()=>!!window.mathboard?.read);
  const reopened=await snapshot();
  assert.deepEqual(reopened.nodes[0].result.value,saved.nodes[0].result.value);
  assert.equal(reopened.nodes[0].id,saved.nodes[0].id);
  assert.equal(reopened.nodes[0].rows[0][0],source);
  assert.ok(reopened.runtime.calls.evaluate>0&&reopened.runtime.calls.det>0);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({
    time:new Date().toISOString(),scope:'New document → matrix editor → formula in first cell → preview → accept → save → reload. V8 JS coverage measured between field edit and save. No Python calls or live AI needed for this test.',
    platform:process.platform,arch:process.arch,node:process.version,chromium:browser.version(),policy,
    vendor:{path:'/vendor/mathjs.js',version,status:res.status(),sha256:sha(installed),bytes:installed.length,
      servedEqualsInstalled:true,executedFunctions:ranges.length,firstRanges:ranges.slice(0,8),
      namedMethods:ranges.filter(f=>/compile|eval|det|parse|[Ss]in|[Ll]og/.test(f.name)).slice(0,25)},
    source,expected:5,preview,before,previewStats,saved:saved.nodes[0].result,savedStats:saved.runtime,
    reopened:reopened.nodes[0].result,reopenedStats:reopened.runtime,errors,external
  },null,2));
}finally {
  await browser?.close();
  if(server.exitCode===null&&server.signalCode===null) {
    const stopped=once(server,'exit');
    server.kill();
    await stopped;
  }
}
