// Optional UI-state regression harness for the DSH client half.
// It renders the real plugins/dsh-cogboard/client.js with React 18 UMD in
// headless Chrome and mocks only the Host API + the cross-origin frame.
// Prerequisite: React 18 UMD files in CGDSH_REACT_UMD_DIR (or the temp path
// created during the integration session). This is not DSH's own UI.
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const root = resolve(import.meta.dirname, '..', '..', '..')
const appDir = join(root, 'app')
const reactDir = process.env.CGDSH_REACT_UMD_DIR
  || join(root, '..', 'outputs', '.tmp-cogboard-dsh', 'react-test', 'node_modules')
const reactFile = join(reactDir, 'react', 'umd', 'react.development.js')
const reactDomFile = join(reactDir, 'react-dom', 'umd', 'react-dom.development.js')
if (!existsSync(reactFile) || !existsSync(reactDomFile)) {
  console.log('SKIP DSH CogBoard client browser test: React 18 UMD harness dependency is not installed')
  console.log('Expected:', reactFile, 'and', reactDomFile)
  process.exit(0)
}
const { chromium } = createRequire(join(appDir, 'package.json'))('playwright')
const browserExe = process.env.CHROMIUM_PATH || [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((path) => existsSync(path))
const clientFile = resolve(import.meta.dirname, '..', 'client.js')
const clientCode = readFileSync(clientFile, 'utf8')

const waitForMockFrame = async (page) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    const frame = page.frames().find((candidate) => candidate.url().startsWith('http://127.0.0.1:4391'))
    if (frame) return frame
    await new Promise((resolveWait) => setTimeout(resolveWait, 50))
  }
  throw new Error('mock CogBoard frame not found')
}

const freePort = () => new Promise((resolvePort, reject) => {
  const probe = net.createServer()
  probe.once('error', reject)
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolvePort(port))
  })
})

const port = await freePort()
const origin = `http://127.0.0.1:${port}`
let hostStatus = { status: 'starting', failure: null, error: null, port: 4391, pid: null }
let restarts = 0
let autoReady = false

const json = (res, payload, status = 200) => {
  const body = Buffer.from(JSON.stringify(payload))
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' })
  res.end(body)
}
const html = (res, body) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

const harness = `<!doctype html><html><head><meta charset="utf-8"><title>DSH client state fixture</title>
<style>html,body,#root{height:100%;margin:0}</style></head><body><div id="root"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script>
window.__messages=[];
addEventListener('message',e=>window.__messages.push({origin:e.origin,data:e.data}));
window.__module={};
window.__ModuleLoader__={load(entry){window.__module.entry=entry}};
window.__cleanups=[];
</script>
<script src="/client.js"></script>
<script>
const plugin=window.__module.entry.factory((name)=>{
  if(name!=='react')throw Error('unexpected require: '+name);
  return window.React;
});
const registrations={};
const sessionList={getSnapshot:()=>({ids:['session-keep','session-chat'],byId:{}}),subscribe:()=>()=>{}};
const ctx={
  effect(setup){const cleanup=setup();if(typeof cleanup==='function')window.__cleanups.push(cleanup);},
  locale:{register(){return ()=>{}},bind(){return (key)=>key;}},
  sessions:{list:sessionList},
  slots:{
    inject(name,callback){const cleanup=callback();if(typeof cleanup==='function')window.__cleanups.push(cleanup);},
    register(options,component){registrations[options.name]={options,component};return ()=>{};}
  }
};
plugin.apply(ctx);
window.__plugin={registrations,plugin,inject:plugin.inject};
const t=(key)=>key;
const useTheme=(selector)=>selector({active:{colorScheme:'light'}});
window.__root=ReactDOM.createRoot(document.getElementById('root'));
window.__root.render(React.createElement(registrations.main.component,{t,useTheme}));
</script></body></html>`

const frameDocument = (ready) => `<!doctype html><html><head><meta charset="utf-8"><title>mock CogBoard frame</title></head>
<body data-mock-frame><script>
addEventListener('message',(event)=>{
  if(event.data&&event.data.type==='cogboard-dsh:theme')parent.postMessage({type:'mock-frame-theme',data:event.data},'*');
});
window.__sendToolbarHeight=(height)=>parent.postMessage({type:'cogboard-dsh:toolbar-height',height},'*');
${ready ? "setTimeout(()=>parent.postMessage({type:'cogboard-dsh:ready',colorScheme:'light',toolbarHeight:66},'*'),30);" : ''}
</script></body></html>`

