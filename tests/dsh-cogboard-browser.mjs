// DSH-hosted CogBoard contract test: a cross-origin loopback parent embeds the
// embed-enabled CogBoard. This is an integration fixture, not DSH's own UI.
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { CogBoardDshServer, resolveRuntime } from '../plugins/dsh-cogboard/server-manager.js'

const root = resolve(import.meta.dirname, '..')
const appDir = join(root, 'app')
const { chromium } = createRequire(join(appDir, 'package.json'))('playwright')
const browserExe = process.env.CHROMIUM_PATH || [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((path) => existsSync(path))
const outDir = process.env.DSH_COGBOARD_SHOT_DIR
const tempBase = process.env.DSH_COGBOARD_TEST_TMP || join(root, '..', 'outputs', '.tmp-mb')
mkdirSync(tempBase, { recursive: true })

const freePort = () => new Promise((resolvePort, reject) => {
  const probe = net.createServer()
  probe.once('error', reject)
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolvePort(port))
  })
})

async function waitFor(check, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${label}`)
    await new Promise((resolveWait) => setTimeout(resolveWait, 120))
  }
}

const temp = mkdtempSync(join(tempBase, 'dsh-cogboard-'))
const port = await freePort()
const parentPort = await freePort()
const origin = `http://127.0.0.1:${port}`
const parentOrigin = `http://127.0.0.1:${parentPort}`
const service = new CogBoardDshServer(resolveRuntime({ port, dataRoot: join(temp, 'CogBoardDSH'), parentOrigin }))
let parent
let browser
const errors = []

try {
  await service.start()
  const harness = [
    '<!doctype html><meta charset="utf-8"><title>DSH CogBoard embed contract fixture</title>',
    '<style>html,body{margin:0;height:100%;background:#f2f4f7}iframe{display:block;width:100%;height:100%;border:0}</style>',
    `<iframe id="cog" src="${origin}/?view=home" allow="clipboard-read; clipboard-write; fullscreen" referrerpolicy="no-referrer"></iframe>`,
    '<script>window.__msgs=[];addEventListener("message",e=>window.__msgs.push(e.data));</script>',
  ].join('')
  parent = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    response.end(harness)
  })
  await new Promise((resolveListen) => parent.listen(parentPort, '127.0.0.1', resolveListen))

  browser = await chromium.launch({
    executablePath: browserExe,
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1360, height: 900 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin || url.origin === parentOrigin || ['data:', 'blob:'].includes(url.protocol)) return route.continue()
    errors.push(`outbound request blocked: ${url.origin}`)
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`)
  })

  const messages = () => page.evaluate(() => window.__msgs)
  const findFrame = async () => waitFor(
    () => Promise.resolve(page.frames().find((frame) => frame.url().startsWith(origin))),
    20000,
    'the CogBoard iframe',
  )

  // 1. The loopback cross-origin embedding is allowed only through the explicit DSH mode.
  await page.goto(parentOrigin + '/')
  await waitFor(async () => (await messages()).some((message) => message?.type === 'cogboard-dsh:ready'), 25000, 'ready handshake')
  let frame = await findFrame()
  await frame.waitForFunction(() => Boolean(window.mathboard?.read?.()?.docId))
  await frame.locator('#homeOverlay:not([hidden])').waitFor()
  assert.equal(await frame.evaluate(() => location.origin), origin, 'CogBoard must keep its dedicated origin')
  assert.equal(await frame.locator('html').getAttribute('data-dsh-embed'), '1')
  assert.equal(await frame.locator('meta[name="cogboard-dsh-parent"]').getAttribute('content'), parentOrigin)
  assert.match(await frame.locator('#homeViewTitle').innerText(), /最近使用/)
  console.log('PASS 1: cross-origin loopback iframe loads the isolated CogBoard home')

  // 2. The embedded app reports its measured tool-strip height so the host can
  //    float the composer above it instead of covering CogBoard's tools.
  const readyMessage = (await messages()).find((message) => message?.type === 'cogboard-dsh:ready')
  const toolbarHeight = await frame.locator('#tools').evaluate((element) => Math.round(element.getBoundingClientRect().height))
  assert.equal(readyMessage.toolbarHeight, toolbarHeight)
  assert.ok(toolbarHeight > 0)
  await frame.locator('#tools').evaluate((element) => { element.style.height = '70px' })
  await waitFor(async () => (await messages()).some((message) => message?.type === 'cogboard-dsh:toolbar-height' && message.height === 70), 5000, 'toolbar height update')
  await frame.locator('#tools').evaluate((element) => { element.style.removeProperty('height') })
  await waitFor(async () => (await messages()).some((message) => message?.type === 'cogboard-dsh:toolbar-height' && message.height === toolbarHeight), 5000, 'toolbar height restore')
  console.log('PASS 2: the embedded app reports its measured toolbar height so the host can put the composer above tools')

  // 3. The parent origin cannot read the board document; only the explicit message protocol crosses it.
  assert.equal(await page.evaluate(() => {
    try {
      void document.querySelector('#cog').contentWindow.document.body
      return false
    } catch {
      return true
    }
  }), true, 'DSH and CogBoard documents must be cross-origin isolated')
  await page.evaluate((targetOrigin) => {
    document.querySelector('#cog').contentWindow.postMessage({ type: 'cogboard-dsh:theme', colorScheme: 'dark' }, targetOrigin)
  }, origin)
  await frame.locator('html[data-dsh-color-scheme="dark"]').waitFor()
  await waitFor(async () => (await messages()).some((message) => message?.type === 'cogboard-dsh:theme-applied' && message.colorScheme === 'dark'), 5000, 'theme acknowledgement')
  await page.evaluate((targetOrigin) => {
    document.querySelector('#cog').contentWindow.postMessage({ type: 'cogboard-dsh:theme', colorScheme: 'light' }, targetOrigin)
  }, origin)
  await frame.locator('html[data-dsh-color-scheme="light"]').waitFor()
  console.log('PASS 3: cross-origin boundary holds and the theme message round-trips')

  // 4. Creating a board saves to the dedicated origin and survives a full parent reload. The app
  //    rewrites its URL to ?view=home (dropping the initial query), so this also covers reload handshake.
  await frame.locator('#new').click()
  await frame.locator('#homeOverlay').waitFor({ state: 'hidden' })
  await frame.locator('#title').fill('DSH 独立测试板')
  await frame.locator('#title').press('Enter')
  await frame.locator('#docs').click()
  await frame.locator('#homeOverlay:not([hidden])').waitFor()
  await frame.locator('.home-card', { hasText: 'DSH 独立测试板' }).waitFor()
  if (outDir) {
    mkdirSync(outDir, { recursive: true })
    await page.screenshot({ path: join(outDir, 'dsh-cogboard-iframe-home.png') })
  }
  await page.reload()
  await waitFor(async () => (await messages()).some((message) => message?.type === 'cogboard-dsh:ready'), 25000, 'ready handshake after parent reload')
  frame = await findFrame()
  await frame.waitForFunction(() => Boolean(window.mathboard?.read?.()?.docId))
  await frame.locator('#homeOverlay:not([hidden])').waitFor()
  await frame.locator('.home-card', { hasText: 'DSH 独立测试板' }).waitFor()
  assert.equal(await frame.locator('html').getAttribute('data-dsh-embed'), '1')
  console.log('PASS 4: board saves on the dedicated origin and survives reload; handshake survives URL cleanup')

  assert.deepEqual(errors, [], 'No browser errors or outbound requests expected')
  console.log('PASS 5: no page errors, console errors, or outbound requests')
} finally {
  if (browser) await browser.close()
  if (parent) await new Promise((resolveClose) => parent.close(resolveClose))
  await service.stop()
  rmSync(temp, { recursive: true, force: true })
}
