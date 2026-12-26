import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  buildApplyScript,
  createUpdater,
  detectInstallLayout,
  formatFetchError,
  parseProxyServer
} from '../updater.mjs'

test('parseProxyServer handles bare host:port, URLs, WinINET multi-scheme, and rejects invalid/socks', () => {
  assert.equal(parseProxyServer('127.0.0.1:7897'), 'http://127.0.0.1:7897/')
  assert.equal(parseProxyServer('http://127.0.0.1:7897'), 'http://127.0.0.1:7897/')
  assert.equal(parseProxyServer('https://proxy.example.com:8443'), 'https://proxy.example.com:8443/')
  assert.equal(
    parseProxyServer('http=127.0.0.1:7890;https=127.0.0.1:7897;socks=127.0.0.1:7898'),
    'http://127.0.0.1:7897/'
  )
  assert.equal(
    parseProxyServer('http=127.0.0.1:7890;socks=127.0.0.1:7898'),
    'http://127.0.0.1:7890/'
  )
  assert.equal(parseProxyServer('socks=127.0.0.1:7898'), null)
  assert.equal(parseProxyServer('socks5://127.0.0.1:7898'), null)
  assert.equal(parseProxyServer(''), null)
  assert.equal(parseProxyServer(null), null)
})

test('formatFetchError exposes cause code instead of bare fetch failed', () => {
  const err = new TypeError('fetch failed')
  err.cause = Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
  const msg = formatFetchError(err)
  assert.match(msg, /ETIMEDOUT/)
  assert.doesNotMatch(msg, /^fetch failed$/i)

  const bare = new Error('fetch failed')
  assert.match(formatFetchError(bare), /网络|代理|更新服务器/)
  assert.match(formatFetchError(new Error('检查更新失败（HTTP 502）')), /HTTP 502/)
})

