import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const root = resolve(import.meta.dirname, '..')
const appDir = join(root, 'app')
const { chromium } = createRequire(join(appDir, 'package.json'))('playwright')
const browserExe = process.env.CHROMIUM_PATH || [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].find(p => existsSync(p))

const work = join(tmpdir(), 'cogboard-updater-test-' + Date.now())
const pkgSrc = join(work, 'CogBoard-v9.9.9-win-x64-portable')
const zipPath = join(work, 'CogBoard-v9.9.9-win-x64-portable.zip')
const backupDir = join(work, 'backups')
mkdirSync(join(pkgSrc, 'app', 'public'), { recursive: true })
mkdirSync(backupDir, { recursive: true })
writeFileSync(join(pkgSrc, 'app', 'server.mjs'), '// mock update\n')
writeFileSync(join(pkgSrc, 'app', 'public', 'index.html'), '<!doctype html><title>mock</title>')
execFileSync('powershell.exe', [
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
  `Compress-Archive -Path '${pkgSrc.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`
])
const zipBytes = readFileSync(zipPath)
const zipSha = createHash('sha256').update(zipBytes).digest('hex')

// Local mock GitHub Releases feed server
let mockPort = 0
let pkgAttempts = 0
const mockFeed = createServer((req, res) => {
  if (req.url === '/releases/latest') {
    const body = JSON.stringify({
      tag_name: 'v9.9.9',
      name: 'CogBoard v9.9.9 Test Release',
      html_url: `http://127.0.0.1:${mockPort}/release-page`,
      body: 'Mock release notes',
      assets: [
        { name: 'CogBoard-v9.9.9-win-x64-portable.zip', browser_download_url: `http://127.0.0.1:${mockPort}/pkg.zip` },
        { name: 'CogBoard-v9.9.9-win-x64-portable.zip.sha256', browser_download_url: `http://127.0.0.1:${mockPort}/pkg.zip.sha256` }
      ]
    })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(body)
  }
  if (req.url === '/pkg.zip') {
    pkgAttempts += 1
    if (pkgAttempts === 1) {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      return res.end('simulated transient failure')
    }
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(zipBytes.length) })
    return res.end(zipBytes)
  }
  if (req.url === '/pkg.zip.sha256') {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    return res.end(`${zipSha}  CogBoard-v9.9.9-win-x64-portable.zip\n`)
  }
  res.writeHead(404); res.end('not found')
})

await new Promise(r => mockFeed.listen(0, '127.0.0.1', r))
mockPort = mockFeed.address().port

const port = 4395
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: appDir,
  env: {
    ...process.env,
    PORT: String(port),
    MB_MANAGED: '0',
    MB_DISABLE_AI: '1',
    MB_DISABLE_PYTHON: '1',
    MB_BACKUP_DIR: backupDir,
    MB_AUTO_UPDATE: '1',
    MB_UPDATE_ALLOW_LOCAL_FEED: '1',
    MB_UPDATE_FEED_URL: `http://127.0.0.1:${mockPort}/releases/latest`
  },
  stdio: ['ignore', 'pipe', 'pipe']
})

async function waitUp(url) {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(url)).ok) return } catch {}
    await new Promise(r => setTimeout(r, 150))
  }
  throw new Error('Server did not start')
}