const server = http.createServer((request, response) => {
  const path = new URL(request.url, origin).pathname
  if (path === '/') return html(response, harness)
  if (path === '/react.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    return response.end(readFileSync(reactFile))
  }
  if (path === '/react-dom.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    return response.end(readFileSync(reactDomFile))
  }
  if (path === '/client.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    return response.end(clientCode)
  }
  if (path === '/impostor.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    return response.end("parent.postMessage({type:'cogboard-dsh:ready',colorScheme:'light'},'*')")
  }
  if (path === '/api/cogboard-dsh/status' && request.method === 'GET') return json(response, hostStatus)
  if (path === '/api/cogboard-dsh/restart' && request.method === 'POST') {
    restarts += 1
    hostStatus = { status: 'ready', failure: null, error: null, port: 4391, pid: 4321, dataRoot: 'isolated-test-root' }
    return json(response, hostStatus)
  }
  response.writeHead(404)
  response.end()
})
await new Promise((resolveListen) => server.listen(port, '127.0.0.1', resolveListen))

let browser
const errors = []
try {
  browser = await chromium.launch({ executablePath: browserExe, headless: true, args: ['--disable-background-networking'] })
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, locale: 'zh-CN', serviceWorkers: 'block' })
  await context.addInitScript(() => {
    if (localStorage.getItem('cogboardDsh.viewDefault.v1') !== '1') {
      localStorage.setItem('cogboardDsh.viewDefault.v1', '1')
      localStorage.setItem('dsh.conversation.session-keep', JSON.stringify({ draft: 'keep me', view: null, viewRequest: null }))
      localStorage.setItem('dsh.conversation.session-chat', JSON.stringify({ view: 'chat', viewRequest: null }))
    }
  })
  await context.route('http://127.0.0.1:4391/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: frameDocument(autoReady) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(`console ${message.type()}: ${message.text()}`)
  })
  await page.goto(origin + '/')
  await page.waitForFunction(() => Boolean(window.__plugin && document.querySelector('.cgdsh-root')))
  assert.equal(await page.evaluate(() => window.__plugin.registrations.main.options.key), 'cogboard')
  assert.equal(await page.evaluate(() => window.__plugin.registrations['sidebar.panellist'].options.id), 'cogboard')
  assert.equal(await page.evaluate(() => window.__plugin.registrations['conversation.view'].options.id), 'cogboard')
  assert.equal(await page.evaluate(() => window.__plugin.registrations['conversation.view'].options.label()), 'viewLabel')
  assert.deepEqual(await page.evaluate(() => {
    const keep = JSON.parse(localStorage.getItem('dsh.conversation.session-keep'))
    const chat = JSON.parse(localStorage.getItem('dsh.conversation.session-chat'))
    return { keepView: keep.view, keepDraft: keep.draft, chatView: chat.view }
  }), { keepView: 'cogboard', keepDraft: 'keep me', chatView: 'chat' })

  // 1. Cold start: while the Host is still starting, do not mount an iframe that
  //    could cache a failed connection and get stuck before the service is ready.
  await page.locator('.cgdsh-overlay[role="status"]').waitFor()
  assert.equal(await page.locator('iframe.cgdsh-frame').count(), 0)
  assert.equal(await page.locator('.cgdsh-bar .cgdsh-btn').isDisabled(), true)
  console.log('PASS 1: starting state waits for Host before mounting the iframe (no cold-start race)')

  // 2. Host becomes ready: the iframe mounts, stays covered+inert until handshake.
  //    Top-bar Refresh only reloads that iframe and does not call Host restart.
  autoReady = false
  hostStatus = { status: 'ready', failure: null, error: null, port: 4391, pid: 4321 }
  await page.locator('iframe.cgdsh-frame').waitFor()
  await page.locator('.cgdsh-overlay[role="status"]').waitFor()
  assert.equal(await page.locator('iframe.cgdsh-frame').evaluate((el) => el.hasAttribute('inert')), true)
  assert.equal(await page.locator('iframe.cgdsh-frame').getAttribute('aria-hidden'), 'true')
  assert.equal(await page.locator('.cgdsh-state').innerText(), 'starting')
  autoReady = true
  await page.locator('.cgdsh-bar .cgdsh-btn').click()
  await page.waitForFunction(() => !document.querySelector('.cgdsh-overlay'))
  assert.equal(restarts, 0)
  assert.equal(await page.locator('iframe.cgdsh-frame').getAttribute('inert'), null)
  assert.equal(await page.locator('iframe.cgdsh-frame').getAttribute('aria-hidden'), null)
  assert.equal(await page.locator('.cgdsh-state').innerText(), 'connected')
  await page.waitForFunction(() => window.__messages.some((message) => message.data?.type === 'mock-frame-theme' && message.data.data.colorScheme === 'light'))
  console.log('PASS 2: Host ready mounts the frame, inert lasts until ready, and Refresh reloads without restarting Host')

  // 3. A service that exits after ready is surfaced by polling; the alert receives
  //    focus, the dead frame is unmounted, and Retry restarts the real Host service.
  hostStatus = { status: 'failed', failure: 'EXITED', error: 'CogBoard service exited (1)', port: 4391, pid: null }
  await page.locator('.cgdsh-overlay[role="alert"]').waitFor()
  await page.waitForFunction(() => !document.querySelector('iframe.cgdsh-frame'))
  assert.match(await page.locator('.cgdsh-overlay-body').innerText(), /failExited/)
  assert.equal(await page.locator('.cgdsh-bar .cgdsh-btn').isDisabled(), true)
  assert.equal(await page.locator('.cgdsh-state').innerText(), 'unavailable')
  await page.waitForFunction(() => document.activeElement?.classList.contains('cgdsh-overlay'))
  // A ready message from a different frame is ignored.
  await page.evaluate(() => {
    const impostor = document.createElement('iframe')
    impostor.src = '/impostor.js'
    document.body.append(impostor)
  })
  await page.waitForTimeout(250)
  assert.equal(await page.locator('.cgdsh-overlay[role="alert"]').count(), 1)
  await page.locator('.cgdsh-overlay button').click()
  await page.waitForFunction(() => !document.querySelector('.cgdsh-overlay'))
  assert.equal(restarts, 1)
  console.log('PASS 3: post-ready service exit is detected, alert gets focus, impostor is ignored and Retry recovers')

  // 4. A port conflict maps to its own message; Retry recovers once the Host is free again.
  hostStatus = { status: 'failed', failure: 'PORT_CONFLICT', error: 'Port 4391 is already in use. Stop the other local service and retry.', port: 4391, pid: null }
  await page.locator('.cgdsh-overlay[role="alert"]').waitFor()
  assert.match(await page.locator('.cgdsh-overlay-body').innerText(), /failPort/)
  assert.match(await page.locator('.cgdsh-overlay-detail').innerText(), /Port 4391 is already in use/)
  await page.locator('.cgdsh-overlay button').click()
  await page.waitForFunction(() => !document.querySelector('.cgdsh-overlay'))
  assert.equal(restarts, 2)
  console.log('PASS 4: port conflict is surfaced with its detail and Retry recovers')

  // 5. The conversation View entry renders the same whiteboard as a full-area
  //    composer-overlay view. The board runs behind the composer; only the
  //    input card and a small stats pill stay on top (no white cut-out band).
  await page.evaluate(() => {
    window.__root.unmount()
    document.body.innerHTML = ''
    const container = document.createElement('div')
    container.id = 'conversation-view-test'
    container.setAttribute('data-conversation-content', '')
    container.style.cssText = 'position:relative;height:700px;--dsw-alias-bg-layer-1:#fff;--dsw-alias-label-primary:#111'
    document.body.append(container)
    const mount = document.createElement('div')
    mount.style.height = '100%'
    container.append(mount)
    const seat = document.createElement('div')
    seat.setAttribute('data-composer-seat', '')
    seat.style.cssText = 'position:absolute;left:0;right:0;height:100px;background:linear-gradient(white,white)'
    container.append(seat)
    const dock = document.createElement('div')
    dock.setAttribute('data-composer-dock', '')
    dock.style.cssText = 'position:absolute;left:40%;bottom:4px;width:200px;height:24px'
    container.append(dock)
    const view = window.__plugin.registrations['conversation.view']
    const t = (key) => key
    const useTheme = (selector) => selector({ active: { colorScheme: 'light' } })
    window.__conversationRoot = ReactDOM.createRoot(mount)
    window.__conversationRoot.render(React.createElement(view.component, { t, useTheme }))
  })
  const conversationRoot = page.locator('.cgdsh-root[data-cogboard-surface="conversation"]')
  await conversationRoot.waitFor()
  assert.equal(await conversationRoot.getAttribute('data-cogboard-dsh'), 'conversation-view')
  assert.equal(await conversationRoot.getAttribute('data-conversation-composer-overlay'), '')
  assert.equal(await conversationRoot.getAttribute('data-conversation-overscroll'), 'none')
  assert.equal(await conversationRoot.getAttribute('data-conversation-scroll-anchor'), 'none')
  assert.equal(await conversationRoot.evaluate((element) => getComputedStyle(element).paddingBottom), '0px')
  assert.equal(await conversationRoot.evaluate((element) => Math.round(element.getBoundingClientRect().bottom)), 700)
  assert.equal(await page.locator('[data-composer-seat]').evaluate((element) => getComputedStyle(element).backgroundImage), 'none')
  assert.equal(await page.locator('[data-composer-seat]').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)')
  assert.equal(await page.locator('[data-composer-dock]').evaluate((element) => getComputedStyle(element).borderRadius), '999px')
  assert.match(await page.locator('[data-composer-dock]').evaluate((element) => getComputedStyle(element).backdropFilter), /blur/)
  await page.waitForFunction(() => !document.querySelector('.cgdsh-overlay'))
  const mockFrame = await waitForMockFrame(page)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-seat]')).bottom === '74px')
  await mockFrame.evaluate(() => window.__sendToolbarHeight(56))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-composer-seat]')).bottom === '64px')
  console.log('PASS 5: conversation View floats the composer above the measured CogBoard toolbar (66+8, then 56+8)')

  assert.deepEqual(errors, [], 'No page errors or console errors expected')
  console.log('PASS 6: no page or console errors')
} finally {
  if (browser) await browser.close()
  await new Promise((resolveClose) => server.close(resolveClose))
}