test('detectInstallLayout classifies source, portable, and nested desktop layouts', () => {
  const work = join(tmpdir(), 'cogboard-layout-test-' + Date.now() + '-' + Math.random().toString(36).slice(2))
  try {
    // Source repo
    const srcRoot = join(work, 'src')
    mkdirSync(join(srcRoot, '.git'), { recursive: true })
    mkdirSync(join(srcRoot, 'app'), { recursive: true })
    assert.equal(detectInstallLayout(join(srcRoot, 'app')).mode, 'source')
    assert.equal(detectInstallLayout(join(srcRoot, 'app')).canApply, false)

    // Portable layout
    const portRoot = join(work, 'portable')
    mkdirSync(join(portRoot, 'launcher'), { recursive: true })
    mkdirSync(join(portRoot, 'app'), { recursive: true })
    writeFileSync(join(portRoot, 'launcher', 'portable-launch.mjs'), '// launcher\n')
    const pLayout = detectInstallLayout(join(portRoot, 'app'))
    assert.equal(pLayout.mode, 'portable')
    assert.equal(pLayout.canApply, process.platform === 'win32')

    // Nested desktop layout
    const deskRoot = join(work, 'desktop with space')
    const deskApp = join(deskRoot, 'MathBoard-1.2.1-Source-and-Evidence', 'MathBoard-1.2.1', 'app')
    mkdirSync(deskApp, { recursive: true })
    writeFileSync(join(deskRoot, 'Desktop.mjs'), '// desktop\n')
    const dLayout = detectInstallLayout(deskApp)
    assert.equal(dLayout.mode, 'desktop')
    assert.equal(dLayout.canApply, process.platform === 'win32')
    assert.equal(dLayout.desktopRoot, deskRoot)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('buildApplyScript preserves circuits in portable mode and protects desktop venv/Desktop.mjs', () => {
  const portableScript = buildApplyScript({
    layout: { mode: 'portable' },
    stagedDir: 'C:\\Temp\\pkg dir',
    installRoot: 'C:\\Apps\\Cog Board',
    nodeExe: 'C:\\Apps\\Cog Board\\runtime\\node.exe',
    port: 4320,
    pid: 1234,
    stagingWorkDir: 'C:\\Apps\\Cog Board\\data\\update-staging\\v9.9.9'
  })
  assert.match(portableScript, /robocopy .*circuits.* \/E /)
  assert.doesNotMatch(portableScript, /circuits.*\/MIR/)
  assert.match(portableScript, /'"C:\\Apps\\Cog Board\\launcher\\portable-launch\.mjs"'/)
  assert.match(portableScript, /--port=4320/)

  const desktopScript = buildApplyScript({
    layout: { mode: 'desktop', desktopRoot: 'C:\\Users\\demo\\MathBoard-1.5.0-rc.2' },
    stagedDir: 'C:\\Temp\\pkg dir',
    installRoot: 'C:\\Users\\demo\\MathBoard-1.5.0-rc.2\\MathBoard-1.2.1-Source-and-Evidence\\MathBoard-1.2.1',
    desktopRoot: 'C:\\Users\\demo\\MathBoard-1.5.0-rc.2',
    nodeExe: 'C:\\Node\\node.exe',
    port: 4320,
    pid: 5678,
    stagingWorkDir: 'C:\\Temp\\staging'
  })
  assert.match(desktopScript, /\/E \/XD node_modules \.venv \.runtime \.backups/)
  assert.doesNotMatch(desktopScript, /\/MIR/)
  assert.match(desktopScript, /file=join\(base,'\.\.','paper','paper\.pdf'\);/)
  assert.match(desktopScript, /'"C:\\Users\\demo\\MathBoard-1\.5\.0-rc\.2\\Desktop\.mjs"','--check'/)
})

test('download() immediately reports downloading state even without prior check() and verifies SHA-256', async () => {
  const work = join(tmpdir(), 'cogboard-upd-race-' + Date.now() + '-' + Math.random().toString(36).slice(2))
  const fakeRoot = join(work, 'install')
  const fakeApp = join(fakeRoot, 'app')
  const pkgSrc = join(work, 'CogBoard-v9.9.9-win-x64-portable')
  const zipPath = join(work, 'CogBoard-v9.9.9-win-x64-portable.zip')
  mkdirSync(fakeApp, { recursive: true })
  mkdirSync(join(fakeRoot, 'launcher'), { recursive: true })
  writeFileSync(join(fakeRoot, 'launcher', 'portable-launch.mjs'), '// launcher\n')
  writeFileSync(join(fakeApp, 'release-version.json'), JSON.stringify({ version: '1.6.0', repo: 'HellsegaMIMIC/CogBoard' }))
  mkdirSync(join(pkgSrc, 'app', 'public'), { recursive: true })
  writeFileSync(join(pkgSrc, 'app', 'server.mjs'), '// mock\n')
  writeFileSync(join(pkgSrc, 'app', 'public', 'index.html'), '<!doctype html>')
  execFileSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    `Compress-Archive -Path '${pkgSrc.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`
  ])
  const zipBytes = readFileSync(zipPath)
  const zipSha = createHash('sha256').update(zipBytes).digest('hex')

  let mockPort = 0
  const srv = createServer((req, res) => {
    if (req.url === '/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({
        tag_name: 'v9.9.9',
        name: 'v9.9.9',
        html_url: `http://127.0.0.1:${mockPort}/rel`,
        assets: [
          { name: 'CogBoard-v9.9.9-win-x64-portable.zip', browser_download_url: `http://127.0.0.1:${mockPort}/pkg.zip` },
          { name: 'CogBoard-v9.9.9-win-x64-portable.zip.sha256', browser_download_url: `http://127.0.0.1:${mockPort}/pkg.zip.sha256` }
        ]
      }))
    }
    if (req.url === '/pkg.zip') {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(zipBytes.length) })
      return res.end(zipBytes)
    }
    if (req.url === '/pkg.zip.sha256') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      return res.end(`${zipSha}  CogBoard-v9.9.9-win-x64-portable.zip\n`)
    }
    res.writeHead(404); res.end()
  })
  await new Promise(r => srv.listen(0, '127.0.0.1', r))
  mockPort = srv.address().port

  const prevLocal = process.env.MB_UPDATE_ALLOW_LOCAL_FEED
  const prevFeed = process.env.MB_UPDATE_FEED_URL
  process.env.MB_UPDATE_ALLOW_LOCAL_FEED = '1'
  process.env.MB_UPDATE_FEED_URL = `http://127.0.0.1:${mockPort}/releases/latest`
  try {
    const updater = createUpdater({ appDir: fakeApp, getPort: () => 4399 })
    assert.equal(updater.snapshot().installMode, 'portable')
    // Start download directly without calling check() first
    const p = updater.download()
    assert.equal(updater.snapshot().state, 'downloading')
    const done = await p
    assert.equal(done.state, 'ready')
    assert.equal(done.latestVersion, '9.9.9')
    assert.equal(done.progress, 100)
  } finally {
    if (prevLocal === undefined) delete process.env.MB_UPDATE_ALLOW_LOCAL_FEED
    else process.env.MB_UPDATE_ALLOW_LOCAL_FEED = prevLocal
    if (prevFeed === undefined) delete process.env.MB_UPDATE_FEED_URL
    else process.env.MB_UPDATE_FEED_URL = prevFeed
    srv.close()
    rmSync(work, { recursive: true, force: true })
  }
})