let browser
try {
  const origin = `http://127.0.0.1:${port}`
  await waitUp(origin + '/')
  browser = await chromium.launch({ executablePath: browserExe, headless: true })
  const page = await browser.newPage({ viewport: { width: 1320, height: 820 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  // 1. Open Home: auto-detects v9.9.9 and displays top-right update pill
  await page.goto(origin + '/?view=home')
  await page.locator('#homeUpdateBtn:not([hidden])').waitFor({ timeout: 10000 })
  assert.match(await page.locator('#homeUpdateBtn').innerText(), /更新 v9\.9\.9/)
  console.log('PASS 1: Auto-detected v9.9.9 and displayed top-right update pill in Home')

  // 2. First click fails transiently (HTTP 500) -> error pill stays visible with retry label
  await page.locator('#homeUpdateBtn').click()
  await page.waitForFunction(() => {
    const el = document.querySelector('#homeUpdateBtn')
    return el && !el.hidden && el.classList.contains('is-error')
  }, { timeout: 15000 })
  assert.match(await page.locator('#homeUpdateBtn').innerText(), /重试/)
  console.log('PASS 2: Error state keeps update pill visible with retry action')

  // 3. Click error pill to retry -> downloads zip, verifies SHA-256, extracts to staging, transitions to ready pill
  await page.locator('#homeUpdateBtn').click()
  await page.waitForFunction(() => {
    const el = document.querySelector('#homeUpdateBtn')
    return el && el.classList.contains('is-ready')
  }, { timeout: 15000 })
  const readyLabel = await page.locator('#homeUpdateBtn').innerText()
  assert.match(readyLabel, /9\.9\.9/)
  console.log('PASS 3: Retried, downloaded, SHA-256 verified, staged, and switched pill to ready state (' + readyLabel + ')')

  // 4. Switch to Canvas: top-right Canvas header pill also shows the ready update pill!
  await page.locator('#new').click()
  await page.locator('#headerUpdateBtn:not([hidden])').waitFor()
  assert.ok(await page.locator('#headerUpdateBtn.is-ready').isVisible())
  console.log('PASS 4: Canvas top-right header pill mirrors ready update state')

  assert.deepEqual(errors, [], 'Unexpected errors: ' + errors.join('; '))

  // 5. Nested desktop layout (canApplyUpdate: true) shows 3s auto-restart prompt modal after download completes
  const deskRoot = join(work, 'desktop-sim')
  const deskApp = join(deskRoot, 'MathBoard-1.2.1-Source-and-Evidence', 'MathBoard-1.2.1', 'app')
  mkdirSync(deskApp, { recursive: true })
  writeFileSync(join(deskRoot, 'Desktop.mjs'), '// mock desktop entry\n')
  writeFileSync(join(deskApp, 'release-version.json'), JSON.stringify({ version: '1.5.1', repo: 'HellsegaMIMIC/CogBoard' }))
  for (const f of ['server.mjs', 'backup-store.mjs', 'package.json', 'updater.mjs', 'local-channel.mjs', 'science-service.mjs', 'external-live.mjs', 'external-providers.mjs', 'external-thermal.mjs', 'ltspice-workspace.mjs']) {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Copy-Item -LiteralPath '${join(appDir, f).replace(/'/g, "''")}' -Destination '${join(deskApp, f).replace(/'/g, "''")}' -Force`])
  }
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Copy-Item -Recurse -LiteralPath '${join(appDir, 'external-assets').replace(/'/g, "''")}' -Destination '${join(deskApp, 'external-assets').replace(/'/g, "''")}' -Force`])
  for (const d of ['node_modules', 'public']) {
    execFileSync('cmd.exe', ['/c', 'mklink', '/J', join(deskApp, d), join(appDir, d)], { stdio: 'ignore' })
  }
  const deskPort = 4396
  const deskServer = spawn(process.execPath, ['server.mjs'], {
    cwd: deskApp,
    env: {
      ...process.env,
      PORT: String(deskPort),
      MB_MANAGED: '0',
      MB_DISABLE_AI: '1',
      MB_DISABLE_PYTHON: '1',
      MB_BACKUP_DIR: join(work, 'desk-backups'),
      MB_AUTO_UPDATE: '1',
      MB_UPDATE_ALLOW_LOCAL_FEED: '1',
      MB_UPDATE_FEED_URL: `http://127.0.0.1:${mockPort}/releases/latest`
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  try {
    const deskOrigin = `http://127.0.0.1:${deskPort}`
    await waitUp(deskOrigin + '/')
    const rsText = await (await fetch(deskOrigin + '/runtime-settings.js')).text()
    assert.match(rsText, /"canApplyUpdate":true/)
    const page2 = await browser.newPage({ viewport: { width: 1320, height: 820 } })
    const errors2 = []
    page2.on('pageerror', e => errors2.push(String(e)))
    page2.on('console', m => { if (m.type() === 'error') errors2.push(m.text()) })
    await page2.goto(deskOrigin + '/?view=home')
    await page2.locator('#homeUpdateBtn:not([hidden])').waitFor({ timeout: 10000 })
    await page2.locator('#homeUpdateBtn').click()
    await page2.locator('#updateReadyPrompt').waitFor({ timeout: 15000 })
    assert.match(await page2.locator('#updateReadyPrompt').innerText(), /已下载完成/)
    await page2.locator('#updRestartLater').click()
    await page2.waitForFunction(() => !document.getElementById('updateReadyPrompt'))
    assert.ok(await page2.locator('#homeUpdateBtn.is-ready').isVisible())
    assert.deepEqual(errors2, [], 'Unexpected desktop-sim errors: ' + errors2.join('; '))
    console.log('PASS 5: Desktop layout shows 3s auto-restart countdown modal and respects defer button')
    await page2.close()
  } finally {
    deskServer.kill()
  }

  console.log('ALL UPDATER BROWSER CHECKS PASSED')
} finally {
  if (browser) await browser.close()
  server.kill()
  mockFeed.close()
  rmSync(work, { recursive: true, force: true })
  rmSync(join(root, 'data', 'update-staging', 'v9.9.9'), { recursive: true, force: true })
}
